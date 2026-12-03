/**
 * Emerging risk signals (docs/build-plan.md, Phase 7, task 10): three rules over the portfolio's stored
 * aggregates, each an observed change with its figures and the thresholds it was held to, never a cause.
 *
 * 1. Cohort CDR: each year of cohorts against the year before at 12 months on book (`HEADLINE_MOB`), or at
 *    the furthest stored month the newer year has reached when it hasn't reached 12. Raised when its CDR is
 *    higher and the two-proportion z-score on loan counts (the drill-down's `twoProportionZ`) is at least 2.
 *    12 months is the overview's headline: a deeper month, where few of the newer year's loans are
 *    observed yet, would hide a rise in noise.
 * 2. Segment 30+ DPD: each risk band, product and channel holding at least 5% of principal, raised when its
 *    30+ DPD rate rose in each of the last three months and by at least 0.50 points in all. The tables keep
 *    principal, not a count of loans past due, so the run of rises and its size stand in for a z-score.
 * 3. Roll rate: the whole book's share of current principal that rolled to 30 to 59 days past due in the
 *    latest month, raised when it is at least 2 standard deviations above the mean of the 12 months before.
 *
 * Every check is returned, raised or not, so the page can say what was looked at. The raised ones come in
 * order: cohort signals first, strongest first (they are what an investigation explains), then segments,
 * largest rise first, then the roll rate. Two sources give the inputs: the stored tables
 * (`src/sql/portfolio.ts`) and the generated book (`signalsFromBook`), and the tests hold one to the other.
 * Pure: no clock, no database.
 */
import { cohortGroups, curveFor, pointAt, type CohortCurveRow } from '../sql/curves';
import { portfolioSegmentMonths, rollMonths, PORTFOLIO_SEGMENT_DIMENSIONS, type PortfolioSegmentDimension } from '../sql/rows';
import { addMonths } from '../period';
import type { LoanSummary, Period } from '../types';
import { AGGREGATE_MOBS, buildCohortAggregates, HEADLINE_MOB } from './aggregates';
import { twoProportionZ } from './drilldown';
import type { BookLoan } from './overview';

/** Every threshold the rules use; the page's tooltips are written from these. */
export const SIGNAL_RULES = {
  /** The month on book cohorts are compared at, when the newer year has reached it. */
  cohortMonthsOnBook: HEADLINE_MOB,
  /** The z-score on loan counts a cohort's rise must reach. */
  cohortMinZ: 2,
  /** How many months in a row a segment's 30+ DPD rate must rise. */
  segmentRises: 3,
  /** How much it must rise over those months, as a share (0.005 is 0.50 points). */
  segmentMinRise: 0.005,
  /** The least share of principal a segment must hold to be checked. */
  segmentMinShare: 0.05,
  /** How many months before the latest the roll rate is compared with. */
  rollWindow: 12,
  /** The standard deviations above that mean the latest roll rate must reach. */
  rollMinZ: 2,
} as const;

/** Float noise allowed when a figure is compared with a threshold it equals. */
const EPSILON = 1e-12;

/** One year of cohorts at one month on book: loans observed that long, what defaulted by then, and the CDR. */
export interface CohortSide {
  group: string;
  loans: number;
  defaults: number;
  exposure: number;
  defaultedExposure: number;
  cdr: number;
}

export interface CohortCdrCheck {
  kind: 'COHORT_CDR';
  raised: boolean;
  target: CohortSide;
  baseline: CohortSide;
  monthsOnBook: number;
  /** Target CDR minus baseline CDR. */
  change: number;
  zScore: number;
}

/** One month of a segment: principal outstanding and the part 30 or more days past due. */
export interface RateMonth {
  period: Period;
  base: number;
  part: number;
  rate: number;
}

export interface SegmentDpdCheck {
  kind: 'SEGMENT_DPD';
  raised: boolean;
  dimension: PortfolioSegmentDimension;
  segment: string;
  /** The segment's share of its dimension's principal in the latest month. */
  share: number;
  /** The first month and the three after it, oldest first. */
  months: RateMonth[];
  /** The latest rate minus the first. */
  rise: number;
}

export interface RollRateCheck {
  kind: 'ROLL_RATE';
  raised: boolean;
  /** The 12 months before and the latest, oldest first: current principal and what rolled to 30-59 days. */
  months: RateMonth[];
  rate: number;
  mean: number;
  sd: number;
  zScore: number;
}

export type SignalCheck = CohortCdrCheck | SegmentDpdCheck | RollRateCheck;

export interface Signals {
  asOf: Period;
  /** The raised checks, in the order the page lists them. */
  raised: SignalCheck[];
  /** Every check, raised or not. */
  cohorts: CohortCdrCheck[];
  segments: SegmentDpdCheck[];
  roll: RollRateCheck | null;
}

/** A segment's month, summed over cohorts or not: the rule sums them. */
export interface SegmentRateRow {
  period: Period;
  dimension: PortfolioSegmentDimension;
  segment: string;
  outstandingPrincipal: number;
  dpd30PlusPrincipal: number;
}

/** A month's roll from current, summed over cohorts or not. */
export interface RollRateRow {
  period: Period;
  /** Last month's current principal. */
  exposure: number;
  /** Of it, principal 30 to 59 days past due this month. */
  rolled: number;
}

export interface SignalInputs {
  asOf: Period;
  curveRows: readonly CohortCurveRow[];
  segmentRows: readonly SegmentRateRow[];
  rollRows: readonly RollRateRow[];
}

/** The months each rule reads, as of the book's last month. */
export function signalWindows(asOf: Period): { segmentFrom: Period; rollFrom: Period; to: Period } {
  return { segmentFrom: addMonths(asOf, -SIGNAL_RULES.segmentRises), rollFrom: addMonths(asOf, -SIGNAL_RULES.rollWindow), to: asOf };
}

const side = (group: string, p: { loans: number; defaults: number; exposure: number; defaultedExposure: number; cdr: number }): CohortSide => ({
  group,
  loans: p.loans,
  defaults: p.defaults,
  exposure: p.exposure,
  defaultedExposure: p.defaultedExposure,
  cdr: p.cdr,
});

/** Each year against the year before, at 12 months on book or the furthest the newer year has reached. */
export function cohortCdrChecks(rows: readonly CohortCurveRow[]): CohortCdrCheck[] {
  const years = cohortGroups(rows).years;
  const mobs = [...AGGREGATE_MOBS].filter((m) => m <= SIGNAL_RULES.cohortMonthsOnBook).sort((a, b) => b - a);
  const checks: CohortCdrCheck[] = [];
  for (let i = 1; i < years.length; i++) {
    const targetCurve = curveFor(rows, years[i]!);
    const baselineCurve = curveFor(rows, years[i - 1]!);
    const mob = mobs.find((m) => pointAt(targetCurve, m) && pointAt(baselineCurve, m));
    if (mob === undefined) continue;
    const t = pointAt(targetCurve, mob)!;
    const b = pointAt(baselineCurve, mob)!;
    const zScore = twoProportionZ(t.defaults, t.loans, b.defaults, b.loans);
    const change = t.cdr - b.cdr;
    checks.push({
      kind: 'COHORT_CDR',
      raised: change > 0 && zScore >= SIGNAL_RULES.cohortMinZ - EPSILON,
      target: side(years[i]!, t),
      baseline: side(years[i - 1]!, b),
      monthsOnBook: mob,
      change,
      zScore,
    });
  }
  return checks;
}

const rateMonth = (period: Period, base: number, part: number): RateMonth => ({ period, base, part, rate: base === 0 ? 0 : part / base });

/** Each segment holding enough principal, over the latest month and the three before it. */
export function segmentDpdChecks(rows: readonly SegmentRateRow[], asOf: Period): SegmentDpdCheck[] {
  const periods = Array.from({ length: SIGNAL_RULES.segmentRises + 1 }, (_, i) => addMonths(asOf, i - SIGNAL_RULES.segmentRises));
  const sums = new Map<string, { base: number; part: number }>();
  for (const r of rows) {
    if (!periods.includes(r.period)) continue;
    const key = `${r.dimension}|${r.segment}|${r.period}`;
    const s = sums.get(key) ?? { base: 0, part: 0 };
    s.base += r.outstandingPrincipal;
    s.part += r.dpd30PlusPrincipal;
    sums.set(key, s);
  }
  const checks: SegmentDpdCheck[] = [];
  for (const dimension of PORTFOLIO_SEGMENT_DIMENSIONS) {
    const segments = [...new Set(rows.filter((r) => r.dimension === dimension).map((r) => r.segment))].sort();
    const total = segments.reduce((n, s) => n + (sums.get(`${dimension}|${s}|${asOf}`)?.base ?? 0), 0);
    for (const segment of segments) {
      const months = periods.map((p) => {
        const s = sums.get(`${dimension}|${segment}|${p}`);
        return s ? rateMonth(p, s.base, s.part) : null;
      });
      if (months.some((m) => m === null || m.base === 0)) continue;
      const ms = months as RateMonth[];
      const share = total === 0 ? 0 : ms.at(-1)!.base / total;
      if (share < SIGNAL_RULES.segmentMinShare - EPSILON) continue;
      const rise = ms.at(-1)!.rate - ms[0]!.rate;
      const everyMonth = ms.every((m, i) => i === 0 || m.rate > ms[i - 1]!.rate);
      checks.push({ kind: 'SEGMENT_DPD', raised: everyMonth && rise >= SIGNAL_RULES.segmentMinRise - EPSILON, dimension, segment, share, months: ms, rise });
    }
  }
  return checks;
}

/** The latest month's roll from current to 30 days past due against the 12 months before; null without all 13. */
export function rollRateCheck(rows: readonly RollRateRow[], asOf: Period): RollRateCheck | null {
  const periods = Array.from({ length: SIGNAL_RULES.rollWindow + 1 }, (_, i) => addMonths(asOf, i - SIGNAL_RULES.rollWindow));
  const months: RateMonth[] = [];
  for (const p of periods) {
    const own = rows.filter((r) => r.period === p);
    const base = own.reduce((n, r) => n + r.exposure, 0);
    if (base === 0) return null;
    months.push(rateMonth(p, base, own.reduce((n, r) => n + r.rolled, 0)));
  }
  const before = months.slice(0, -1).map((m) => m.rate);
  const mean = before.reduce((n, x) => n + x, 0) / before.length;
  const sd = Math.sqrt(before.reduce((n, x) => n + (x - mean) ** 2, 0) / (before.length - 1));
  const rate = months.at(-1)!.rate;
  const zScore = sd === 0 ? 0 : (rate - mean) / sd;
  return { kind: 'ROLL_RATE', raised: zScore >= SIGNAL_RULES.rollMinZ - EPSILON, months, rate, mean, sd, zScore };
}

/** Every rule over the inputs, and the raised checks in the order the page lists them. */
export function emergingSignals(inputs: SignalInputs): Signals {
  const cohorts = cohortCdrChecks(inputs.curveRows);
  const segments = segmentDpdChecks(inputs.segmentRows, inputs.asOf);
  const roll = rollRateCheck(inputs.rollRows, inputs.asOf);
  const raised: SignalCheck[] = [
    ...cohorts.filter((c) => c.raised).sort((a, b) => b.zScore - a.zScore),
    ...segments.filter((s) => s.raised).sort((a, b) => b.rise - a.rise),
    ...(roll?.raised ? [roll] : []),
  ];
  return { asOf: inputs.asOf, raised, cohorts, segments, roll };
}

/** The rules' inputs from the generated book, as the stored tables hold them (before rounding). */
export function signalInputsFromBook(book: readonly BookLoan[], asOf: Period): SignalInputs {
  const summaries: LoanSummary[] = book.map((l) => l.summary);
  const { segmentFrom, rollFrom } = signalWindows(asOf);
  return {
    asOf,
    curveRows: buildCohortAggregates(summaries, asOf)
      .filter((r) => r.dimension === 'all')
      .map((r) => ({ cohort: r.cohort, monthsOnBook: r.monthsOnBook, loans: r.loans, exposure: r.exposure, defaults: r.defaults, defaultedExposure: r.defaultedExposure })),
    segmentRows: portfolioSegmentMonths(book)
      .filter((m) => m.period >= segmentFrom && m.period <= asOf)
      .map((m) => ({ period: m.period, dimension: m.dimension, segment: m.segment, outstandingPrincipal: m.outstandingPrincipal, dpd30PlusPrincipal: m.dpd30PlusPrincipal })),
    rollRows: rollMonths(book)
      .filter((m) => m.period >= rollFrom && m.period <= asOf)
      .map((m) => ({ period: m.period, exposure: m.exposure['0'], rolled: m.flows['0']['1'] })),
  };
}

/** The signals the generated book raises, which `npm run summary` prints. */
export const signalsFromBook = (book: readonly BookLoan[], asOf: Period): Signals => emergingSignals(signalInputsFromBook(book, asOf));
