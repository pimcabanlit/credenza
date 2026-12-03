// The Portfolio overview's reads (Phase 7, task 9) on the default synthetic book, through core's statements on
// test/support/fake-portfolio-db.ts: the figures `npm run summary` prints, the rows behind each adding up to it,
// and each refusal. The real queries are held to the same engine figures on TiDB in core's integration tests.

import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, generatePortfolio } from '@credenza/core';
import { readCdrGrid, readPortfolio, readRows } from '../src/investigation/portfolio';
import type { PortfolioView } from '../src/shared/portfolio';
import { fakePortfolioDb } from './support/fake-portfolio-db';

const book = [...generatePortfolio(DEFAULT_CONFIG)];
const db = fakePortfolioDb(DEFAULT_CONFIG, book);
const pct = (x: number | undefined) => (x === undefined ? 'n/a' : `${(x * 100).toFixed(2)}%`);
const whole = (x: number) => Math.round(x).toLocaleString('en-US');

type Ready = Extract<PortfolioView, { state: 'READY' }>;
const ready = async (): Promise<Ready> => {
  const view = await readPortfolio(db.runner);
  if (view.state !== 'READY') throw new Error('Expected the overview');
  return view;
};

describe('the Portfolio overview on the synthetic book', () => {
  it('gives the five figures npm run summary prints, each with the period before', async () => {
    const view = await ready();
    const now = view.months.at(-1)!;
    const before = view.months.at(-2)!;
    expect(view.asOfPeriod).toBe('202510');
    expect([now.period, before.period]).toEqual(['202510', '202509']);
    // npm run summary, "The five figures, as the Portfolio overview shows them".
    expect([whole(now.outstandingPrincipal), whole(before.outstandingPrincipal)]).toEqual(['1,040,953,344', '1,041,531,117']);
    expect([pct(now.nplRatio), pct(before.nplRatio)]).toEqual(['7.90%', '7.72%']);
    expect([pct(now.dpd30PlusRate), pct(before.dpd30PlusRate)]).toEqual(['11.41%', '11.42%']);
    expect([view.pd12?.at, view.pd12?.end, pct(view.pd12?.all.pd)]).toEqual(['202410', '202510', '7.04%']);
    expect([view.pd12Before?.at, view.pd12Before?.end, pct(view.pd12Before?.all.pd), view.pd12Before?.all.defaults, view.pd12Before?.all.performing]).toEqual(['202409', '202509', '7.03%', 1712, 24370]);
    expect([view.latestCdr?.group, pct(view.latestCdr?.cdr), view.cdrBefore?.group, pct(view.cdrBefore?.cdr)]).toEqual(['2024', '7.88%', '2023', '6.21%']);
  });

  it('gives the trend, exposure by risk band and the grid as npm run summary prints them', async () => {
    const view = await ready();
    expect(view.months.slice(-6).map((m) => `${m.period} ${pct(m.dpd30PlusRate)} ${pct(m.nplRatio)} ${m.newDefaults}`)).toEqual([
      '202505 10.72% 7.54% 195',
      '202506 11.09% 7.66% 201',
      '202507 11.26% 7.52% 169',
      '202508 11.28% 7.76% 215',
      '202509 11.42% 7.72% 188',
      '202510 11.41% 7.90% 232',
    ]);
    expect(view.exposureByBand.map((b) => `${b.band} ${whole(b.outstandingPrincipal)} ${(b.share * 100).toFixed(1)}% ${pct(b.dpd30PlusRate)}`)).toEqual([
      'A 142,614,812 13.7% 3.04%',
      'B 248,863,985 23.9% 4.69%',
      'C 317,099,881 30.5% 13.91%',
      'D 212,489,890 20.4% 15.11%',
      'E 119,884,776 11.5% 22.13%',
    ]);
    expect(view.pd12?.byBand.map((b) => `${b.band} ${pct(b.pd)}`)).toEqual(['A 1.28%', 'B 3.32%', 'C 7.79%', 'D 10.41%', 'E 16.62%']);
    expect(view.gridYears).toEqual(['2024', '2023', '2022']);
    expect(view.grid?.group).toBe('2024');
    expect(view.grid?.cells).toHaveLength(20);
    const cell = view.grid!.cells.find((c) => c.product === 'PERSONAL' && c.riskBand === 'C')!;
    expect([pct(cell.cdr), cell.defaults, cell.loans]).toEqual(['10.33%', 254, 2503]);
  });

  it("adds each figure's rows up to it: the months, a band, the year's quarters and a grid cell", async () => {
    const view = await ready();
    const sum = <T>(rows: readonly T[], f: (r: T) => number) => rows.reduce((n, r) => n + f(r), 0);
    for (const month of view.months.slice(-2)) {
      const rows = await readRows(db.runner, { kind: 'month', period: month.period });
      if (rows.state !== 'READY' || rows.kind !== 'month') throw new Error('Expected the month');
      expect(rows.rows).toHaveLength(15);
      expect(Math.abs(sum(rows.rows, (r) => r.outstandingPrincipal) - month.outstandingPrincipal)).toBeLessThan(0.01);
      expect(sum(rows.rows, (r) => r.nonPerformingPrincipal) / sum(rows.rows, (r) => r.outstandingPrincipal)).toBeCloseTo(month.nplRatio, 9);
      expect(sum(rows.rows, (r) => r.dpd30PlusPrincipal) / sum(rows.rows, (r) => r.outstandingPrincipal)).toBeCloseTo(month.dpd30PlusRate, 9);
    }
    const c = view.exposureByBand.find((b) => b.band === 'C')!;
    const band = await readRows(db.runner, { kind: 'month', period: view.asOfPeriod, riskBand: 'C' });
    if (band.state !== 'READY' || band.kind !== 'month') throw new Error('Expected the band');
    expect(band.riskBand).toBe('C');
    expect(Math.abs(sum(band.rows, (r) => r.outstandingPrincipal) - c.outstandingPrincipal)).toBeLessThan(0.01);

    const year = view.latestCdr!;
    expect(year.quarters.map((q) => q.cohort)).toEqual(['2024Q1', '2024Q2', '2024Q3', '2024Q4']);
    expect(sum(year.quarters, (q) => q.defaultedExposure) / sum(year.quarters, (q) => q.exposure)).toBeCloseTo(year.cdr, 9);
    expect(sum(year.quarters, (q) => q.loans)).toBe(year.loans);

    const pd = view.pd12!;
    expect(sum(pd.byBand, (b) => b.defaults)).toBe(pd.all.defaults);
    expect(sum(pd.byBand, (b) => b.performing)).toBe(pd.all.performing);

    const cell = view.grid!.cells.find((x) => x.product === 'PERSONAL' && x.riskBand === 'C')!;
    const rows = await readRows(db.runner, { kind: 'cell', group: '2024', product: 'PERSONAL', riskBand: 'C' });
    if (rows.state !== 'READY' || rows.kind !== 'cell') throw new Error('Expected the cell');
    expect([sum(rows.rows, (r) => r.loans), sum(rows.rows, (r) => r.defaults)]).toEqual([cell.loans, cell.defaults]);
    expect(sum(rows.rows, (r) => r.defaultedExposure) / sum(rows.rows, (r) => r.exposure)).toBeCloseTo(cell.cdr, 9);
    // The grid's cells add up to the year's CDR: every loan observed 12 months is in one product and band.
    expect(sum(view.grid!.cells, (x) => x.defaultedExposure) / sum(view.grid!.cells, (x) => x.exposure)).toBeCloseTo(year.cdr, 9);
  });

  it('reads the grid for another year', async () => {
    const result = await readCdrGrid(db.runner, { group: '2023' });
    if (result.state !== 'READY') throw new Error('Expected the grid');
    expect(result.grid.group).toBe('2023');
    expect(result.grid.cells).toHaveLength(20);
  });

  it('refuses what is not a year, a month, a product or a risk band, before reading anything', async () => {
    const reads = db.reads.length;
    for (const payload of [undefined, null, 'x', {}, { kind: 'loan' }, { kind: 'month' }, { kind: 'month', period: '2025-10' }, { kind: 'month', period: '202510', riskBand: 'Z' }, { kind: 'month', period: '202510', riskBand: 3 }, { kind: 'cell', group: '2024Q1', product: 'SME', riskBand: 'C' }, { kind: 'cell', group: '2024', product: "SME' OR 1=1", riskBand: 'C' }, { kind: 'cell', group: '2024', product: 'SME', riskBand: 'F' }]) {
      expect((await readRows(db.runner, payload)).state, JSON.stringify(payload)).toBe('INVALID');
    }
    for (const payload of [undefined, {}, { group: 2024 }, { group: '2024Q1' }, { group: "2024'" }]) {
      expect((await readCdrGrid(db.runner, payload)).state, JSON.stringify(payload)).toBe('INVALID');
    }
    expect(db.reads.length).toBe(reads);
  });

  it('says there is no book when the book is loaded again during the reads, and never a total of zeros', async () => {
    const moving = fakePortfolioDb(DEFAULT_CONFIG, book);
    moving.beforeRead = (s) => {
      if (/FROM portfolio_month_agg/.test(s.query)) moving.run = { ...moving.run, run_id: 'run-2', status: 'RUNNING', finished_at: null };
    };
    expect(await readPortfolio(moving.runner)).toEqual({ state: 'NO_BOOK' });
    expect(await readRows(moving.runner, { kind: 'month', period: '202510' })).toEqual({ state: 'NO_BOOK' });

    // A month the book doesn't have, or a cell no loan has been observed in, is refused rather than shown as zeros.
    const none = await readRows(db.runner, { kind: 'month', period: '209912' });
    expect(none.state).toBe('INVALID');
    expect((await readRows(db.runner, { kind: 'cell', group: '2025', product: 'SME', riskBand: 'A' })).state).toBe('INVALID');
  });

  it("sends each rows' total as core adds it up, equal to the figure on the page", async () => {
    const view = await ready();
    const month = await readRows(db.runner, { kind: 'month', period: '202510' });
    if (month.state !== 'READY' || month.kind !== 'month') throw new Error('Expected the month');
    const now = view.months.at(-1)!;
    expect(Math.abs(month.total.outstandingPrincipal - now.outstandingPrincipal)).toBeLessThan(0.01);
    expect([pct(month.total.nplRatio), pct(month.total.dpd30PlusRate)]).toEqual(['7.90%', '11.41%']);
    const cell = await readRows(db.runner, { kind: 'cell', group: '2024', product: 'PERSONAL', riskBand: 'C' });
    if (cell.state !== 'READY' || cell.kind !== 'cell') throw new Error('Expected the cell');
    expect([cell.total.loans, cell.total.defaults, pct(cell.total.cdr)]).toEqual([2503, 254, '10.33%']);
  });

  it('says there is no book until the latest load is DONE', async () => {
    const loading = fakePortfolioDb(DEFAULT_CONFIG, book.slice(0, 10), 'RUNNING');
    expect(await readPortfolio(loading.runner)).toEqual({ state: 'NO_BOOK' });
    expect(await readCdrGrid(loading.runner, { group: '2024' })).toEqual({ state: 'NO_BOOK' });
    expect(await readRows(loading.runner, { kind: 'month', period: '202510' })).toEqual({ state: 'NO_BOOK' });
    expect(loading.reads.every((s) => /FROM seed_run/.test(s.query))).toBe(true);
  });
});
