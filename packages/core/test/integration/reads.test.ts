// The investigation page's reads on a real TiDB, for two books: the default seed and seed 7. Each book
// is loaded chunk by chunk with writeChunk, as the app's seed job loads it, and then the curves from
// cohort_default_agg, the drill-down from the grouped counts and a segment's policy mix must equal
// what the in-memory engine gives for the same loans. A finding saved from the drill-down is stored
// once and read back as saved, and its segment's loans are counted as the engine counts them. Each query's time is checked against Forge
// SQL's 5-second SELECT limit, with room to spare because this TiDB is local.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AGGREGATE_MOBS } from '../../src/analysis/aggregates';
import { DRILL_DIMENSIONS, drillDown, drillDownFrom } from '../../src/analysis/drilldown';
import { matchesFilter } from '../../src/analysis/segments';
import { DEFAULT_CONFIG } from '../../src/generator/config';
import { cohortsOf, generatePortfolio } from '../../src/generator/generator';
import { cdrAt, observedMonths } from '../../src/metrics/cdr';
import { cohortCurveQuery, cohortGroups, curveFor, defaultComparison, parseCurveRows, pointAt, type CurveRow } from '../../src/sql/curves';
import {
  bucketQuery,
  cohortsFor,
  exceptionRefsQuery,
  parseExceptionRefs,
  parsePolicyMix,
  policyMixQuery,
  queryBucketSource,
  type BucketRow,
  type PolicyMix,
  type PolicyMixRow,
  type Statement,
} from '../../src/sql/queries';
import { writeChunk, type SqlRunner } from '../../src/sql/seed';
import {
  findingQuery,
  insertFindingStatement,
  listFindingsQuery,
  parseFinding,
  parseFindingList,
  parseSegmentLoans,
  segmentLoansQuery,
  updateFindingLinksStatement,
  type FindingInput,
  type FindingRow,
} from '../../src/sql/findings';
import { exceptionLoansQuery, parseExceptionLoans, type ExceptionLoanRow } from '../../src/sql/sample';
import { overviewFromBook, pd12Start, type PortfolioOverview } from '../../src/analysis/overview';
import {
  asOfOf,
  cdrCellQuery,
  cdrGridQuery,
  monthByCohortQuery,
  observedPd12Query,
  parseCohortCdrRows,
  parseCohortMonthRows,
  parseGridRows,
  parsePdRows,
  parseRecoveryRows,
  parseSegmentRows,
  parseTrendRows,
  parseRollTrendRows,
  parseSegmentTrendRows,
  portfolioTrendQuery,
  recoveryQuery,
  rollTrendQuery,
  segmentFiguresQuery,
  segmentTrendQuery,
  type CohortCdrSqlRow,
  type CohortMonthSqlRow,
  type GridRow,
  type PdRow,
  type RecoveryRow,
  type RollTrendSqlRow,
  type SegmentTrendSqlRow,
  type SegmentRow,
  type TrendRow,
} from '../../src/sql/portfolio';
import { PORTFOLIO_SEGMENT_DIMENSIONS, portfolioMonths, portfolioSegmentMonths, type PortfolioMonth, type PortfolioSegmentMonth } from '../../src/sql/rows';
import { cdrByCohort, monthByCohort, segmentFigures, segmentMonthByCohort, totalOfCdr, totalOfCohorts } from '../../src/analysis/overview';
import { newestPolicy } from '../../src/generator/sample-content';
import { emergingSignals, signalsFromBook, signalWindows, type Signals } from '../../src/analysis/signals';
import type { LoanSummary } from '../../src/types';
import { createTestDatabase, TIDB_URL, type TestDatabase } from '../support/tidb';

describe.skipIf(!TIDB_URL).each([DEFAULT_CONFIG.seed, 7])('the page reads on TiDB (seed %i)', (seed) => {
  const config = { ...DEFAULT_CONFIG, seed };
  const asOf = config.asOfPeriod;
  let db: TestDatabase;
  let runner: SqlRunner;
  let loans: LoanSummary[] = [];
  /** The overview from the generated book, and each segment's figures at the as-of month, by the engine. */
  let overview: PortfolioOverview;
  let segments: Record<string, ReturnType<typeof segmentFigures>> = {};
  /** The cohort months the engine folds, for the rows behind each figure (task 9). */
  let cohortMonths: PortfolioMonth[] = [];
  let segmentMonthsAll: PortfolioSegmentMonth[] = [];
  /** The emerging risk signals from the generated book (task 10). */
  let engineSignals: Signals;
  /** Each read's time, for the last test. */
  const times: { ms: number; query: string }[] = [];

  /** Runs a read as the app's SqlRunner does over Forge SQL, and times it. */
  async function read<T>(s: Statement): Promise<T[]> {
    const started = performance.now();
    const [rows] = await db.connection.execute(s.query, s.params as never[]);
    times.push({ ms: performance.now() - started, query: s.query.slice(0, 50).replace(/\s+/g, ' ') });
    return rows as T[];
  }
  const inGroup = (group: string): LoanSummary[] => {
    const cohorts = new Set(cohortsFor(group));
    return loans.filter((l) => cohorts.has(l.origination.cohort));
  };

  beforeAll(async () => {
    const book = [...generatePortfolio(config)];
    loans = book.map((l) => l.summary);
    overview = overviewFromBook(book, asOf, '2024');
    const segmentMonths = portfolioSegmentMonths(book);
    segments = Object.fromEntries(PORTFOLIO_SEGMENT_DIMENSIONS.map((d) => [d, segmentFigures(segmentMonths, d, asOf)]));
    cohortMonths = portfolioMonths(book);
    segmentMonthsAll = segmentMonths;
    engineSignals = signalsFromBook(book, asOf);
    db = await createTestDatabase();
    await db.migrate();
    runner = {
      write: async (s) => ((await db.connection.execute(s.query, s.params as never[]))[0] as { affectedRows: number }).affectedRows,
      read,
    };
    for (const cohort of cohortsOf(config)) await writeChunk(runner, config, cohort);
    times.length = 0;
  }, 600_000);
  afterAll(async () => {
    await db?.drop();
  });

  it('gives every year and quarter the curve the engine gives in memory', async () => {
    const rows = parseCurveRows(await read<CurveRow>(cohortCurveQuery()));
    const { years, quarters } = cohortGroups(rows);
    expect(years).toEqual(['2022', '2023', '2024', '2025']);
    expect(quarters).toEqual(cohortsOf(config));
    let points = 0;
    for (const group of [...years, ...quarters]) {
      const curve = curveFor(rows, group);
      for (const m of AGGREGATE_MOBS) {
        const expected = cdrAt(inGroup(group), m, asOf);
        const point = pointAt(curve, m);
        if (expected === null) {
          expect(point, `${group} at ${m}`).toBeNull();
          continue;
        }
        points += 1;
        expect(point?.cdr, `${group} at ${m}`).toBeCloseTo(expected.cdr, 10);
        expect(point, `${group} at ${m}`).toMatchObject({ loans: expected.loans, defaults: expected.defaults });
      }
    }
    expect(points).toBeGreaterThan(80);
    expect(defaultComparison(rows)).toEqual({ target: '2024', baseline: '2023', monthsOnBook: 12 });
  });

  it.each([
    ['2024', '2023'],
    ['2023', '2022'],
  ])('drills down %s against %s to the same path and figures as in memory', async (target, baseline) => {
    const run = (s: Statement) => read<BucketRow>(s);
    const fromDb = await drillDownFrom(queryBucketSource(run, cohortsFor(target), cohortsFor(baseline), 12), 12);
    const inMemory = await drillDown(inGroup(target), inGroup(baseline), 12, asOf);
    expect(fromDb).toEqual(inMemory);
    if (target === '2024') expect(fromDb.length).toBeGreaterThan(0);
  });

  it("gives the policy mix of the drill-down's last segment, adding up to that step's loans", async () => {
    const steps = await drillDown(inGroup('2024'), inGroup('2023'), 12, asOf);
    const last = steps.at(-1)!;
    const fromDb = parsePolicyMix(await read<PolicyMixRow>(policyMixQuery(cohortsFor('2024'), last.filter, 12)));

    const segment = inGroup('2024').filter((l) => observedMonths(l, asOf) >= 12 && matchesFilter(l.origination, last.filter));
    const expected = new Map<string, PolicyMix>();
    for (const l of segment) {
      const o = l.origination;
      const p = expected.get(o.policyVersion) ?? { policyVersion: o.policyVersion, loans: 0, exposure: 0, exceptions: 0 };
      p.loans += 1;
      p.exposure += o.originalPrincipal;
      if (o.exceptionRef !== null) p.exceptions += 1;
      expected.set(o.policyVersion, p);
    }
    const want = [...expected.values()].sort((a, b) => (a.policyVersion < b.policyVersion ? -1 : 1));
    const counts = (mix: PolicyMix[]) => mix.map((p) => ({ policyVersion: p.policyVersion, loans: p.loans, exceptions: p.exceptions }));
    expect(counts(fromDb)).toEqual(counts(want));
    fromDb.forEach((p, i) => expect(p.exposure).toBeCloseTo(want[i]!.exposure, 2));

    const stepLoans = fromDb.reduce((n, p) => n + p.loans, 0);
    const counted = cdrAt(segment, 12, asOf)!.loans;
    expect(stepLoans).toBe(counted);
  });

  it("saves the drill-down's last segment as a finding once, reads it back as saved, and counts its loans as the engine does", async () => {
    const steps = await drillDown(inGroup('2024'), inGroup('2023'), 12, asOf);
    const last = steps.at(-1)!;
    const input: FindingInput = {
      targetCohorts: cohortsFor('2024'),
      baselineCohorts: cohortsFor('2023'),
      asOfPeriod: asOf,
      segment: last.filter,
      metric: 'CDR',
      monthsOnBook: 12,
      baseline: last.driver.baselineCdr,
      current: last.driver.targetCdr,
    };
    const id = '6e1d6a8c-3f2b-4d5e-8a9b-0c1d2e3f4a5b';
    await runner.write(insertFindingStatement(id, input, '2026-11-30 07:50:12'));
    // The same finding again changes nothing: one row, as saved first. (Drivers count the row the
    // duplicate key found differently, so the row itself is what's checked, not the count.)
    await runner.write(insertFindingStatement(id, input, '2026-11-30 08:00:00'));

    const stored = parseFinding((await read<FindingRow>(findingQuery(id)))[0]!);
    expect(stored).toMatchObject({ findingId: id, segment: last.filter, monthsOnBook: 12, createdAt: '2026-11-30 07:50:12', jiraIssueKeys: [] });
    expect(Object.keys(stored.segment)).toEqual(Object.keys(last.filter));
    expect(stored.baseline).toBeCloseTo(last.driver.baselineCdr, 6);
    expect(stored.current).toBeCloseTo(last.driver.targetCdr, 6);
    expect(stored.delta).toBeCloseTo(stored.current - stored.baseline, 6);
    expect(parseFindingList(await read<FindingRow>(listFindingsQuery())).findings.map((f) => f.findingId)).toEqual([id]);

    for (const group of ['2024', '2023']) {
      const counted = parseSegmentLoans(await read<{ loans: string }>(segmentLoansQuery(cohortsFor(group), last.filter, 12)));
      const expected = inGroup(group).filter((l) => observedMonths(l, asOf) >= 12 && matchesFilter(l.origination, last.filter)).length;
      expect(counted, group).toBe(expected);
      expect(counted, group).toBeGreaterThan(0);
    }
    // A segment the book doesn't have counts none.
    expect(parseSegmentLoans(await read<{ loans: string }>(segmentLoansQuery(cohortsFor('2024'), { ...last.filter, region: 'NOWHERE' }, 12)))).toBe(0);

    // The Explain step's links: written twice, the same row, and the figures untouched.
    const links = { confluencePageIds: ['7110683'], jiraIssueKeys: ['LEO-56', 'LEO-57'] };
    await runner.write(updateFindingLinksStatement(id, links));
    await runner.write(updateFindingLinksStatement(id, links));
    const linked = parseFinding((await read<FindingRow>(findingQuery(id)))[0]!);
    expect(linked).toMatchObject({ ...links, createdAt: '2026-11-30 07:50:12' });
    expect(linked.current).toBe(stored.current);
  });

  it("reads the exception numbers on the drill-down's last segment, the same as the engine's", async () => {
    const steps = await drillDown(inGroup('2024'), inGroup('2023'), 12, asOf);
    const last = steps.at(-1)!;
    for (const group of ['2024', '2023']) {
      const fromDb = parseExceptionRefs(await read<{ exception_ref: string }>(exceptionRefsQuery(cohortsFor(group), last.filter, 12)));
      const expected = inGroup(group)
        .filter((l) => observedMonths(l, asOf) >= 12 && matchesFilter(l.origination, last.filter) && l.origination.exceptionRef !== null)
        .map((l) => l.origination.exceptionRef!)
        .sort();
      expect(fromDb, group).toEqual({ refs: expected.slice(0, 50), more: expected.length > 50, old: 0 });
      // On the default book: 11 exceptions among the 667 loans of 2024 observed for 12 months.
      if (seed === DEFAULT_CONFIG.seed && group === '2024') expect(fromDb.refs).toHaveLength(11);
    }
  });

  it("reads the newest policy's exceptions for the sample tickets, each once, as the engine books them", async () => {
    const version = newestPolicy().version;
    const exceptions = parseExceptionLoans(await read<ExceptionLoanRow>(exceptionLoansQuery(version)));
    const expected = loans
      .map((l) => l.origination)
      .filter((o) => o.policyVersion === version && o.exceptionRef !== null)
      .map((o) => ({ ref: o.exceptionRef, loanId: o.loanId, dti: o.dti, date: o.originationDate }))
      .sort((a, b) => String(a.ref).localeCompare(String(b.ref)));
    expect(exceptions.map((e) => ({ ref: e.exceptionRef, loanId: e.loanId, dti: e.dti, date: e.originationDate }))).toEqual(expected);
    expect(new Set(exceptions.map((e) => e.exceptionRef)).size).toBe(exceptions.length);
    if (seed === DEFAULT_CONFIG.seed) expect(exceptions).toHaveLength(339);
  });

  it("gives the portfolio overview's figures the engine gives, from the stored tables (Phase 7, task 8)", async () => {
    // Stored sums are of cents rounded per cohort row, so money agrees to within a cent a row.
    const money = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1);
    const rate = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

    const months = parseTrendRows(await read<TrendRow>(portfolioTrendQuery()));
    expect(asOfOf(months)).toBe(asOf);
    expect(months.map((m) => m.period)).toEqual(overview.months.map((m) => m.period));
    for (const [i, m] of months.entries()) {
      const e = overview.months[i]!;
      expect([m.loansOutstanding, m.newDefaults], m.period).toEqual([e.loansOutstanding, e.newDefaults]);
      for (const k of ['outstandingPrincipal', 'dpd30PlusPrincipal', 'nonPerformingPrincipal', 'newDefaultEad', 'recovered'] as const) money(m[k], e[k]);
      rate(m.nplRatio, e.nplRatio);
      rate(m.dpd30PlusRate, e.dpd30PlusRate);
    }

    for (const dimension of PORTFOLIO_SEGMENT_DIMENSIONS) {
      const got = parseSegmentRows(await read<SegmentRow>(segmentFiguresQuery(dimension, asOf)));
      const want = segments[dimension]!;
      expect(got.map((g) => [g.segment, g.loansOutstanding, g.newDefaults]), dimension).toEqual(want.map((w) => [w.segment, w.loansOutstanding, w.newDefaults]));
      for (const [i, g] of got.entries()) {
        money(g.outstandingPrincipal, want[i]!.outstandingPrincipal);
        money(g.dpd30PlusPrincipal, want[i]!.dpd30PlusPrincipal);
        money(g.nonPerformingPrincipal, want[i]!.nonPerformingPrincipal);
        rate(g.share, want[i]!.share);
      }
      // Each dimension's segments add up to the month's totals.
      expect(got.reduce((n, g) => n + g.loansOutstanding, 0)).toBe(months.at(-1)!.loansOutstanding);
    }

    const recovery = parseRecoveryRows(await read<RecoveryRow>(recoveryQuery()));
    expect(recovery.defaults).toBe(overview.recovery.defaults);
    money(recovery.ead, overview.recovery.ead);
    expect(Math.abs(recovery.recovered - overview.recovery.recovered)).toBeLessThan(recovery.defaults * 0.01);
    expect(Math.abs(recovery.recoveryRate - overview.recovery.recoveryRate)).toBeLessThan(1e-4);

    const at = pd12Start(asOf);
    const pd = parsePdRows(at, await read<PdRow>(observedPd12Query(at)));
    expect(pd).toEqual(overview.pd12);

    const grid = parseGridRows('2024', 12, await read<GridRow>(cdrGridQuery('2024', 12)));
    expect(grid.cells.map((c) => [c.product, c.riskBand, c.loans, c.defaults])).toEqual(overview.cdrGrid.cells.map((c) => [c.product, c.riskBand, c.loans, c.defaults]));
    for (const [i, c] of grid.cells.entries()) {
      money(c.exposure, overview.cdrGrid.cells[i]!.exposure);
      rate(c.cdr, overview.cdrGrid.cells[i]!.cdr);
    }

    // The segment read uses its index, not a scan of every cohort's rows.
    const s = segmentFiguresQuery('riskBand', asOf);
    const plan = await db.rows<Record<string, unknown>>(`EXPLAIN ${s.query}`, s.params as never[]);
    expect(JSON.stringify(plan)).toContain('idx_segment_month_period');
  });

  it("gives the rows behind each of the overview's figures, which add up to it (Phase 7, task 9)", async () => {
    const money = (a: number, b: number, within = 1) => expect(Math.abs(a - b)).toBeLessThan(within);
    const rate = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);
    // A month by cohort, whole book: the as-of month and the month before, as the tiles and the trend open them.
    for (const month of overview.months.slice(-2)) {
      const got = parseCohortMonthRows(await read<CohortMonthSqlRow>(monthByCohortQuery(month.period)));
      const want = monthByCohort(cohortMonths, month.period);
      expect(got.map((r) => [r.cohort, r.loansOutstanding, r.newDefaults]), month.period).toEqual(want.map((r) => [r.cohort, r.loansOutstanding, r.newDefaults]));
      for (const [i, r] of got.entries()) money(r.dpd30PlusPrincipal, want[i]!.dpd30PlusPrincipal);
      const total = totalOfCohorts(got);
      money(total.outstandingPrincipal, month.outstandingPrincipal, got.length);
      rate(total.nplRatio, month.nplRatio);
      rate(total.dpd30PlusRate, month.dpd30PlusRate);
    }
    // A risk band's month by cohort, from the new table: adds up to the band's row of the table.
    for (const band of segments.riskBand!) {
      const got = parseCohortMonthRows(await read<CohortMonthSqlRow>(monthByCohortQuery(asOf, band.segment)));
      const want = segmentMonthByCohort(segmentMonthsAll, 'riskBand', band.segment, asOf);
      expect(got.map((r) => [r.cohort, r.loansOutstanding]), band.segment).toEqual(want.map((r) => [r.cohort, r.loansOutstanding]));
      const total = totalOfCohorts(got);
      money(total.outstandingPrincipal, band.outstandingPrincipal, got.length);
      rate(total.dpd30PlusRate, band.dpd30PlusRate);
    }
    // One cell of the grid by cohort, loan by loan: adds up to the cell.
    for (const cell of overview.cdrGrid.cells.filter((c) => c.riskBand === 'C' || c.product === 'SME')) {
      const got = parseCohortCdrRows(await read<CohortCdrSqlRow>(cdrCellQuery('2024', 12, cell.product, cell.riskBand)));
      const want = cdrByCohort(loans, '2024', 12, asOf, cell);
      expect(got.map((r) => [r.cohort, r.loans, r.defaults]), `${cell.product} ${cell.riskBand}`).toEqual(want.map((r) => [r.cohort, r.loans, r.defaults]));
      const total = totalOfCdr(got);
      expect([total.loans, total.defaults]).toEqual([cell.loans, cell.defaults]);
      rate(total.cdr, cell.cdr);
    }
    // A year's CDR at 12 months: the curves' quarters add up to it, as the fifth figure opens them.
    const curves = parseCurveRows(await read<CurveRow>(cohortCurveQuery()));
    const quarters = cohortsFor('2024').flatMap((cohort) => curves.filter((r) => r.cohort === cohort && r.monthsOnBook === 12));
    const year = totalOfCdr(quarters.map((r) => ({ cohort: r.cohort, loans: r.loans, exposure: r.exposure, defaults: r.defaults, defaultedExposure: r.defaultedExposure, cdr: r.defaultedExposure / r.exposure })));
    rate(year.cdr, cdrAt(inGroup('2024'), 12, asOf)!.cdr);
  });

  it('gives the emerging risk signals the engine gives, from the stored tables (Phase 7, task 10)', async () => {
    const rate = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);
    const { segmentFrom, rollFrom, to } = signalWindows(asOf);
    const curveRows = parseCurveRows(await read<CurveRow>(cohortCurveQuery()));
    const segmentRows = parseSegmentTrendRows(await read<SegmentTrendSqlRow>(segmentTrendQuery(segmentFrom, to)));
    const rollRows = parseRollTrendRows(await read<RollTrendSqlRow>(rollTrendQuery(rollFrom, to)));
    const got = emergingSignals({ asOf, curveRows, segmentRows, rollRows });

    expect(got.raised.map((s) => s.kind)).toEqual(engineSignals.raised.map((s) => s.kind));
    expect(got.cohorts.map((c) => [c.target.group, c.baseline.group, c.monthsOnBook, c.raised, c.target.loans, c.target.defaults])).toEqual(
      engineSignals.cohorts.map((c) => [c.target.group, c.baseline.group, c.monthsOnBook, c.raised, c.target.loans, c.target.defaults]),
    );
    for (const [i, c] of got.cohorts.entries()) rate(c.zScore, engineSignals.cohorts[i]!.zScore);
    expect(got.segments.map((s) => [s.dimension, s.segment, s.raised])).toEqual(engineSignals.segments.map((s) => [s.dimension, s.segment, s.raised]));
    for (const [i, s] of got.segments.entries()) {
      rate(s.share, engineSignals.segments[i]!.share);
      s.months.forEach((m, j) => rate(m.rate, engineSignals.segments[i]!.months[j]!.rate));
    }
    expect(got.roll!.raised).toBe(engineSignals.roll!.raised);
    rate(got.roll!.rate, engineSignals.roll!.rate);
    rate(got.roll!.mean, engineSignals.roll!.mean);
    if (seed === DEFAULT_CONFIG.seed) {
      // The done-when: 2024 against 2023 at 12 months is the first signal.
      expect(got.raised[0]).toMatchObject({ kind: 'COHORT_CDR', target: { group: '2024' }, baseline: { group: '2023' }, monthsOnBook: 12 });
    }
  });

  it('answers each read, run alone, in well under the 5-second limit', async () => {
    // The drill-down sends a level's grouped queries together, and this test's one connection runs
    // them in turn, so those timings include the wait. Each read is timed again here on its own.
    const steps = await drillDown(inGroup('2024'), inGroup('2023'), 12, asOf);
    const statements: Statement[] = [
      cohortCurveQuery(),
      policyMixQuery(cohortsFor('2024'), steps.at(-1)?.filter ?? {}, 12),
      portfolioTrendQuery(),
      recoveryQuery(),
      observedPd12Query(pd12Start(asOf)),
      cdrGridQuery('2024', 12),
      ...PORTFOLIO_SEGMENT_DIMENSIONS.map((d) => segmentFiguresQuery(d, asOf)),
      monthByCohortQuery(asOf),
      monthByCohortQuery(asOf, 'C'),
      cdrCellQuery('2024', 12, 'PERSONAL', 'C'),
      segmentTrendQuery(signalWindows(asOf).segmentFrom, asOf),
      rollTrendQuery(signalWindows(asOf).rollFrom, asOf),
    ];
    for (const filter of [{}, ...steps.map((s) => s.filter)]) {
      for (const dimension of DRILL_DIMENSIONS.filter((d) => !(d in filter))) {
        for (const group of ['2024', '2023']) statements.push(bucketQuery(cohortsFor(group), dimension, filter, 12));
      }
    }
    times.length = 0;
    for (const s of statements) await read(s);
    const worst = times.reduce((a, b) => (b.ms > a.ms ? b : a));
    const total = times.reduce((n, t) => n + t.ms, 0);
    console.log(`seed ${seed}: ${times.length} reads one at a time, slowest ${worst.ms.toFixed(0)} ms (${worst.query}…), ${total.toFixed(0)} ms in all`);
    expect(worst.ms).toBeLessThan(1_000);
  });
});
