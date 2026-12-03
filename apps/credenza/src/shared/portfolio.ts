// The Portfolio overview as the global page shows it (Phase 7, task 9), shared by its resolvers and the UI Kit
// frontend. Every figure is the server's, from core's reads of the stored tables; the page only formats.

/** The whole book in one month, summed over cohorts. Rates are fractions (0.079 is 7.9%). */
export interface MonthPoint {
  /** YYYYMM. */
  period: string;
  loansOutstanding: number;
  outstandingPrincipal: number;
  /** Principal 30 or more days past due, or defaulted, still on the book. */
  dpd30PlusPrincipal: number;
  /** Principal 90 or more days past due, or defaulted, still on the book. */
  nonPerformingPrincipal: number;
  newDefaults: number;
  newDefaultEad: number;
  nplRatio: number;
  dpd30PlusRate: number;
}

/** One risk band in the book's last month. */
export interface BandFigures extends Omit<MonthPoint, 'period'> {
  band: string;
  /** The band's share of the month's principal outstanding. */
  share: number;
}

/** Observed PD12 in one risk band, or in all. */
export interface PdCellView {
  performing: number;
  defaults: number;
  pd: number;
}

/** Observed PD12 from the start of `at` to the end of `end`, 12 months later. */
export interface Pd12View {
  at: string;
  end: string;
  byBand: (PdCellView & { band: string })[];
  all: PdCellView;
}

/** A CDR at a month on book: loans observed that long, their original principal, and what defaulted by then. */
export interface CdrFigures {
  loans: number;
  exposure: number;
  defaults: number;
  defaultedExposure: number;
  cdr: number;
}

/** One cohort quarter's part of a CDR: a row behind a year's CDR or a grid cell. */
export interface CohortCdrView extends CdrFigures {
  cohort: string;
}

/** A year's CDR at the overview's month on book, with the quarters that add up to it. */
export interface YearCdrView extends CdrFigures {
  group: string;
  monthsOnBook: number;
  quarters: CohortCdrView[];
}

export interface GridCellView extends CdrFigures {
  product: string;
  riskBand: string;
}

/** CDR at a month on book by product and risk band, for one year of cohorts. */
export interface CdrGridView {
  group: string;
  monthsOnBook: number;
  cells: GridCellView[];
}

/** One month of a rate a signal follows: its base, the part and the rate. Rates are fractions. */
export interface RateMonthView {
  period: string;
  base: number;
  part: number;
  rate: number;
}

/**
 * The emerging risk signals' rules (Phase 7, task 10; core's `SIGNAL_RULES`), sent with them so every
 * tooltip states the thresholds the server held each figure to.
 */
export interface SignalRulesView {
  cohortMonthsOnBook: number;
  cohortMinZ: number;
  segmentRises: number;
  /** A fraction: 0.005 is 0.50 points. */
  segmentMinRise: number;
  segmentMinShare: number;
  rollWindow: number;
  rollMinZ: number;
}

/** A year's CDR against the year before at the same month on book. */
export interface CohortSignalView {
  kind: 'COHORT_CDR';
  raised: boolean;
  monthsOnBook: number;
  target: YearCdrView;
  baseline: YearCdrView;
  zScore: number;
}

/** A risk band's, product's or channel's 30+ DPD rate over the last four months. */
export interface SegmentSignalView {
  kind: 'SEGMENT_DPD';
  raised: boolean;
  dimension: 'riskBand' | 'product' | 'channel';
  segment: string;
  /** Its share of principal in the latest month. */
  share: number;
  /** The first month and the three after it, oldest first: principal outstanding and the part 30+ days past due. */
  months: RateMonthView[];
}

/** The whole book's roll from current to 30 days past due: the latest month against the 12 before. */
export interface RollSignalView {
  kind: 'ROLL_RATE';
  raised: boolean;
  /** The 12 months before and the latest, oldest first: last month's current principal and what rolled. */
  months: RateMonthView[];
  mean: number;
  sd: number;
  zScore: number;
}

export type SignalView = CohortSignalView | SegmentSignalView | RollSignalView;

export interface SignalsView {
  rules: SignalRulesView;
  /** The raised signals, the top one first: cohorts strongest first, then segments, then the roll rate. */
  raised: SignalView[];
  /** Every check made, raised or not, so the page can say what raised nothing. */
  cohorts: CohortSignalView[];
  segments: SegmentSignalView[];
  roll: RollSignalView | null;
}

export type PortfolioView =
  /** Setup is unfinished, or the latest load is not DONE. */
  | { state: 'NO_BOOK' }
  | {
      state: 'READY';
      /** The book's last month, which the overview is as of: never the clock. */
      asOfPeriod: string;
      /** Every month, oldest first; the last is the as-of month. */
      months: MonthPoint[];
      /** The as-of month by risk band, bands in order. */
      exposureByBand: BandFigures[];
      /** Observed PD12 from 12 months before the as-of month, and the window a month earlier; null when the book is too short. */
      pd12: Pd12View | null;
      pd12Before: Pd12View | null;
      /** The newest year observed `monthsOnBook` months, and the year before it; null when there is none. */
      latestCdr: YearCdrView | null;
      cdrBefore: YearCdrView | null;
      /** The years observed `monthsOnBook` months, newest first: the grid's picker. */
      gridYears: string[];
      /** The grid for the newest of them. */
      grid: CdrGridView | null;
      /** The emerging risk signals on the book loaded now (Phase 7, task 10). */
      signals: SignalsView;
    };

export type CdrGridResult = { state: 'NO_BOOK' } | { state: 'INVALID'; reason: string } | { state: 'READY'; grid: CdrGridView };

/** The rows behind a figure the page doesn't hold already: a month by cohort (the whole book or one band), or one grid cell by cohort. */
export type RowsRequest = { kind: 'month'; period: string; riskBand?: string } | { kind: 'cell'; group: string; product: string; riskBand: string };

/** One cohort quarter's part of a month's figures. */
export interface CohortMonthView {
  cohort: string;
  loansOutstanding: number;
  outstandingPrincipal: number;
  dpd30PlusPrincipal: number;
  nonPerformingPrincipal: number;
  newDefaults: number;
  newDefaultEad: number;
}

/** A month's cohorts added up by core: the figure the rows make. */
export interface CohortMonthTotalView extends Omit<CohortMonthView, 'cohort'> {
  nplRatio: number;
  dpd30PlusRate: number;
}

export type RowsView =
  | { state: 'NO_BOOK' }
  | { state: 'INVALID'; reason: string }
  | { state: 'READY'; kind: 'month'; period: string; riskBand: string | null; rows: CohortMonthView[]; total: CohortMonthTotalView }
  | { state: 'READY'; kind: 'cell'; group: string; monthsOnBook: number; product: string; riskBand: string; rows: CohortCdrView[]; total: CdrFigures };
