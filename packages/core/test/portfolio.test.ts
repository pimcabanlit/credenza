// The portfolio overview's reads (Phase 7, task 8): the new table's rows, the 30+ DPD rate, the overview from
// the generated book, and each read's statement and parser. The reads' SQL is run on TiDB in
// test/integration/reads.test.ts; here the stored rows are summed the way each query sums them, so the parsers
// are held to the engine too.

import { describe, expect, it } from 'vitest';
import { cdrByCohort, monthByCohort, overviewFromBook, pd12Start, segmentFigures, segmentMonthByCohort, totalOfCdr, totalOfCohorts, yearsObserved } from '../src/analysis/overview';
import { cohortCurveQuery, curveFor, parseCurveRows, pointAt } from '../src/sql/curves';
import { aggregateRow } from '../src/sql/rows';
import { buildCohortAggregates } from '../src/analysis/aggregates';
import { DEFAULT_CONFIG } from '../src/generator/config';
import { generatePortfolio } from '../src/generator/generator';
import { cdrAt } from '../src/metrics/cdr';
import { observedPd12 } from '../src/metrics/pd';
import { delinquencyRate, nplRatio } from '../src/metrics/portfolio';
import { addMonths } from '../src/period';
import {
  asOfOf,
  cdrCellQuery,
  cdrGridQuery,
  MAX_COHORT_ROWS,
  monthByCohortQuery,
  parseCohortCdrRows,
  parseCohortMonthRows,
  MAX_GRID_CELLS,
  MAX_TREND_MONTHS,
  observedPd12Query,
  parseGridRows,
  parsePdRows,
  parseRecoveryRows,
  parseSegmentRows,
  parseTrendRows,
  portfolioTrendQuery,
  recoveryQuery,
  segmentFiguresQuery,
  type GridRow,
  type PdRow,
  type SegmentRow,
  type TrendRow,
} from '../src/sql/portfolio';
import {
  originationRow,
  outcomeRow,
  PORTFOLIO_SEGMENT_COLUMNS,
  PORTFOLIO_SEGMENT_DIMENSIONS,
  portfolioMonths,
  portfolioRow,
  portfolioSegmentMonths,
  portfolioSegmentRow,
} from '../src/sql/rows';
import type { LoanPerformanceMonth } from '../src/types';

const config = { ...DEFAULT_CONFIG, loansPerMonth: 40 };
const asOf = config.asOfPeriod;
const book = [...generatePortfolio(config)];
const summaries = book.map((l) => l.summary);
const overview = overviewFromBook(book, asOf, '2024');
const segmentMonths = portfolioSegmentMonths(book);
const cohortMonths = portfolioMonths(book);

const n = (x: unknown) => Number(x);
const close = (a: number, b: number, within = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(within);

describe('portfolio_segment_month_agg', () => {
  it('writes its columns in order, and each dimension adds up to the cohort month it splits', () => {
    expect(Object.keys(portfolioSegmentRow(segmentMonths[0]!))).toEqual([...PORTFOLIO_SEGMENT_COLUMNS]);
    for (const m of cohortMonths) {
      for (const dimension of PORTFOLIO_SEGMENT_DIMENSIONS) {
        const parts = segmentMonths.filter((s) => s.cohort === m.cohort && s.period === m.period && s.dimension === dimension);
        expect(parts.length, `${m.cohort} ${m.period} ${dimension}`).toBeGreaterThan(0);
        const sum = (k: 'loansOutstanding' | 'outstandingPrincipal' | 'nonPerformingPrincipal' | 'newDefaults' | 'newDefaultEad' | 'dpd30PlusPrincipal') => parts.reduce((t, p) => t + p[k], 0);
        expect(sum('loansOutstanding')).toBe(m.loansOutstanding);
        expect(sum('newDefaults')).toBe(m.newDefaults);
        close(sum('outstandingPrincipal'), m.outstandingPrincipal, 1e-3);
        close(sum('nonPerformingPrincipal'), m.nonPerformingPrincipal, 1e-3);
        close(sum('newDefaultEad'), m.newDefaultEad, 1e-3);
        close(sum('dpd30PlusPrincipal'), m.dpd30Principal + m.dpd60Principal + m.nonPerformingPrincipal, 1e-3);
      }
    }
  });

  it('names the segments as the origination record does', () => {
    const bands = new Set(segmentMonths.filter((s) => s.dimension === 'riskBand').map((s) => s.segment));
    expect([...bands].sort()).toEqual(['A', 'B', 'C', 'D', 'E']);
    const products = new Set(book.map((l) => l.origination.product));
    expect(new Set(segmentMonths.filter((s) => s.dimension === 'product').map((s) => s.segment))).toEqual(products);
  });
});

describe('the 30+ DPD rate', () => {
  const row = (loanId: string, dpdBucket: number, currentPrincipal: number, accountStatus = 'PERF'): LoanPerformanceMonth =>
    ({ loanId, period: '202510', dpdBucket, currentPrincipal, accountStatus }) as unknown as LoanPerformanceMonth;

  it('counts 30 or more days past due and defaults, over principal still on the book', () => {
    const rows = [row('a', 0, 600), row('b', 1, 200), row('c', 3, 100), row('d', 0, 100, 'DFLT'), row('e', 2, 0), { ...row('f', 1, 50), period: '202509' }];
    expect(delinquencyRate(rows, '202510')).toEqual({ period: '202510', rate: 0.4, delinquentPrincipal: 400, outstandingPrincipal: 1000 });
    expect(delinquencyRate([], '202510').rate).toBe(0);
  });

  it("is the overview's rate for the book's last month, and the NPL ratio is the engine's", () => {
    const last = book.flatMap((l) => l.months.filter((m) => m.period === asOf));
    const month = overview.months.at(-1)!;
    expect(month.period).toBe(asOf);
    close(month.dpd30PlusRate, delinquencyRate(last, asOf).rate);
    close(month.nplRatio, nplRatio(last, asOf).nplRatio);
    expect(month.dpd30PlusRate).toBeGreaterThan(month.nplRatio);
  });
});

describe('the overview from the book', () => {
  it('starts observed PD12 12 months before the cut-off, and is the engine\'s by band and in all', () => {
    expect(pd12Start('202510')).toBe('202410');
    expect(overview.pd12.at).toBe(addMonths(asOf, -12));
    expect(overview.pd12.end).toBe(asOf);
    const engine = observedPd12(summaries, overview.pd12.at, asOf);
    expect(overview.pd12.byBand).toEqual(engine);
    expect(overview.pd12.all.performing).toBe(Object.values(engine).reduce((t, c) => t + c.performing, 0));
  });

  it("gives each product and band cdrAt's figure for the group's loans", () => {
    expect(overview.cdrGrid.cells.length).toBeGreaterThan(4);
    for (const c of overview.cdrGrid.cells) {
      const members = summaries.filter((s) => s.origination.cohort.startsWith('2024') && s.origination.product === c.product && s.origination.riskBand === c.riskBand);
      expect(c.cdr).toBe(cdrAt(members, 12, asOf)!.cdr);
    }
  });

  it('splits the last month by risk band, the shares adding to one', () => {
    close(overview.exposureByBand.reduce((t, s) => t + s.share, 0), 1);
    close(overview.exposureByBand.reduce((t, s) => t + s.outstandingPrincipal, 0), overview.months.at(-1)!.outstandingPrincipal, 1e-3);
  });
});

describe("the overview's reads", () => {
  it('bind every value and refuse what is not a period, a dimension, a group or a month on book', () => {
    for (const s of [portfolioTrendQuery(), recoveryQuery(), segmentFiguresQuery('riskBand', '202510'), observedPd12Query('202410'), cdrGridQuery('2024', 12)]) {
      expect(s.query).not.toMatch(/'|202510|202410|2024Q/);
    }
    expect(segmentFiguresQuery('product', '202510').params).toEqual(['202510', 'product']);
    expect(observedPd12Query('202410').params).toEqual(['202410', '202510', '202410', '202410', '202410']);
    expect(cdrGridQuery('2024', 12).params).toEqual([12, 12, '2024Q1', '2024Q2', '2024Q3', '2024Q4', 12]);
    expect(portfolioTrendQuery().query).toMatch(new RegExp(`LIMIT ${MAX_TREND_MONTHS + 1}$`));
    expect(cdrGridQuery('2024Q3', 6).query).toMatch(new RegExp(`IN \\(\\?\\) AND u.observed_months >= \\?[\\s\\S]*LIMIT ${MAX_GRID_CELLS + 1}$`));
    expect(() => segmentFiguresQuery('region' as never, '202510')).toThrow('Not a portfolio dimension');
    expect(() => segmentFiguresQuery('riskBand', '2025-10')).toThrow('Invalid period');
    expect(() => observedPd12Query("202410' OR 1=1")).toThrow('Invalid period');
    expect(() => cdrGridQuery('2024; DROP', 12)).toThrow('Invalid cohort');
    expect(() => cdrGridQuery('2024', 0)).toThrow('monthsOnBook');
    expect(() => cdrGridQuery('2024', 1.5)).toThrow('monthsOnBook');
  });

  it("parse what the stored rows sum to into the engine's figures", () => {
    // portfolio_month_agg's rows, summed by month as portfolioTrendQuery sums them.
    const stored = cohortMonths.map(portfolioRow);
    const periods = [...new Set(stored.map((r) => String(r.period)))].sort();
    const trendRows: TrendRow[] = periods.map((period) => {
      const rows = stored.filter((r) => r.period === period);
      const sum = (k: string) => rows.reduce((t, r) => t + n(r[k as keyof typeof r]), 0).toFixed(2);
      return {
        period,
        loans_outstanding: rows.reduce((t, r) => t + n(r.loans_outstanding), 0),
        outstanding_principal: sum('outstanding_principal'),
        dpd30_plus_principal: rows.reduce((t, r) => t + n(r.dpd30_principal) + n(r.dpd60_principal) + n(r.non_performing_principal), 0).toFixed(2),
        non_performing_principal: sum('non_performing_principal'),
        new_defaults: String(rows.reduce((t, r) => t + n(r.new_defaults), 0)),
        new_default_ead: sum('new_default_ead'),
        recovered: sum('recovered'),
      };
    });
    const months = parseTrendRows(trendRows);
    expect(asOfOf(months)).toBe(asOf);
    expect(asOfOf([])).toBeNull();
    for (const [i, m] of months.entries()) {
      const e = overview.months[i]!;
      expect(m.newDefaults).toBe(e.newDefaults);
      close(m.outstandingPrincipal, e.outstandingPrincipal, 1);
      close(m.nplRatio, e.nplRatio);
      close(m.dpd30PlusRate, e.dpd30PlusRate);
    }

    // portfolio_segment_month_agg's rows for the last month, by band.
    const segRows = segmentMonths.filter((s) => s.period === asOf && s.dimension === 'riskBand').map(portfolioSegmentRow);
    const bands = [...new Set(segRows.map((r) => String(r.segment)))].sort();
    const parsed = parseSegmentRows(
      bands.map((segment): SegmentRow => {
        const rows = segRows.filter((r) => r.segment === segment);
        const sum = (k: keyof (typeof rows)[number]) => rows.reduce((t, r) => t + n(r[k]), 0);
        return { segment, loans_outstanding: sum('loans_outstanding'), outstanding_principal: sum('outstanding_principal'), dpd30_plus_principal: sum('dpd30_plus_principal'), non_performing_principal: sum('non_performing_principal'), new_defaults: sum('new_defaults'), new_default_ead: sum('new_default_ead') };
      }),
    );
    expect(parsed.map((p) => p.segment)).toEqual(overview.exposureByBand.map((s) => s.segment));
    for (const [i, p] of parsed.entries()) close(p.share, overview.exposureByBand[i]!.share);
    expect(segmentFigures(segmentMonths, 'riskBand', asOf)).toEqual(overview.exposureByBand);

    // loan_outcome's complete windows, as recoveryQuery sums them.
    const outcomes = summaries.map((s) => outcomeRow(s, asOf));
    const complete = outcomes.filter((o) => o.recovery_window_complete === 1);
    const recovery = parseRecoveryRows([{ defaults: complete.length, ead: complete.reduce((t, o) => t + n(o.ead), 0).toFixed(2), recovered: complete.reduce((t, o) => t + n(o.recovered_12m), 0).toFixed(2) }]);
    expect(recovery.defaults).toBe(overview.recovery.defaults);
    close(recovery.recoveryRate, overview.recovery.recoveryRate, 1e-4);
    expect(() => parseRecoveryRows([])).toThrow('not 1');

    // The PD12 query's rules on the stored columns, as SQL compares YYYYMM text.
    const at = overview.pd12.at;
    const end = overview.pd12.end;
    const joined = book.map((l) => ({ o: originationRow(l.origination), u: outcomeRow(l.summary, asOf) }));
    const performing = joined.filter(({ o, u }) => String(o.first_payment_period) <= at && (u.default_period === null || String(u.default_period) > at) && (u.terminal_period === null || String(u.terminal_period) >= at));
    const pdRows: PdRow[] = [...new Set(performing.map(({ o }) => String(o.risk_band)))].sort().map((band) => {
      const rows = performing.filter(({ o }) => o.risk_band === band);
      return { risk_band: band, performing: rows.length, defaults: String(rows.filter(({ u }) => u.default_period !== null && String(u.default_period) > at && String(u.default_period) <= end).length) };
    });
    expect(parsePdRows(at, pdRows)).toEqual(overview.pd12);

    // The grid query's rules on the stored columns.
    const cohorts = new Set(['2024Q1', '2024Q2', '2024Q3', '2024Q4']);
    const observed = joined.filter(({ o, u }) => cohorts.has(String(o.cohort)) && n(u.observed_months) >= 12);
    const keys = [...new Set(observed.map(({ o }) => `${o.product}|${o.risk_band}`))].sort();
    const gridRows: GridRow[] = keys.map((key) => {
      const [product, band] = key.split('|');
      const rows = observed.filter(({ o }) => o.product === product && o.risk_band === band);
      const hit = rows.filter(({ u }) => u.default_loan_age !== null && n(u.default_loan_age) <= 12);
      return { product: product!, risk_band: band!, loans: rows.length, exposure: rows.reduce((t, { o }) => t + n(o.original_principal), 0).toFixed(2), defaults: hit.length, defaulted_exposure: hit.reduce((t, { o }) => t + n(o.original_principal), 0).toFixed(2) };
    });
    const grid = parseGridRows('2024', 12, gridRows);
    expect(grid.cells.map((c) => [c.product, c.riskBand, c.loans, c.defaults])).toEqual(overview.cdrGrid.cells.map((c) => [c.product, c.riskBand, c.loans, c.defaults]));
    for (const [i, c] of grid.cells.entries()) close(c.cdr, overview.cdrGrid.cells[i]!.cdr);
  });

  it('refuse more rows than their cap, and a value that is not a number', () => {
    const trend = Array.from({ length: MAX_TREND_MONTHS + 1 }, (): TrendRow => ({ period: '202510', loans_outstanding: 1, outstanding_principal: 1, dpd30_plus_principal: 0, non_performing_principal: 0, new_defaults: 0, new_default_ead: 0, recovered: 0 }));
    expect(() => parseTrendRows(trend)).toThrow('More than 600 months');
    expect(() => parseTrendRows([{ ...trend[0]!, outstanding_principal: '' }])).toThrow('not a number');
    expect(() => parseTrendRows([{ ...trend[0]!, period: '2025-10' }])).toThrow('Invalid period');
    expect(() => parseGridRows('2024', 12, Array.from({ length: MAX_GRID_CELLS + 1 }, () => ({ product: 'P', risk_band: 'A', loans: 1, exposure: 1, defaults: 0, defaulted_exposure: 0 })))).toThrow('More than 200 grid cells');
  });
});

describe('the rows behind each figure (Phase 7, task 9)', () => {
  const before = addMonths(asOf, -1);

  it("add up to the month's figures, for the whole book and for each risk band", () => {
    for (const period of [asOf, before]) {
      const total = totalOfCohorts(monthByCohort(cohortMonths, period));
      const month = overview.months.find((m) => m.period === period)!;
      close(total.outstandingPrincipal, month.outstandingPrincipal, 1e-3);
      expect(total.loansOutstanding).toBe(month.loansOutstanding);
      expect(total.newDefaults).toBe(month.newDefaults);
      close(total.nplRatio, month.nplRatio);
      close(total.dpd30PlusRate, month.dpd30PlusRate);
    }
    for (const band of overview.exposureByBand) {
      const rows = segmentMonthByCohort(segmentMonths, 'riskBand', band.segment, asOf);
      const total = totalOfCohorts(rows);
      close(total.outstandingPrincipal, band.outstandingPrincipal, 1e-3);
      expect(total.loansOutstanding).toBe(band.loansOutstanding);
      close(total.dpd30PlusRate, band.dpd30PlusRate);
      close(total.nplRatio, band.nplRatio);
      expect(rows.map((r) => r.cohort)).toEqual([...rows.map((r) => r.cohort)].sort());
    }
  });

  it("add up to a year's CDR, which is the curves' figure, and to each cell of the grid", () => {
    const years = yearsObserved(summaries, 12, asOf);
    expect(years.map((y) => y.group)).toEqual(['2024', '2023', '2022']);
    const curveRows = parseCurveRows(buildCohortAggregates(summaries, asOf).map(aggregateRow).filter((r) => r.dimension === 'all').map((r) => ({ cohort: String(r.cohort), months_on_book: n(r.months_on_book), loans: n(r.loans), exposure: String(r.exposure), defaults: n(r.defaults), defaulted_exposure: String(r.defaulted_exposure) })));
    for (const y of years) {
      const rows = cdrByCohort(summaries, y.group, 12, asOf);
      const point = pointAt(curveFor(curveRows, y.group), 12)!;
      close(totalOfCdr(rows).cdr, point.cdr, 1e-6);
      close(y.cdr, point.cdr, 1e-6);
      expect(totalOfCdr(rows).loans).toBe(point.loans);
    }
    expect(cohortCurveQuery().query).toContain('FROM cohort_default_agg');
    for (const cell of overview.cdrGrid.cells) {
      const total = totalOfCdr(cdrByCohort(summaries, '2024', 12, asOf, cell));
      expect([total.loans, total.defaults]).toEqual([cell.loans, cell.defaults]);
      close(total.cdr, cell.cdr);
    }
    // The cells add up to the year: every loan observed 12 months is in exactly one product and band.
    const all = overview.cdrGrid.cells.reduce((t, c) => ({ e: t.e + c.exposure, d: t.d + c.defaultedExposure }), { e: 0, d: 0 });
    close(all.d / all.e, cdrAt(summaries.filter((s) => s.origination.cohort.startsWith('2024')), 12, asOf)!.cdr);
  });

  it('bind every value and refuse what is not a period, a risk band, a product, a group or a month on book', () => {
    const whole = monthByCohortQuery(asOf);
    expect(whole.params).toEqual([asOf]);
    expect(whole.query).toContain('FROM portfolio_month_agg');
    expect(whole.query).toContain(`LIMIT ${MAX_COHORT_ROWS + 1}`);
    const band = monthByCohortQuery(asOf, 'C');
    expect(band.params).toEqual([asOf, 'riskBand', 'C']);
    expect(band.query).toContain('FROM portfolio_segment_month_agg');
    expect(() => monthByCohortQuery('2025-10')).toThrow('Invalid period');
    expect(() => monthByCohortQuery(asOf, "C' OR 1=1")).toThrow('Not a risk band');
    const cell = cdrCellQuery('2024', 12, 'PERSONAL', 'C');
    expect(cell.params).toEqual([12, 12, '2024Q1', '2024Q2', '2024Q3', '2024Q4', 'PERSONAL', 'C', 12]);
    for (const q of [whole, band, cell]) expect(q.query).not.toMatch(/'(PERSONAL|C|2024Q1|202510)'/);
    expect(() => cdrCellQuery('2024', 12, 'CAR', 'C')).toThrow('Not a product');
    expect(() => cdrCellQuery('2024', 12, 'PERSONAL', 'Z')).toThrow('Not a risk band');
    expect(() => cdrCellQuery('20x4', 12, 'PERSONAL', 'C')).toThrow();
    expect(() => cdrCellQuery('2024', 0, 'PERSONAL', 'C')).toThrow('monthsOnBook');
  });

  it("parse the stored rows into the engine's, and refuse past the cap", () => {
    const stored = cohortMonths.filter((m) => m.period === asOf).map(portfolioRow);
    const parsed = parseCohortMonthRows(
      [...stored].reverse().map((r) => ({
        cohort: String(r.cohort),
        loans_outstanding: n(r.loans_outstanding),
        outstanding_principal: String(r.outstanding_principal),
        dpd30_plus_principal: (n(r.dpd30_principal) + n(r.dpd60_principal) + n(r.non_performing_principal)).toFixed(2),
        non_performing_principal: String(r.non_performing_principal),
        new_defaults: String(r.new_defaults),
        new_default_ead: String(r.new_default_ead),
      })),
    );
    const engine = monthByCohort(cohortMonths, asOf);
    expect(parsed.map((r) => [r.cohort, r.loansOutstanding, r.newDefaults])).toEqual(engine.map((r) => [r.cohort, r.loansOutstanding, r.newDefaults]));
    for (const [i, r] of parsed.entries()) close(r.dpd30PlusPrincipal, engine[i]!.dpd30PlusPrincipal, 0.01);

    const joined = book.map((l) => ({ o: originationRow(l.origination), u: outcomeRow(l.summary, asOf) }));
    const rows = joined.filter(({ o, u }) => String(o.cohort).startsWith('2024') && o.product === 'PERSONAL' && o.risk_band === 'C' && n(u.observed_months) >= 12);
    const cohorts = [...new Set(rows.map(({ o }) => String(o.cohort)))].sort();
    const cdrRows = parseCohortCdrRows(
      cohorts.map((cohort) => {
        const mine = rows.filter(({ o }) => o.cohort === cohort);
        const hit = mine.filter(({ u }) => u.default_loan_age !== null && n(u.default_loan_age) <= 12);
        return { cohort, loans: mine.length, exposure: mine.reduce((t, { o }) => t + n(o.original_principal), 0).toFixed(2), defaults: String(hit.length), defaulted_exposure: hit.reduce((t, { o }) => t + n(o.original_principal), 0).toFixed(2) };
      }),
    );
    const expected = cdrByCohort(summaries, '2024', 12, asOf, { product: 'PERSONAL', riskBand: 'C' });
    expect(cdrRows.map((r) => [r.cohort, r.loans, r.defaults])).toEqual(expected.map((r) => [r.cohort, r.loans, r.defaults]));
    for (const [i, r] of cdrRows.entries()) close(r.cdr, expected[i]!.cdr);

    const many = Array.from({ length: MAX_COHORT_ROWS + 1 }, () => ({ cohort: '2024Q1', loans: 1, exposure: 1, defaults: 0, defaulted_exposure: 0 }));
    expect(() => parseCohortCdrRows(many)).toThrow('More than 100 cohorts');
    expect(() => parseCohortMonthRows([{ cohort: '2024Q1', loans_outstanding: 1, outstanding_principal: 'x', dpd30_plus_principal: 0, non_performing_principal: 0, new_defaults: 0, new_default_ead: 0 }])).toThrow('not a number');
  });
});
