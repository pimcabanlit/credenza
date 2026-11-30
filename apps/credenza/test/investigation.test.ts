// The cohort curves for the global page (Phase 3, task 2): what the resolver reads and returns, on a
// stub runner that answers the seed log and cohort_default_agg as Forge SQL would, and the page's
// pure helpers: the pickers, the pair it opens on, the chart's rows and the notes.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AGGREGATE_MOBS,
  buildCohortAggregates,
  cdrAt,
  cohortsFor,
  DEFAULT_CONFIG,
  generatePortfolio,
  type CurveRow,
  type SeedRunRow,
  type SqlRunner,
  type Statement,
} from '@credenza/core';

vi.mock('../src/setup/service', () => ({ isSetupReady: vi.fn(async () => true) }));
vi.mock('../src/atlassian/admin', () => ({ isJiraAdmin: vi.fn(async () => true) }));
vi.mock('../src/db/forge-sql', () => ({ forgeSql: { read: vi.fn(), write: vi.fn() } }));

const { getCurves, getViewer, readCurves } = await import('../src/investigation/curves');
const { bookSpan, chartRows, comparisonTile, curveTable, groupOptions, initialPair, percent, pickNote, points, whereToLook, yearRows } = await import('../src/frontend/investigation-text');
const { isSetupReady } = await import('../src/setup/service');
const { isJiraAdmin } = await import('../src/atlassian/admin');

// A small book with the default book's window: the same years, quarters and months observed.
const config = { ...DEFAULT_CONFIG, loansPerMonth: 60 };
const loans = [...generatePortfolio(config)].map((l) => l.summary);
const stored: CurveRow[] = buildCohortAggregates(loans, config.asOfPeriod)
  .filter((r) => r.dimension === 'all')
  .map((r) => ({
    cohort: r.cohort,
    months_on_book: r.monthsOnBook,
    loans: String(r.loans),
    exposure: r.exposure.toFixed(2),
    defaults: String(r.defaults),
    defaulted_exposure: r.defaultedExposure.toFixed(2),
  }));

function run(status: string): SeedRunRow {
  return {
    run_id: 'run-1',
    seed: config.seed,
    first_origination_period: config.firstOriginationPeriod,
    last_origination_period: config.lastOriginationPeriod,
    as_of_period: config.asOfPeriod,
    loans_per_month: config.loansPerMonth,
    chunks_total: 15,
    status,
    started_at: '2026-11-30 05:00:00',
    finished_at: status === 'RUNNING' ? null : '2026-11-30 05:05:18',
  };
}

/** Answers the latest run and the curve query; anything else throws, so no other read passes unseen. */
function stub(latest: SeedRunRow | null, rows: CurveRow[] = stored): SqlRunner & { reads: Statement[] } {
  const reads: Statement[] = [];
  return {
    reads,
    write: async () => {
      throw new Error('The curves never write');
    },
    read: async <T>(s: Statement) => {
      reads.push(s);
      if (/FROM seed_run/.test(s.query)) return (latest ? [latest] : []) as T[];
      if (/FROM cohort_default_agg/.test(s.query)) return rows as T[];
      throw new Error(`Unexpected read: ${s.query}`);
    },
  };
}

describe('the curves the global page reads', () => {
  beforeEach(() => {
    vi.mocked(isSetupReady).mockResolvedValue(true);
  });

  it('are NO_BOOK before any load, while one runs and after one failed, without reading cohort_default_agg', async () => {
    for (const latest of [null, run('RUNNING'), run('FAILED')]) {
      const runner = stub(latest);
      expect(await readCurves(runner)).toEqual({ state: 'NO_BOOK' });
      expect(runner.reads.map((s) => s.query).filter((q) => q.includes('cohort_default_agg'))).toEqual([]);
    }
  });

  it('are NO_BOOK before setup is complete, with no SQL', async () => {
    vi.mocked(isSetupReady).mockResolvedValue(false);
    const { forgeSql } = await import('../src/db/forge-sql');
    expect(await getCurves()).toEqual({ state: 'NO_BOOK' });
    expect(forgeSql.read).not.toHaveBeenCalled();
  });

  it('give every year and quarter of a DONE load its curve in two reads, with the pair the page opens on', async () => {
    const runner = stub(run('DONE'));
    const view = await readCurves(runner);
    expect(runner.reads).toHaveLength(2);
    if (view.state !== 'READY') throw new Error('expected READY');
    expect(view.asOfPeriod).toBe(config.asOfPeriod);
    expect(view.years).toEqual(['2022', '2023', '2024', '2025']);
    expect(view.quarters).toHaveLength(15);
    expect(view.curves.map((c) => c.group)).toEqual([...view.years, ...view.quarters]);
    expect(view.monthsOnBook).toEqual([...AGGREGATE_MOBS]);
    expect(view.headlineMonthsOnBook).toBe(12);
    expect(view.defaults).toEqual({ target: '2024', baseline: '2023', monthsOnBook: 12 });

    for (const group of ['2024', '2023Q2']) {
      const cohorts = new Set(cohortsFor(group));
      const inGroup = loans.filter((l) => cohorts.has(l.origination.cohort));
      const curve = view.curves.find((c) => c.group === group)!;
      for (const m of AGGREGATE_MOBS) {
        const expected = cdrAt(inGroup, m, config.asOfPeriod);
        const point = curve.points.find((p) => p.monthsOnBook === m);
        if (expected === null) expect(point, `${group} at ${m}`).toBeUndefined();
        else expect(point).toEqual({ monthsOnBook: m, cdr: expect.closeTo(expected.cdr, 10), loans: expected.loans });
      }
    }
  });

  it('refuse a result the cap would cut short', async () => {
    await expect(readCurves(stub(run('DONE'), Array.from({ length: 601 }, () => stored[0]!)))).rejects.toThrow('cohort rows');
  });

  it('tell the page whether the viewer is a Jira admin', async () => {
    expect(await getViewer()).toEqual({ isAdmin: true });
    vi.mocked(isJiraAdmin).mockResolvedValueOnce(false);
    expect(await getViewer()).toEqual({ isAdmin: false });
  });
});

describe('the page picks and draws', async () => {
  const view = await readCurves(stub(run('DONE')));
  if (view.state !== 'READY') throw new Error('expected READY');

  it('lists years, then quarters, each under a heading', () => {
    const [years, quarters] = groupOptions(view);
    expect(years).toEqual({ label: 'Years', options: ['2022', '2023', '2024', '2025'].map((g) => ({ label: g, value: g })) });
    expect(quarters!.label).toBe('Quarters');
    expect(quarters!.options[0]).toEqual({ label: '2022Q1', value: '2022Q1' });
    expect(groupOptions({ ...view, quarters: [] })).toHaveLength(1);
  });

  it("opens on the server's pair, else the latest two years or quarters", () => {
    expect(initialPair(view)).toEqual({ target: '2024', baseline: '2023' });
    expect(initialPair({ ...view, defaults: null })).toEqual({ target: '2025', baseline: '2024' });
    expect(initialPair({ ...view, defaults: null, years: ['2025'], quarters: ['2025Q2', '2025Q3'] })).toEqual({ target: '2025Q3', baseline: '2025Q2' });
    expect(initialPair({ ...view, defaults: null, years: ['2025'], quarters: ['2025Q3'] })).toBeNull();
  });

  it('charts both cohorts in %, sorted by month, a line ending where its data ends', () => {
    const rows = chartRows(view, ['2024', '2023']);
    expect(rows.filter((r) => r.cohort === '2024').map((r) => r.monthsOnBook)).toEqual([3, 6, 9, 12, 18]);
    expect(rows.filter((r) => r.cohort === '2023').map((r) => r.monthsOnBook)).toEqual([3, 6, 9, 12, 18, 24]);
    expect(rows.map((r) => r.monthsOnBook)).toEqual([...rows.map((r) => r.monthsOnBook)].sort((a, b) => a - b));
    expect(rows.slice(0, 2).map((r) => r.cohort)).toEqual(['2024', '2023']);
    const at12 = view.curves.find((c) => c.group === '2024')!.points.find((p) => p.monthsOnBook === 12)!;
    expect(rows.find((r) => r.cohort === '2024' && r.monthsOnBook === 12)!.cdr).toBe(Number((at12.cdr * 100).toFixed(2)));
    expect(chartRows(view, ['2024', '2024'])).toHaveLength(5);
    expect(chartRows(view, ['2019', '2024'])).toHaveLength(5);
  });

  it('says when the picks need a word', () => {
    expect(pickNote(view, '2024', '2023')).toBeNull();
    expect(pickNote(view, '2024', '2024')).toBe('Pick two different cohorts to compare them.');
    expect(pickNote(view, '2019', '2024')).toBe('2019 has no loans observed yet.');
    expect(pickNote(view, '2019', '2018')).toBe('2019 and 2018 have no loans observed yet.');
  });

  it('lays the two curves out as a table beside the chart, the picked month in bold', () => {
    const rows = curveTable(view, '2024', '2023', 12);
    expect(rows.map((r) => r.monthsOnBook)).toEqual([3, 6, 9, 12, 18, 24]);
    expect(rows.filter((r) => r.picked).map((r) => r.monthsOnBook)).toEqual([12]);
    const at = (g: string, m: number) => view.curves.find((c) => c.group === g)!.points.find((p) => p.monthsOnBook === m)!.cdr;
    expect(rows[3]).toEqual({ monthsOnBook: 12, baseline: percent(at('2023', 12)), target: percent(at('2024', 12)), change: points(at('2024', 12) - at('2023', 12)), picked: true });
    // 2024 has not reached 24 months: no figure and no change.
    expect(rows[5]).toMatchObject({ target: 'Not yet', change: '' });
    // A month neither cohort has reached has no row.
    expect(curveTable(view, '2025', '2025Q3', 12).map((r) => r.monthsOnBook)).toEqual([3, 6, 9]);
  });

  it('sums the book up on the overview', () => {
    expect(bookSpan(view)).toBe('Jan 2022 to Sep 2025');
    expect(bookSpan({ ...view, quarters: [] })).toBeNull();
    const at = (g: string) => view.curves.find((c) => c.group === g)!.points.find((p) => p.monthsOnBook === 12)!;
    expect(comparisonTile(view)).toEqual({ label: '2024 against 2023, at 12 months', value: `${points(at('2024').cdr - at('2023').cdr)} points`, hint: `${percent(at('2024').cdr)} against ${percent(at('2023').cdr)}` });
    expect(comparisonTile({ ...view, defaults: null })).toBeNull();
    expect(whereToLook(view)).toBe(`By 12 months on book, ${percent(at('2024').cdr)} of the 2024 cohort's balance had defaulted, against ${percent(at('2023').cdr)} for 2023.`);
    expect(yearRows(view)).toEqual([
      ...['2022', '2023', '2024'].map((y) => ({ cohort: y, cdr: percent(at(y).cdr), loans: at(y).loans.toLocaleString('en-US') })),
      { cohort: '2025', cdr: 'Not reached yet', loans: 'None yet' },
    ]);
  });

  it('writes a CDR as a percentage with two decimals', () => {
    expect(percent(0.07878)).toBe('7.88%');
    expect(percent(0)).toBe('0.00%');
  });
});
