// The drill-down for the global page (Phase 3, task 3): every refusal and each outcome of
// runDrillDown, on a stand-in for Forge SQL that answers the reads for a generated book, and the
// table's cells against what `npm run summary` prints for 2024 against 2023.

import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, DRILL_DEFAULTS, drillDown as drillDownInMemory, cohortsFor, generatePortfolio, type LoanSummary } from '@credenza/core';
import { fakeBookDb } from './support/fake-book-db';

vi.mock('../src/setup/service', () => ({ isSetupReady: vi.fn(async () => false) }));
vi.mock('../src/db/forge-sql', () => ({ forgeSql: { read: vi.fn(), write: vi.fn() } }));

const { drillDown, runDrillDown } = await import('../src/investigation/drilldown');
const { drillAnswer, headlineText, segmentText, stepCells, points, STEP_COLUMNS } = await import('../src/frontend/investigation-text');

const book = (seed: number) => {
  const config = { ...DEFAULT_CONFIG, seed };
  return { config, loans: [...generatePortfolio(config)].map((l) => l.summary) };
};
const main = book(DEFAULT_CONFIG.seed);
const inGroup = (loans: LoanSummary[], group: string) => {
  const cohorts = new Set(cohortsFor(group));
  return loans.filter((l) => cohorts.has(l.origination.cohort));
};

const dbs = new Map<string, ReturnType<typeof fakeBookDb>>();
function deps(b = main, status = 'DONE') {
  const key = `${b.config.seed}|${status}`;
  const db = dbs.get(key) ?? fakeBookDb(b.config, b.loans, status);
  dbs.set(key, db);
  db.reads.length = 0;
  const lines: string[] = [];
  let t = 0;
  return { db, lines, deps: { runner: db.runner, log: (l: string) => lines.push(l), now: () => (t += 250) } };
}

describe('the drill-down the global page runs', () => {
  it('finds the same path and figures as the in-memory engine for 2024 against 2023, and logs its time and queries', async () => {
    const { db, lines, deps: d } = deps();
    const view = await runDrillDown({ target: '2024', baseline: '2023', monthsOnBook: 12 }, d);
    if (view.outcome !== 'FOUND') throw new Error(`expected FOUND, got ${view.outcome}`);

    const expected = await drillDownInMemory(inGroup(main.loans, '2024'), inGroup(main.loans, '2023'), 12, main.config.asOfPeriod);
    expect(view.steps).toEqual(
      expected.map(({ driver: e }) => ({
        dimension: e.dimension,
        segment: e.segment,
        baselineCdr: expect.closeTo(e.baselineCdr, 12),
        targetCdr: expect.closeTo(e.targetCdr, 12),
        baselineWeight: expect.closeTo(e.baselineWeight, 12),
        targetWeight: expect.closeTo(e.targetWeight, 12),
        rateEffect: expect.closeTo(e.rateEffect, 12),
        mixEffect: expect.closeTo(e.mixEffect, 12),
        shareOfChange: expect.closeTo(e.shareOfChange, 12),
        lift: expect.closeTo(e.lift, 12),
        zScore: expect.closeTo(e.zScore, 12),
      })),
    );
    expect(view.thresholds).toEqual(DRILL_DEFAULTS);
    expect(headlineText(view.headline)).toBe('CDR at 12 months: 6.21% for 2023, 7.88% for 2024, up 1.67 points.');

    // npm run summary: channel=WEBI 6.22% -> 9.18%, explains 80%; riskBand=C 5.99% -> 14.81%, 87%;
    // incomeVerified=NVRF 18.17% -> 27.75%, 46%.
    const cells = view.steps.map(stepCells);
    expect(cells.map((c) => [c[1], c[2], c[6]])).toEqual([
      ['Channel: Web (WEBI)', '6.22% → 9.18%', '80%'],
      ['Risk band: C', '5.99% → 14.81%', '87%'],
      ['Income: Not verified (NVRF)', '18.17% → 27.75%', '46%'],
    ]);
    expect(cells.every((c) => c.length === STEP_COLUMNS.length)).toBe(true);
    expect(cells[0]![0]).toBe('1');

    // The run, the curves, then one level per step (depth 3), each with 2 grouped queries for every
    // drill dimension not used yet: 14, 12 and 10.
    const grouped = db.reads.filter((s) => s.query.includes('AS segment')).length;
    expect(db.reads).toHaveLength(2 + grouped);
    expect(grouped).toBe(36);
    expect(lines).toEqual([`2024 vs 2023 at 12 months: 3 steps (channel=WEBI > riskBand=C > incomeVerified=NVRF), 36 grouped queries, 250 ms`]);
  });

  it("gives 2023 against 2022 its own answer: no rise, because 2023's CDR at 12 months is the lower", async () => {
    const { db, deps: d } = deps();
    const view = await runDrillDown({ target: '2023', baseline: '2022', monthsOnBook: 12 }, d);
    expect(view.outcome).toBe('NO_RISE');
    expect(drillAnswer(view)).toBe("2023's CDR at 12 months (6.21%) is not above 2022's (6.58%), so there is no rise to explain.");
    expect(db.reads.some((s) => s.query.includes('AS segment'))).toBe(false);
  });

  it('says the rise is spread when no segment passes the thresholds (seed 7, 2023 against 2022)', async () => {
    const { deps: d } = deps(book(7));
    const view = await runDrillDown({ target: '2023', baseline: '2022', monthsOnBook: 12 }, d);
    expect(view.outcome).toBe('SPREAD');
    expect(drillAnswer(view)).toBe(
      'No segment explains at least 25% of the rise beyond its size and beyond noise (a z-score of 2 or more), so the rise is spread across the book.',
    );
  });

  it('says which cohort has not reached the month on book yet', async () => {
    const { deps: d } = deps();
    const view = await runDrillDown({ target: '2025', baseline: '2024', monthsOnBook: 12 }, d);
    expect(view).toEqual({ outcome: 'NOT_OBSERVED', monthsOnBook: 12, missing: ['2025'] });
    expect(drillAnswer(view)).toBe('2025 has no loans observed for 12 months yet. Pick an earlier month on book.');
    expect(await runDrillDown({ target: '2025', baseline: '2024', monthsOnBook: 24 }, d)).toEqual({ outcome: 'NOT_OBSERVED', monthsOnBook: 24, missing: ['2025', '2024'] });
  });

  it('runs on quarters too', async () => {
    const { deps: d } = deps();
    const view = await runDrillDown({ target: '2024Q2', baseline: '2023Q2', monthsOnBook: 12 }, d);
    expect(['FOUND', 'SPREAD', 'NO_RISE']).toContain(view.outcome);
  });

  it.each([
    [null, 'Pick two cohorts and a month on book.'],
    ['2024', 'Pick two cohorts and a month on book.'],
    [{ target: 2024, baseline: '2023', monthsOnBook: 12 }, 'Each cohort must be a year, such as 2024, or a quarter, such as 2024Q1.'],
    [{ target: '2024', baseline: "2023' OR 1=1", monthsOnBook: 12 }, 'Each cohort must be a year, such as 2024, or a quarter, such as 2024Q1.'],
    [{ target: '2024Q5', baseline: '2023', monthsOnBook: 12 }, 'Each cohort must be a year, such as 2024, or a quarter, such as 2024Q1.'],
    [{ target: '2024', baseline: '2023', monthsOnBook: 7 }, 'Months on book must be one of 3, 6, 9, 12, 18, 24.'],
    [{ target: '2024', baseline: '2023', monthsOnBook: '12' }, 'Months on book must be one of 3, 6, 9, 12, 18, 24.'],
    [{ target: '2024', baseline: '2023' }, 'Months on book must be one of 3, 6, 9, 12, 18, 24.'],
    [{ target: '2024', baseline: '2024', monthsOnBook: 12 }, 'Pick two different cohorts.'],
    [{ target: '2024', baseline: '2024Q1', monthsOnBook: 12 }, "2024 and 2024Q1 share loans. Pick two cohorts that don't overlap."],
    [{ target: '2024', baseline: '2019', monthsOnBook: 12 }, 'The book has no 2019 cohort.'],
  ])('refuses %j on the server, before any grouped query', async (payload, reason) => {
    const { db, deps: d } = deps();
    const view = await runDrillDown(payload, d);
    expect(view).toEqual({ outcome: 'INVALID', reason });
    expect(drillAnswer(view)).toBe(reason);
    expect(db.reads.some((s) => s.query.includes('AS segment'))).toBe(false);
  });

  it('is NO_BOOK while a load runs or after one failed, and before setup is complete with no SQL', async () => {
    for (const status of ['RUNNING', 'FAILED']) {
      const { db, deps: d } = deps(main, status);
      expect(await runDrillDown({ target: '2024', baseline: '2023', monthsOnBook: 12 }, d)).toEqual({ outcome: 'NO_BOOK' });
      expect(db.reads).toHaveLength(1);
    }
    const { forgeSql } = await import('../src/db/forge-sql');
    expect(await drillDown({ target: '2024', baseline: '2023', monthsOnBook: 12 })).toEqual({ outcome: 'NO_BOOK' });
    expect(forgeSql.read).not.toHaveBeenCalled();
  });
});

describe("the drill-down's words", () => {
  it('names segments in words and keeps the code', () => {
    expect(segmentText('channel', 'WEBI')).toBe('Channel: Web (WEBI)');
    expect(segmentText('incomeVerified', 'NVRF')).toBe('Income: Not verified (NVRF)');
    expect(segmentText('dtiBand', '40-50%')).toBe('Debt-to-income: 40-50%');
    expect(segmentText('product', 'SME')).toBe('Product: SME loan (SME)');
    expect(segmentText('region', 'NCR')).toBe('Region: NCR');
    expect(segmentText('channel', 'XXXX')).toBe('Channel: XXXX');
  });

  it('writes effects in signed points', () => {
    expect(points(0.01336)).toBe('+1.34');
    expect(points(-0.00092)).toBe('-0.09');
    expect(points(0.00001)).toBe('0.00');
    expect(points(-0.00001)).toBe('0.00');
  });

  it('says plainly when there is no book', () => {
    expect(drillAnswer({ outcome: 'NO_BOOK' })).toBe('The drill-down runs once the book is loaded.');
  });
});
