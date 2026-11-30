// The investigation as the global page shows it, shared by its resolver and the UI Kit frontend.

/** The admin page's module key in manifest.yml, for the empty state's "Open Credenza admin". */
export const ADMIN_PAGE_KEY = 'credenza-admin-page';

/** One point of a curve: the CDR of a year or a quarter at one month on book. */
export interface CurvePoint {
  monthsOnBook: number;
  /** Defaulted exposure over exposure, as a fraction (0.0788 is 7.88%). */
  cdr: number;
  /** Loans observed for that many months. */
  loans: number;
}

/** A year (`2024`) or a quarter (`2024Q1`) and its curve, earliest month first. */
export interface GroupCurve {
  group: string;
  points: CurvePoint[];
}

/** Two groups compared at one month on book. */
export interface CurveComparison {
  target: string;
  baseline: string;
  monthsOnBook: number;
}

export type CurvesView =
  /** Setup is unfinished, or the latest load is not DONE: there is nothing to chart yet. */
  | { state: 'NO_BOOK' }
  | {
      state: 'READY';
      /** The data cut-off of the load, such as 202510. */
      asOfPeriod: string;
      /** The book's years and quarters, oldest first. */
      years: string[];
      quarters: string[];
      /** Every year's and quarter's curve. */
      curves: GroupCurve[];
      /** The months on book the aggregates hold. */
      monthsOnBook: number[];
      /** The pair the page opens on, taken from the data; null with fewer than two years observed. */
      defaults: CurveComparison | null;
    };

/** Who is looking at the page. */
export interface Viewer {
  /** Jira's Administer Jira permission, checked as the user. */
  isAdmin: boolean;
}
