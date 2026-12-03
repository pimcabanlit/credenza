// The Portfolio overview's words (Phase 7, task 9), on the overview the server reads for the default synthetic
// book: the five figures as npm run summary prints them with the period before and the change, the tabs'
// tables, and the rows behind each figure, whose total row is the figure.

import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, generatePortfolio } from '@credenza/core';
import { readPortfolio, readRows } from '../src/investigation/portfolio';
import {
  asOfText,
  bandTable,
  cdrRowsTable,
  defaultRows,
  figureTiles,
  gridTable,
  monthRowsTable,
  monthText,
  moneyChange,
  pdRowsTable,
  pointsChange,
  rateRows,
  trendTable,
} from '../src/frontend/portfolio-text';
import type { PortfolioView } from '../src/shared/portfolio';
import { fakePortfolioDb } from './support/fake-portfolio-db';

type Ready = Extract<PortfolioView, { state: 'READY' }>;
const db = fakePortfolioDb(DEFAULT_CONFIG, [...generatePortfolio(DEFAULT_CONFIG)]);
const view = (await readPortfolio(db.runner)) as Ready;

describe("the Portfolio overview's words", () => {
  it('dates the overview by the book, never the clock', () => {
    expect(asOfText('202510')).toBe('As of Oct 31, 2025');
    expect(asOfText('202402')).toBe('As of Feb 29, 2024');
    expect(monthText('202509')).toBe('Sep 2025');
  });

  it('shows the five figures as npm run summary prints them, each with the period before and the change', () => {
    const tiles = figureTiles(view);
    expect(tiles.map((t) => [t.label, t.value, t.before, t.change])).toEqual([
      ['Principal outstanding', '1,040,953,344', 'Sep 2025: 1,041,531,117', 'Down 577,773'],
      ['NPL ratio', '7.90%', 'Sep 2025: 7.72%', 'Up 0.18 points'],
      ['30+ days past due', '11.41%', 'Sep 2025: 11.42%', 'Down 0.01 points'],
      ['Observed PD12', '7.04%', 'From Sep 2024: 7.03%', 'Up 0.01 points'],
      ['2024 CDR at 12 months', '7.88%', '2023: 6.21%', 'Up 1.67 points'],
    ]);
    // Each basis is in its tooltip, in words, with the window it counts.
    expect(tiles.find((t) => t.key === 'pd12')!.hint).toContain('performing at the start of Oct 2024');
    expect(tiles.find((t) => t.key === 'cdr')!.hint).toContain('counting only loans observed that long');
    for (const t of tiles) expect(t.hint).not.toMatch(/\b(caus|because)/i);
  });

  it('words a change from the figures as shown', () => {
    expect(pointsChange(0.07904, 0.07896)).toBe('No change');
    expect(pointsChange(0.0801, 0.0701)).toBe('Up 1.00 point');
    expect(moneyChange(10.4, 10.2)).toBe('No change');
    expect(moneyChange(5, 10)).toBe('Down 5');
  });

  it('fills the trend, the bands and the grid from the same figures', () => {
    expect(rateRows(view.months).slice(-2)).toEqual([
      { month: 'Oct 2025', rate: 11.41, series: '30+ days past due' },
      { month: 'Oct 2025', rate: 7.9, series: 'NPL ratio' },
    ]);
    expect(defaultRows(view.months).at(-1)).toEqual({ month: 'Oct 2025', defaults: 232 });
    expect(trendTable(view.months)[0]).toEqual({ period: '202510', month: 'Oct 2025', principal: '1,040,953,344', dpd30: '11.41%', npl: '7.90%', defaults: '232', ead: '9,935,106' });
    const bands = bandTable(view.exposureByBand, view.months.at(-1)!);
    expect(bands.map((b) => `${b.band} ${b.principal} ${b.share} ${b.dpd30}`)).toEqual([
      'Band A 142,614,812 13.7% 3.04%',
      'Band B 248,863,985 23.9% 4.69%',
      'Band C 317,099,881 30.5% 13.91%',
      'Band D 212,489,890 20.4% 15.11%',
      'Band E 119,884,776 11.5% 22.13%',
      'All bands 1,040,953,344 100.0% 11.41%',
    ]);
    const grid = gridTable(view.grid!);
    expect(grid.bands).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(grid.rows.map((r) => r.label)).toEqual(['Personal loan', 'Salary loan', 'SME loan', 'Buy now, pay later']);
    expect(grid.rows[0]!.cells[2]).toMatchObject({ band: 'C', text: '10.33%' });
    expect(grid.rows[0]!.cells[2]!.hint).toMatch(/^254 of 2,503 loans defaulted; [\d,]+ of [\d,]+ by original principal\.$/);
  });

  it("opens each figure's rows with a total row that is the figure", async () => {
    const month = await readRows(db.runner, { kind: 'month', period: '202510' });
    if (month.state !== 'READY' || month.kind !== 'month') throw new Error('Expected the month');
    const principal = monthRowsTable('principal', month.period, month.rows, null, month.total);
    expect(principal.title).toBe('Principal outstanding, Oct 2025');
    expect(principal.rows).toHaveLength(15);
    expect(principal.total[2]).toBe('1,040,953,344');
    expect(monthRowsTable('npl', month.period, month.rows, null, month.total).sum).toMatch(/^[\d,]+ non-performing of 1,040,953,344 outstanding = 7\.90%$/);
    expect(monthRowsTable('dpd30', month.period, month.rows, null, month.total).sum).toMatch(/ = 11\.41%$/);

    const band = await readRows(db.runner, { kind: 'month', period: '202510', riskBand: 'C' });
    if (band.state !== 'READY' || band.kind !== 'month') throw new Error('Expected the band');
    const c = monthRowsTable('band', band.period, band.rows, band.riskBand, band.total);
    expect([c.title, c.total[2]]).toEqual(['Band C, Oct 2025', '317,099,881']);

    const pd = pdRowsTable(view.pd12!);
    expect([pd.title, pd.total[3], pd.sum]).toEqual(['Observed PD12 from Oct 2024 to Oct 2025', '7.04%', '1,725 of 24,520 loans = 7.04%']);

    const year = cdrRowsTable('2024 CDR at 12 months', 12, view.latestCdr!.quarters, view.latestCdr!);
    expect(year.rows.map((r) => r[0])).toEqual(['2024Q1', '2024Q2', '2024Q3', '2024Q4']);
    expect(year.total.at(-1)).toBe('7.88%');

    const cell = await readRows(db.runner, { kind: 'cell', group: '2024', product: 'PERSONAL', riskBand: 'C' });
    if (cell.state !== 'READY' || cell.kind !== 'cell') throw new Error('Expected the cell');
    const t = cdrRowsTable('Personal loan, Band C, 2024 at 12 months', 12, cell.rows, cell.total);
    expect([t.total[1], t.total[3], t.total.at(-1)]).toEqual(['2,503', '254', '10.33%']);
  });
});
