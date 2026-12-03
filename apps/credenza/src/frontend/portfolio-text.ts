// The Portfolio overview's words and formats (Phase 7, task 9): the five figures with the period before and the
// change, their bases for the tooltips, the charts' rows, the tables, and the rows behind each figure with the
// sum that makes it. Pure, so it is unit tested (test/portfolio-page.test.ts). Every number is the server's;
// this only formats it.

import type { BandFigures, CdrFigures, CdrGridView, CohortCdrView, CohortMonthTotalView, CohortMonthView, MonthPoint, Pd12View, PortfolioView } from '../shared/portfolio';

type Ready = Extract<PortfolioView, { state: 'READY' }>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `202510` as `Oct 2025`. */
export function monthText(period: string): string {
  const m = Number(period.slice(4, 6));
  return m >= 1 && m <= 12 ? `${MONTHS[m - 1]} ${period.slice(0, 4)}` : period;
}

/** The overview's date: the last day of the book's last month, `As of Oct 31, 2025`. */
export function asOfText(period: string): string {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(4, 6));
  if (!(m >= 1 && m <= 12)) return `As of ${period}`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `As of ${MONTHS[m - 1]} ${last}, ${y}`;
}

/** A rate as a percent with two decimals, as `npm run summary` prints it. */
export const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
/** Money to the whole unit, as `npm run summary` prints it. The book has no currency of its own. */
export const money = (x: number) => Math.round(x).toLocaleString('en-US');
export const count = (x: number) => x.toLocaleString('en-US');
/** A share of the whole, with one decimal. */
export const share = (x: number) => `${(x * 100).toFixed(1)}%`;

/** The change between two rates in percentage points, from the figures as shown, so it never reads "Up 0.00". */
export function pointsChange(now: number, before: number): string {
  const d = Number((now * 100).toFixed(2)) - Number((before * 100).toFixed(2));
  const points = Math.abs(d).toFixed(2);
  if (points === '0.00') return 'No change';
  return `${d > 0 ? 'Up' : 'Down'} ${points} ${points === '1.00' ? 'point' : 'points'}`;
}

/** The change between two amounts, to the whole unit. */
export function moneyChange(now: number, before: number): string {
  const d = Math.round(now) - Math.round(before);
  return d === 0 ? 'No change' : `${d > 0 ? 'Up' : 'Down'} ${money(Math.abs(d))}`;
}

export type FigureKey = 'principal' | 'npl' | 'dpd30' | 'pd12' | 'cdr';

/** One of the five figures at the top. */
export interface FigureTile {
  key: FigureKey;
  label: string;
  value: string;
  /** The period before and its figure, such as `Sep 2025: 7.72%`; null when the book has no period before. */
  before: string | null;
  change: string | null;
  /** What the figure is, for its tooltip. */
  hint: string;
}

/** The five figures, each against the period before. A figure the book can't give yet is left out. */
export function figureTiles(view: Ready): FigureTile[] {
  const now = view.months.at(-1)!;
  const before = view.months.at(-2) ?? null;
  const was = before ? monthText(before.period) : '';
  const tiles: FigureTile[] = [
    {
      key: 'principal',
      label: 'Principal outstanding',
      value: money(now.outstandingPrincipal),
      before: before ? `${was}: ${money(before.outstandingPrincipal)}` : null,
      change: before ? moneyChange(now.outstandingPrincipal, before.outstandingPrincipal) : null,
      hint: `What borrowers still owe on every loan on the book at the end of ${monthText(now.period)}, defaulted loans not yet written off included. ${count(now.loansOutstanding)} loans.`,
    },
    {
      key: 'npl',
      label: 'NPL ratio',
      value: pct(now.nplRatio),
      before: before ? `${was}: ${pct(before.nplRatio)}` : null,
      change: before ? pointsChange(now.nplRatio, before.nplRatio) : null,
      hint: 'Non-performing loans: principal 90 or more days past due, or defaulted and still on the book, over principal outstanding.',
    },
    {
      key: 'dpd30',
      label: '30+ days past due',
      value: pct(now.dpd30PlusRate),
      before: before ? `${was}: ${pct(before.dpd30PlusRate)}` : null,
      change: before ? pointsChange(now.dpd30PlusRate, before.dpd30PlusRate) : null,
      hint: 'Principal 30 or more days past due, defaulted loans included, over principal outstanding.',
    },
  ];
  if (view.pd12) {
    const b = view.pd12Before;
    tiles.push({
      key: 'pd12',
      label: 'Observed PD12',
      value: pct(view.pd12.all.pd),
      before: b ? `From ${monthText(b.at)}: ${pct(b.all.pd)}` : null,
      change: b ? pointsChange(view.pd12.all.pd, b.all.pd) : null,
      hint: `Of the loans performing at the start of ${monthText(view.pd12.at)} (paying, not defaulted, not closed), the share that defaulted by the end of ${monthText(view.pd12.end)}. The period before is the same window a month earlier.`,
    });
  }
  if (view.latestCdr) {
    const y = view.latestCdr;
    const b = view.cdrBefore;
    tiles.push({
      key: 'cdr',
      label: `${y.group} CDR at ${y.monthsOnBook} months`,
      value: pct(y.cdr),
      before: b ? `${b.group}: ${pct(b.cdr)}` : null,
      change: b ? pointsChange(y.cdr, b.cdr) : null,
      hint: `The share of the ${y.group} cohorts' original principal that defaulted within ${y.monthsOnBook} months on book, counting only loans observed that long. ${y.group} is the newest year observed ${y.monthsOnBook} months; the period before is the year before.`,
    });
  }
  return tiles;
}

export const TABS = ['Signals', 'Trend', 'Exposure by risk band', 'CDR by product and risk band'] as const;

export const TREND_HINT = 'Each month, summed over every cohort on the book. The rates are in %.';
export const DPD_SERIES = '30+ days past due';
export const NPL_SERIES = 'NPL ratio';

/** The rates chart's rows: both series by month, oldest first, in % with two decimals. */
export function rateRows(months: readonly MonthPoint[]): { month: string; rate: number; series: string }[] {
  return months.flatMap((m) => [
    { month: monthText(m.period), rate: Number((m.dpd30PlusRate * 100).toFixed(2)), series: DPD_SERIES },
    { month: monthText(m.period), rate: Number((m.nplRatio * 100).toFixed(2)), series: NPL_SERIES },
  ]);
}

/** The new defaults chart's rows, oldest first. */
export const defaultRows = (months: readonly MonthPoint[]) => months.map((m) => ({ month: monthText(m.period), defaults: m.newDefaults }));

/** The trend's table, newest month first. */
export function trendTable(months: readonly MonthPoint[]) {
  return [...months].reverse().map((m) => ({
    period: m.period,
    month: monthText(m.period),
    principal: money(m.outstandingPrincipal),
    dpd30: pct(m.dpd30PlusRate),
    npl: pct(m.nplRatio),
    defaults: count(m.newDefaults),
    ead: money(m.newDefaultEad),
  }));
}

export const BAND_HINT = "Each risk band's principal outstanding at the end of the month, and its share of the book. A band is the borrower's grade when the loan was made, A the safest.";

export const bandLabel = (band: string) => `Band ${band}`;

/** The donut's rows: principal outstanding by band. */
export const donutRows = (bands: readonly BandFigures[]) => bands.map((b) => ({ band: bandLabel(b.band), principal: Math.round(b.outstandingPrincipal) }));

/** A book loaded before the split by risk band was stored (v015) has none until it is loaded again. */
export const NO_BANDS = 'The book loaded now has no figures by risk band. A Jira admin can load the synthetic book again on Credenza admin to add them.';

/** The bands' table, with the whole book last. */
export function bandTable(bands: readonly BandFigures[], all: MonthPoint) {
  const rows = bands.map((b) => ({ key: b.band, band: bandLabel(b.band), loans: count(b.loansOutstanding), principal: money(b.outstandingPrincipal), share: share(b.share), dpd30: pct(b.dpd30PlusRate), npl: pct(b.nplRatio), total: false }));
  rows.push({ key: 'all', band: 'All bands', loans: count(all.loansOutstanding), principal: money(all.outstandingPrincipal), share: share(1), dpd30: pct(all.dpd30PlusRate), npl: pct(all.nplRatio), total: true });
  return rows;
}

export const gridHint = (monthsOnBook: number) =>
  `The share of each product and band's original principal that defaulted within ${monthsOnBook} months on book, counting only loans observed that long.`;

const PRODUCT_LABELS: Record<string, string> = { PERSONAL: 'Personal loan', SALARY: 'Salary loan', SME: 'SME loan', BNPL: 'Buy now, pay later' };
export const productLabel = (product: string) => PRODUCT_LABELS[product] ?? product;

/** The grid as a table: products down, in the data model's order, and the bands across, each cell with its counts. */
export function gridTable(grid: CdrGridView) {
  const bands = [...new Set(grid.cells.map((c) => c.riskBand))].sort();
  const order = Object.keys(PRODUCT_LABELS);
  const products = [...new Set(grid.cells.map((c) => c.product))].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || (a < b ? -1 : 1));
  return {
    bands,
    rows: products.map((product) => ({
      product,
      label: productLabel(product),
      cells: bands.map((band) => {
        const c = grid.cells.find((x) => x.product === product && x.riskBand === band);
        return c ? { band, text: pct(c.cdr), hint: `${count(c.defaults)} of ${count(c.loans)} loans defaulted; ${money(c.defaultedExposure)} of ${money(c.exposure)} by original principal.` } : { band, text: null, hint: null };
      }),
    })),
  };
}

/*
 * The rows behind a figure, as the dialog shows them: each cohort quarter's part, a total row that is the
 * figure, and the sum that makes it.
 */

export interface RowsTable {
  title: string;
  columns: string[];
  /** The first column's values are names; the rest are numbers, right-aligned. */
  rows: string[][];
  total: string[];
  /** The figure as its parts add up to it, such as `82,214,000 of 1,040,953,344 = 7.90%`. */
  sum: string;
}

/** A table the rows dialog shows: rows behind a figure, or a series of months (a signal's), which add up to nothing. */
export type ShownTable = Omit<RowsTable, 'total'> & { total: string[] | null };

/**
 * A month by cohort, for the whole book or one band: the rows behind principal outstanding, the NPL ratio, the
 * 30+ DPD rate or a band. The total is core's, sent with the rows.
 */
export function monthRowsTable(figure: 'principal' | 'npl' | 'dpd30' | 'month' | 'band', period: string, rows: readonly CohortMonthView[], band: string | null, total: CohortMonthTotalView): RowsTable {
  const outstanding = total.outstandingPrincipal;
  const npl = total.nonPerformingPrincipal;
  const dpd = total.dpd30PlusPrincipal;
  const where = `${band ? `${bandLabel(band)}, ` : ''}${monthText(period)}`;
  const title =
    figure === 'npl' ? `NPL ratio, ${where}` : figure === 'dpd30' ? `30+ days past due, ${where}` : figure === 'principal' ? `Principal outstanding, ${where}` : where;
  const sum =
    figure === 'npl'
      ? `${money(npl)} non-performing of ${money(outstanding)} outstanding = ${pct(total.nplRatio)}`
      : figure === 'dpd30'
        ? `${money(dpd)} 30+ days past due of ${money(outstanding)} outstanding = ${pct(total.dpd30PlusRate)}`
        : `${count(rows.length)} cohorts: ${money(outstanding)} outstanding, ${pct(total.dpd30PlusRate)} 30+ days past due, NPL ratio ${pct(total.nplRatio)}`;
  return {
    title,
    columns: ['Cohort', 'Loans', 'Principal outstanding', '30+ days past due', 'Non-performing', 'New defaults'],
    rows: rows.map((r) => [r.cohort, count(r.loansOutstanding), money(r.outstandingPrincipal), money(r.dpd30PlusPrincipal), money(r.nonPerformingPrincipal), count(r.newDefaults)]),
    total: ['All cohorts', count(total.loansOutstanding), money(outstanding), money(dpd), money(npl), count(total.newDefaults)],
    sum,
  };
}

/** Observed PD12 by band: the rows behind it. */
export function pdRowsTable(pd: Pd12View): RowsTable {
  return {
    title: `Observed PD12 from ${monthText(pd.at)} to ${monthText(pd.end)}`,
    columns: ['Risk band', `Performing at the start of ${monthText(pd.at)}`, 'Defaulted in the 12 months after', 'PD12'],
    rows: pd.byBand.map((b) => [bandLabel(b.band), count(b.performing), count(b.defaults), pct(b.pd)]),
    total: ['All bands', count(pd.all.performing), count(pd.all.defaults), pct(pd.all.pd)],
    sum: `${count(pd.all.defaults)} of ${count(pd.all.performing)} loans = ${pct(pd.all.pd)}`,
  };
}

/** A CDR by cohort quarter: the rows behind a year's CDR or one cell of the grid, with the total core worked out. */
export function cdrRowsTable(title: string, monthsOnBook: number, rows: readonly CohortCdrView[], t: CdrFigures): RowsTable {
  return {
    title,
    columns: ['Cohort', `Loans observed ${monthsOnBook} months`, 'Original principal', 'Defaulted by then', 'Defaulted principal', 'CDR'],
    rows: rows.map((r) => [r.cohort, count(r.loans), money(r.exposure), count(r.defaults), money(r.defaultedExposure), pct(r.cdr)]),
    total: ['All', count(t.loans), money(t.exposure), count(t.defaults), money(t.defaultedExposure), pct(t.cdr)],
    sum: `${money(t.defaultedExposure)} defaulted of ${money(t.exposure)} original principal = ${pct(t.cdr)}`,
  };
}
