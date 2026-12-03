/**
 * The portfolio overview's figures (docs/build-plan.md, Phase 7, task 8), in the shapes the page and the
 * agent read. Two sources give the same shapes: the generated book, here (`overviewFromBook`, which
 * `npm run summary` prints), and the stored tables (`src/sql/portfolio.ts`). The tests hold one to the
 * other. Pure: no clock, no database.
 */
import { cdrAt, type CdrPoint } from '../metrics/cdr';
import { observedPd12, type PdCell } from '../metrics/pd';
import { recoveryRate } from '../metrics/portfolio';
import { addMonths } from '../period';
import { cohortsFor } from '../sql/queries';
import {
  portfolioMonths,
  portfolioSegmentMonths,
  RECOVERY_WINDOW_MONTHS,
  type PortfolioMonth,
  type PortfolioSegmentDimension,
  type PortfolioSegmentMonth,
} from '../sql/rows';
import type { LoanOrigination, LoanPerformanceMonth, LoanSummary, Period } from '../types';

/** The whole book in one reporting month, summed over cohorts. */
export interface MonthTotals {
  period: Period;
  loansOutstanding: number;
  outstandingPrincipal: number;
  /** Principal 30 or more days past due, or defaulted, still on the book. */
  dpd30PlusPrincipal: number;
  /** Principal 90 or more days past due, or defaulted, still on the book. */
  nonPerformingPrincipal: number;
  newDefaults: number;
  newDefaultEad: number;
  recovered: number;
  /** `nonPerformingPrincipal / outstandingPrincipal`, 0 when nothing is outstanding. */
  nplRatio: number;
  /** `dpd30PlusPrincipal / outstandingPrincipal`, 0 when nothing is outstanding. */
  dpd30PlusRate: number;
}

const ratio = (part: number, whole: number): number => (whole === 0 ? 0 : part / whole);

/** Adds the two rates to a month's sums. */
export function withRates(m: Omit<MonthTotals, 'nplRatio' | 'dpd30PlusRate'>): MonthTotals {
  return { ...m, nplRatio: ratio(m.nonPerformingPrincipal, m.outstandingPrincipal), dpd30PlusRate: ratio(m.dpd30PlusPrincipal, m.outstandingPrincipal) };
}

/** Every month's totals over all cohorts, oldest first, from `portfolioMonths`. */
export function monthTotals(months: readonly PortfolioMonth[]): MonthTotals[] {
  const byPeriod = new Map<Period, Omit<MonthTotals, 'nplRatio' | 'dpd30PlusRate'>>();
  for (const m of months) {
    let t = byPeriod.get(m.period);
    if (!t) {
      t = { period: m.period, loansOutstanding: 0, outstandingPrincipal: 0, dpd30PlusPrincipal: 0, nonPerformingPrincipal: 0, newDefaults: 0, newDefaultEad: 0, recovered: 0 };
      byPeriod.set(m.period, t);
    }
    t.loansOutstanding += m.loansOutstanding;
    t.outstandingPrincipal += m.outstandingPrincipal;
    t.dpd30PlusPrincipal += m.dpd30Principal + m.dpd60Principal + m.nonPerformingPrincipal;
    t.nonPerformingPrincipal += m.nonPerformingPrincipal;
    t.newDefaults += m.newDefaults;
    t.newDefaultEad += m.newDefaultEad;
    t.recovered += m.recovered;
  }
  return [...byPeriod.values()].sort((a, b) => (a.period < b.period ? -1 : 1)).map(withRates);
}

/** One segment's figures in one month, summed over cohorts. */
export interface SegmentFigures {
  segment: string;
  loansOutstanding: number;
  outstandingPrincipal: number;
  dpd30PlusPrincipal: number;
  nonPerformingPrincipal: number;
  newDefaults: number;
  newDefaultEad: number;
  /** The segment's share of the month's principal outstanding. */
  share: number;
  nplRatio: number;
  dpd30PlusRate: number;
}

/** Adds the share and the rates to each segment's sums; segments in name order. */
export function withShares(sums: readonly Omit<SegmentFigures, 'share' | 'nplRatio' | 'dpd30PlusRate'>[]): SegmentFigures[] {
  const total = sums.reduce((n, s) => n + s.outstandingPrincipal, 0);
  return [...sums]
    .sort((a, b) => (a.segment < b.segment ? -1 : a.segment > b.segment ? 1 : 0))
    .map((s) => ({ ...s, share: ratio(s.outstandingPrincipal, total), nplRatio: ratio(s.nonPerformingPrincipal, s.outstandingPrincipal), dpd30PlusRate: ratio(s.dpd30PlusPrincipal, s.outstandingPrincipal) }));
}

/** One month's figures by segment of one dimension, from `portfolioSegmentMonths`. */
export function segmentFigures(months: readonly PortfolioSegmentMonth[], dimension: PortfolioSegmentDimension, period: Period): SegmentFigures[] {
  const bySegment = new Map<string, Omit<SegmentFigures, 'share' | 'nplRatio' | 'dpd30PlusRate'>>();
  for (const m of months) {
    if (m.dimension !== dimension || m.period !== period) continue;
    let s = bySegment.get(m.segment);
    if (!s) {
      s = { segment: m.segment, loansOutstanding: 0, outstandingPrincipal: 0, dpd30PlusPrincipal: 0, nonPerformingPrincipal: 0, newDefaults: 0, newDefaultEad: 0 };
      bySegment.set(m.segment, s);
    }
    s.loansOutstanding += m.loansOutstanding;
    s.outstandingPrincipal += m.outstandingPrincipal;
    s.dpd30PlusPrincipal += m.dpd30PlusPrincipal;
    s.nonPerformingPrincipal += m.nonPerformingPrincipal;
    s.newDefaults += m.newDefaults;
    s.newDefaultEad += m.newDefaultEad;
  }
  return withShares([...bySegment.values()]);
}

/** The 12-month recovery rate over every default whose window is complete. */
export interface RecoveryFigures {
  defaults: number;
  ead: number;
  recovered: number;
  recoveryRate: number;
}

/** Observed PD12 from the start of `at`: defaults in the 12 months after it, by risk band and in all. */
export interface Pd12Figures {
  at: Period;
  /** The last month of the window, `at` plus 12. */
  end: Period;
  byBand: Record<string, PdCell>;
  all: PdCell;
}

/** The month observed PD12 starts from: the latest with 12 months observed after it. */
export const pd12Start = (asOf: Period): Period => addMonths(asOf, -12);

/** Adds the whole book's cell to the cells by band. */
export function withAll(at: Period, byBand: Record<string, PdCell>): Pd12Figures {
  const performing = Object.values(byBand).reduce((n, c) => n + c.performing, 0);
  const defaults = Object.values(byBand).reduce((n, c) => n + c.defaults, 0);
  return { at, end: addMonths(at, 12), byBand, all: { performing, defaults, pd: ratio(defaults, performing) } };
}

/** CDR at `monthsOnBook` for one product and risk band, over a group of cohorts. */
export interface CdrGridCell extends Omit<CdrPoint, 'monthsOnBook'> {
  product: string;
  riskBand: string;
}

/** CDR at months on book by product and risk band, for a year or quarter of cohorts. */
export interface CdrGrid {
  group: string;
  monthsOnBook: number;
  cells: CdrGridCell[];
}

/** Product, then risk band, in name order. */
export const byProductAndBand = (a: CdrGridCell, b: CdrGridCell): number =>
  a.product < b.product ? -1 : a.product > b.product ? 1 : a.riskBand < b.riskBand ? -1 : a.riskBand > b.riskBand ? 1 : 0;

/** The grid from the generated book: `cdrAt` for each product and band with loans observed that long. */
export function cdrGrid(loans: readonly LoanSummary[], group: string, monthsOnBook: number, asOf: Period): CdrGrid {
  const cohorts = new Set(cohortsFor(group));
  const cells = new Map<string, LoanSummary[]>();
  for (const loan of loans) {
    if (!cohorts.has(loan.origination.cohort)) continue;
    const key = `${loan.origination.product}|${loan.origination.riskBand}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(loan);
  }
  const out: CdrGridCell[] = [];
  for (const [key, members] of cells) {
    const point = cdrAt(members, monthsOnBook, asOf);
    if (!point) continue;
    const [product, riskBand] = key.split('|') as [string, string];
    out.push({ product, riskBand, cdr: point.cdr, loans: point.loans, exposure: point.exposure, defaults: point.defaults, defaultedExposure: point.defaultedExposure });
  }
  return { group, monthsOnBook, cells: out.sort(byProductAndBand) };
}

/** Everything the overview reads, as of the book's last month. */
export interface PortfolioOverview {
  asOf: Period;
  /** Every month's totals, oldest first: the as-of month, the month before and the trend. */
  months: MonthTotals[];
  exposureByBand: SegmentFigures[];
  recovery: RecoveryFigures;
  pd12: Pd12Figures;
  cdrGrid: CdrGrid;
}

type BookLoan = { origination: LoanOrigination; months: readonly LoanPerformanceMonth[]; summary: LoanSummary };

/** The overview from the generated book, by the engine's own functions. */
export function overviewFromBook(book: readonly BookLoan[], asOf: Period, gridGroup: string, gridMonthsOnBook = 12): PortfolioOverview {
  const summaries = book.map((l) => l.summary);
  const recovery = recoveryRate(summaries, RECOVERY_WINDOW_MONTHS, asOf);
  const at = pd12Start(asOf);
  return {
    asOf,
    months: monthTotals(portfolioMonths(book)),
    exposureByBand: segmentFigures(portfolioSegmentMonths(book), 'riskBand', asOf),
    recovery: { defaults: recovery.defaults, ead: recovery.ead, recovered: recovery.recovered, recoveryRate: recovery.recoveryRate },
    pd12: withAll(at, observedPd12(summaries, at, asOf)),
    cdrGrid: cdrGrid(summaries, gridGroup, gridMonthsOnBook, asOf),
  };
}
