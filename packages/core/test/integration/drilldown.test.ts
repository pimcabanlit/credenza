// The full default book in the smaller tables on a real TiDB: the drill-down from the database's
// grouped counts gives the same path and figures as the in-memory engine, and the NPL ratio, the
// 12-month recovery rate and the roll rates still come out of the stored tables. Each grouped query's
// time, run one at a time, is checked against Forge SQL's 5-second SELECT limit, with room to spare
// because this TiDB is local.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DRILL_DIMENSIONS, drillDown, drillDownFrom } from '../../src/analysis/drilldown';
import { DEFAULT_CONFIG } from '../../src/generator/config';
import { generatePortfolio, type GeneratedLoan } from '../../src/generator/generator';
import { emptyRollFlows, nplRatio, recoveryRate, rollMatrix, rollRates, type RollFrom } from '../../src/metrics/portfolio';
import { addMonths } from '../../src/period';
import { bucketQuery, cohortsFor, queryBucketSource, type BucketRow, type Statement } from '../../src/sql/queries';
import { originationRow, outcomeRow, portfolioMonths, portfolioRow, rollMonths, rollRows } from '../../src/sql/rows';
import type { LoanPerformanceMonth, LoanSummary } from '../../src/types';
import { createTestDatabase, TIDB_URL, type TestDatabase } from '../support/tidb';

const asOf = DEFAULT_CONFIG.asOfPeriod;

describe.skipIf(!TIDB_URL)('the full book on TiDB', () => {
  let db: TestDatabase;
  let loans: GeneratedLoan[] = [];
  const run = (s: Statement): Promise<readonly BucketRow[]> => db.rows<BucketRow>(s.query, s.params);
  const year = (y: number): LoanSummary[] => loans.map((l) => l.summary).filter((s) => s.origination.cohort.startsWith(String(y)));
  const monthRows = (period: string): LoanPerformanceMonth[] => loans.flatMap((l) => l.months.filter((m) => m.period === period));

  beforeAll(async () => {
    loans = [...generatePortfolio()];
    db = await createTestDatabase();
    await db.migrate();
    await db.insert('loan_origination', loans.map((l) => originationRow(l.origination)));
    await db.insert('loan_outcome', loans.map((l) => outcomeRow(l.summary, asOf)));
    await db.insert('portfolio_month_agg', portfolioMonths(loans).map(portfolioRow));
    await db.insert('roll_rate_agg', rollMonths(loans).flatMap(rollRows));
  }, 300_000);
  afterAll(async () => {
    await db?.drop();
  });

  it.each([
    [2024, 2023],
    [2023, 2022],
  ])('drills down %i against %i to the same path and figures as in memory', async (target, baseline) => {
    const fromDb = await drillDownFrom(queryBucketSource(run, cohortsFor(String(target)), cohortsFor(String(baseline)), 12), 12);
    const inMemory = await drillDown(year(target), year(baseline), 12, asOf);
    expect(fromDb).toEqual(inMemory);
    if (target === 2024) {
      expect(fromDb.map((s) => `${s.driver.dimension}=${s.driver.segment}`)).toEqual(['channel=WEBI', 'riskBand=C', 'incomeVerified=NVRF']);
    }
  });

  it('runs each of the drill-down\'s grouped queries in well under 5 seconds', async () => {
    const steps = await drillDown(year(2024), year(2023), 12, asOf);
    const filters = [{}, ...steps.map((s) => s.filter)];
    const times: number[] = [];
    for (const filter of filters) {
      for (const dimension of DRILL_DIMENSIONS.filter((d) => !(d in filter))) {
        for (const group of ['2024', '2023']) {
          const s = bucketQuery(cohortsFor(group), dimension, filter, 12);
          const started = performance.now();
          await db.rows(s.query, s.params);
          times.push(performance.now() - started);
        }
      }
    }
    console.log(`${times.length} grouped queries: slowest ${Math.max(...times).toFixed(0)} ms, total ${times.reduce((a, b) => a + b, 0).toFixed(0)} ms`);
    expect(Math.max(...times)).toBeLessThan(1_000);
  });

  it('gives the NPL ratio at the cut-off from portfolio_month_agg', async () => {
    const [row] = await db.rows<{ outstanding: string; npl: string }>(
      'SELECT SUM(outstanding_principal) AS outstanding, SUM(non_performing_principal) AS npl FROM portfolio_month_agg WHERE period = ?',
      [asOf],
    );
    const expected = nplRatio(monthRows(asOf), asOf);
    expect(Number(row!.outstanding)).toBeCloseTo(expected.outstandingPrincipal, 0);
    expect(Number(row!.npl) / Number(row!.outstanding)).toBeCloseTo(expected.nplRatio, 6);
  });

  it('gives the 12-month recovery rate from loan_outcome', async () => {
    const [row] = await db.rows<{ defaults: number | string; ead: string; recovered: string }>(
      'SELECT COUNT(*) AS defaults, SUM(ead) AS ead, SUM(recovered_12m) AS recovered FROM loan_outcome WHERE recovery_window_complete = 1',
    );
    const expected = recoveryRate(loans.map((l) => l.summary), 12, asOf);
    expect(Number(row!.defaults)).toBe(expected.defaults);
    expect(Number(row!.recovered) / Number(row!.ead)).toBeCloseTo(expected.recoveryRate, 6);
  });

  it('gives the roll rates into the cut-off month from roll_rate_agg', async () => {
    const rows = await db.rows<Record<string, string | number>>(
      `SELECT from_bucket, SUM(exposure) AS exposure, SUM(to_current) AS c, SUM(to_dpd30) AS d30, SUM(to_dpd60) AS d60,
  SUM(to_default) AS dflt, SUM(to_paid_off) AS paid FROM roll_rate_agg WHERE period = ? GROUP BY from_bucket ORDER BY from_bucket`,
      [asOf],
    );
    const acc = emptyRollFlows();
    for (const r of rows) {
      const from = String(r.from_bucket) as RollFrom;
      acc.exposure[from] = Number(r.exposure);
      acc.flows[from] = { '0': Number(r.c), '1': Number(r.d30), '2': Number(r.d60), default: Number(r.dflt), paidOff: Number(r.paid) };
    }
    const expected = rollRates(monthRows(addMonths(asOf, -1)), monthRows(asOf));
    const stored = rollMatrix(acc);
    for (const from of ['0', '1', '2'] as const) {
      for (const to of ['0', '1', '2', 'default', 'paidOff'] as const) {
        expect(stored.matrix[from][to]).toBeCloseTo(expected.matrix[from][to], 8);
      }
    }
  });
});
