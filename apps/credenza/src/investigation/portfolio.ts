// Monitor (Phase 7, task 9): the Portfolio overview's reads, from the stored tables through core's statements
// (src/sql/portfolio.ts), shown only once the latest load is DONE. Reads only. Every input the page sends is
// checked here, whatever it sends (REVIEW.md rule 8), and every figure is core's: the page only formats.

import {
  addMonths,
  asOfOf,
  cdrCellQuery,
  cdrGridQuery,
  cohortCurveQuery,
  cohortGroups,
  cohortsFor,
  curveFor,
  emergingSignals,
  HEADLINE_MOB,
  monthByCohortQuery,
  observedPd12Query,
  parseCohortCdrRows,
  parseCohortMonthRows,
  parseCurveRows,
  parseGridRows,
  parsePdRows,
  parseSegmentRows,
  parseRollTrendRows,
  parseSegmentTrendRows,
  parseTrendRows,
  pd12Start,
  pointAt,
  portfolioTrendQuery,
  PRODUCTS,
  readLatestSeedRun,
  RISK_BANDS,
  rollTrendQuery,
  segmentFiguresQuery,
  segmentTrendQuery,
  SIGNAL_RULES,
  signalWindows,
  type CohortCdrCheck,
  type CohortCurveRow,
  type CohortCdrSqlRow,
  type CohortMonthSqlRow,
  type CurveRow,
  type GridRow,
  type PdRow,
  type Pd12Figures,
  type RateMonth,
  type RollTrendSqlRow,
  type SegmentRow,
  type SegmentTrendSqlRow,
  type Signals,
  type SqlRunner,
  totalOfCdr,
  totalOfCohorts,
  type TrendRow,
} from '@credenza/core';
import { forgeSql } from '../db/forge-sql';
import { isSetupReady } from '../setup/service';
import type { CdrGridResult, CdrGridView, CohortSignalView, Pd12View, PortfolioView, RateMonthView, RowsView, SignalsView, SignalView, YearCdrView } from '../shared/portfolio';

const NO_BOOK = { state: 'NO_BOOK' } as const;
/** The month on book the overview's CDR figures are at: the one the investigation leads with. */
const MOB = HEADLINE_MOB;

const pd12View = (f: Pd12Figures): Pd12View => ({
  at: f.at,
  end: f.end,
  byBand: Object.entries(f.byBand)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([band, c]) => ({ band, performing: c.performing, defaults: c.defaults, pd: c.pd })),
  all: f.all,
});

/** A year's CDR at a month on book from the curves' rows, with the quarters that add up to it; null when it isn't observed that long. */
function yearCdr(rows: readonly CohortCurveRow[], group: string, mob = MOB): YearCdrView | null {
  const point = pointAt(curveFor(rows, group), mob);
  if (!point) return null;
  const quarters = cohortsFor(group).flatMap((cohort) =>
    rows
      .filter((r) => r.cohort === cohort && r.monthsOnBook === mob && r.exposure > 0)
      .map((r) => ({ cohort, loans: r.loans, exposure: r.exposure, defaults: r.defaults, defaultedExposure: r.defaultedExposure, cdr: r.defaultedExposure / r.exposure })),
  );
  return { group, monthsOnBook: mob, loans: point.loans, exposure: point.exposure, defaults: point.defaults, defaultedExposure: point.defaultedExposure, cdr: point.cdr, quarters };
}

const rateMonths = (months: readonly RateMonth[]): RateMonthView[] => months.map((m) => ({ period: m.period, base: m.base, part: m.part, rate: m.rate }));

function cohortSignal(c: CohortCdrCheck, rows: readonly CohortCurveRow[]): CohortSignalView {
  // Both years were observed at this month on book, or core would not have compared them.
  const year = (group: string) => yearCdr(rows, group, c.monthsOnBook)!;
  return { kind: 'COHORT_CDR', raised: c.raised, monthsOnBook: c.monthsOnBook, target: year(c.target.group), baseline: year(c.baseline.group), zScore: c.zScore };
}

/** Core's signals as the page and the agent read them, each cohort signal with the quarters behind both years. */
export function signalsView(signals: Signals, curveRows: readonly CohortCurveRow[]): SignalsView {
  const view = (s: Signals['raised'][number]): SignalView =>
    s.kind === 'COHORT_CDR'
      ? cohortSignal(s, curveRows)
      : s.kind === 'SEGMENT_DPD'
        ? { kind: 'SEGMENT_DPD', raised: s.raised, dimension: s.dimension, segment: s.segment, share: s.share, months: rateMonths(s.months) }
        : { kind: 'ROLL_RATE', raised: s.raised, months: rateMonths(s.months), mean: s.mean, sd: s.sd, zScore: s.zScore };
  return {
    rules: { ...SIGNAL_RULES },
    raised: signals.raised.map(view),
    cohorts: signals.cohorts.map((c) => cohortSignal(c, curveRows)),
    segments: signals.segments.map((s) => view(s) as Extract<SignalView, { kind: 'SEGMENT_DPD' }>),
    roll: signals.roll ? (view(signals.roll) as Extract<SignalView, { kind: 'ROLL_RATE' }>) : null,
  };
}

async function readGrid(runner: SqlRunner, group: string): Promise<CdrGridView> {
  const grid = parseGridRows(group, MOB, await runner.read<GridRow>(cdrGridQuery(group, MOB)));
  return {
    group: grid.group,
    monthsOnBook: grid.monthsOnBook,
    cells: grid.cells.map((c) => ({ product: c.product, riskBand: c.riskBand, loans: c.loans, exposure: c.exposure, defaults: c.defaults, defaultedExposure: c.defaultedExposure, cdr: c.cdr })),
  };
}

/** The latest load's id when it is DONE, else null. */
const doneRun = async (runner: SqlRunner) => {
  const run = await readLatestSeedRun(runner);
  return run?.status === 'DONE' ? run.runId : null;
};

/**
 * Reads `then` only while the same load stays DONE: a load started again during the reads would leave the
 * figures half one book and half the next, so it is read once more after them and NO_BOOK said if it moved.
 */
async function whileDone<T>(runner: SqlRunner, then: () => Promise<T>): Promise<T | typeof NO_BOOK> {
  const before = await doneRun(runner);
  if (!before) return NO_BOOK;
  const result = await then();
  return (await doneRun(runner)) === before ? result : NO_BOOK;
}

/**
 * Everything the overview shows, as of the book's last month: the trend, then at once the as-of month by
 * risk band, observed PD12 now and a month earlier, and the curves, then the grid for the newest year
 * observed MOB months, with the latest load read before and after them, and the emerging risk signals from the
 * curves and two more reads (task 10). Nine reads, each well under Forge SQL's limit (test/integration/reads.test.ts).
 */
export async function readPortfolio(runner: SqlRunner): Promise<PortfolioView> {
  return whileDone(runner, () => readBook(runner));
}

async function readBook(runner: SqlRunner): Promise<PortfolioView> {
  const trend = parseTrendRows(await runner.read<TrendRow>(portfolioTrendQuery()));
  const asOf = asOfOf(trend);
  if (!asOf) return NO_BOOK;
  // Observed PD12 needs 12 months after its start, so the window a month earlier needs one month more.
  const at = pd12Start(asOf);
  const atBefore = addMonths(at, -1);
  const first = trend[0]!.period;
  const windows = signalWindows(asOf);
  const [bands, pd, pdBefore, curveRows, segmentRows, rollRows] = await Promise.all([
    runner.read<SegmentRow>(segmentFiguresQuery('riskBand', asOf)).then(parseSegmentRows),
    at >= first ? runner.read<PdRow>(observedPd12Query(at)).then((rows) => parsePdRows(at, rows)) : null,
    atBefore >= first ? runner.read<PdRow>(observedPd12Query(atBefore)).then((rows) => parsePdRows(atBefore, rows)) : null,
    runner.read<CurveRow>(cohortCurveQuery()).then(parseCurveRows),
    // Phase 7, task 10: the segments' last four months and the roll from current's last thirteen.
    runner.read<SegmentTrendSqlRow>(segmentTrendQuery(windows.segmentFrom, windows.to)).then(parseSegmentTrendRows),
    runner.read<RollTrendSqlRow>(rollTrendQuery(windows.rollFrom, windows.to)).then(parseRollTrendRows),
  ]);
  const signals = signalsView(emergingSignals({ asOf, curveRows, segmentRows, rollRows }), curveRows);
  const years = [...cohortGroups(curveRows).years].reverse().flatMap((group) => {
    const year = yearCdr(curveRows, group);
    return year ? [year] : [];
  });
  const grid = years[0] ? await readGrid(runner, years[0].group) : null;
  return {
    state: 'READY',
    asOfPeriod: asOf,
    months: trend.map((m) => ({
      period: m.period,
      loansOutstanding: m.loansOutstanding,
      outstandingPrincipal: m.outstandingPrincipal,
      dpd30PlusPrincipal: m.dpd30PlusPrincipal,
      nonPerformingPrincipal: m.nonPerformingPrincipal,
      newDefaults: m.newDefaults,
      newDefaultEad: m.newDefaultEad,
      nplRatio: m.nplRatio,
      dpd30PlusRate: m.dpd30PlusRate,
    })),
    exposureByBand: bands.map((b) => ({
      band: b.segment,
      loansOutstanding: b.loansOutstanding,
      outstandingPrincipal: b.outstandingPrincipal,
      dpd30PlusPrincipal: b.dpd30PlusPrincipal,
      nonPerformingPrincipal: b.nonPerformingPrincipal,
      newDefaults: b.newDefaults,
      newDefaultEad: b.newDefaultEad,
      share: b.share,
      nplRatio: b.nplRatio,
      dpd30PlusRate: b.dpd30PlusRate,
    })),
    pd12: pd ? pd12View(pd) : null,
    pd12Before: pdBefore ? pd12View(pdBefore) : null,
    latestCdr: years[0] ?? null,
    cdrBefore: years[1] ?? null,
    gridYears: years.map((y) => y.group),
    grid,
    signals,
  };
}

const YEAR = /^\d{4}$/;
const field = (payload: unknown, key: string): unknown => (payload && typeof payload === 'object' ? (payload as Record<string, unknown>)[key] : undefined);

/** The grid for another year of cohorts: a year only, such as 2023. */
export async function readCdrGrid(runner: SqlRunner, payload: unknown): Promise<CdrGridResult> {
  const group = field(payload, 'group');
  if (typeof group !== 'string' || !YEAR.test(group)) return { state: 'INVALID', reason: 'Pick a year of cohorts, such as 2024.' };
  return whileDone(runner, async () => ({ state: 'READY' as const, grid: await readGrid(runner, group) }));
}

/** The rows behind one figure: a month by cohort, for the whole book or one risk band, or one grid cell by cohort. */
export async function readRows(runner: SqlRunner, payload: unknown): Promise<RowsView> {
  const kind = field(payload, 'kind');
  if (kind === 'month') {
    const period = field(payload, 'period');
    const riskBand = field(payload, 'riskBand') ?? undefined;
    if (typeof period !== 'string' || !/^\d{4}(0[1-9]|1[0-2])$/.test(period)) return { state: 'INVALID', reason: 'The month must be one the book has.' };
    if (riskBand !== undefined && (typeof riskBand !== 'string' || !(RISK_BANDS as readonly string[]).includes(riskBand))) return { state: 'INVALID', reason: `The risk band must be one of ${RISK_BANDS.join(', ')}.` };
    const statement = monthByCohortQuery(period, riskBand);
    return whileDone(runner, async (): Promise<RowsView> => {
      const rows = parseCohortMonthRows(await runner.read<CohortMonthSqlRow>(statement));
      // A month the book doesn't have, or a band's month in a book loaded before v015, has no rows: never a total of zeros.
      if (rows.length === 0) return { state: 'INVALID', reason: `The book loaded now has no rows for ${period}${riskBand ? ` in risk band ${riskBand}` : ''}. Load the book again if it was loaded before this version.` };
      return { state: 'READY', kind: 'month', period, riskBand: riskBand ?? null, rows, total: totalOfCohorts(rows) };
    });
  }
  if (kind === 'cell') {
    const group = field(payload, 'group');
    const product = field(payload, 'product');
    const riskBand = field(payload, 'riskBand');
    if (typeof group !== 'string' || !YEAR.test(group)) return { state: 'INVALID', reason: 'Pick a year of cohorts, such as 2024.' };
    if (typeof product !== 'string' || !(PRODUCTS as readonly string[]).includes(product)) return { state: 'INVALID', reason: `The product must be one of ${PRODUCTS.join(', ')}.` };
    if (typeof riskBand !== 'string' || !(RISK_BANDS as readonly string[]).includes(riskBand)) return { state: 'INVALID', reason: `The risk band must be one of ${RISK_BANDS.join(', ')}.` };
    const statement = cdrCellQuery(group, MOB, product, riskBand);
    return whileDone(runner, async (): Promise<RowsView> => {
      const rows = parseCohortCdrRows(await runner.read<CohortCdrSqlRow>(statement));
      if (rows.length === 0) return { state: 'INVALID', reason: `No loan of ${group} in that product and risk band has been observed ${MOB} months.` };
      return { state: 'READY', kind: 'cell', group, monthsOnBook: MOB, product, riskBand, rows, total: totalOfCdr(rows) };
    });
  }
  return { state: 'INVALID', reason: 'Open the rows of a figure on the page.' };
}

/** Before setup is complete there are no tables to read. */
export async function getPortfolioOverview(): Promise<PortfolioView> {
  if (!(await isSetupReady())) return NO_BOOK;
  return readPortfolio(forgeSql);
}

export async function getCdrGrid(payload: unknown): Promise<CdrGridResult> {
  if (!(await isSetupReady())) return NO_BOOK;
  return readCdrGrid(forgeSql, payload);
}

export async function getPortfolioRows(payload: unknown): Promise<RowsView> {
  if (!(await isSetupReady())) return NO_BOOK;
  return readRows(forgeSql, payload);
}
