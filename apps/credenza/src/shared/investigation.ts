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
      /** The month the investigation leads with (core's HEADLINE_MOB). */
      headlineMonthsOnBook: number;
      /** The pair the page opens on, taken from the data; null with fewer than two years observed. */
      defaults: CurveComparison | null;
    };

/** Who is looking at the page. */
export interface Viewer {
  /** Jira's Administer Jira permission, checked as the user. */
  isAdmin: boolean;
}

/** What the page sends to run the drill-down. The server checks every field (REVIEW.md rule 8). */
export interface DrillDownRequest {
  target: string;
  baseline: string;
  monthsOnBook: number;
}

/** The two groups' CDR at the month on book asked for, from the curves. */
export interface DrillHeadline {
  target: string;
  baseline: string;
  monthsOnBook: number;
  targetCdr: number;
  baselineCdr: number;
}

/** One step of the drill-down: the segment it narrows to, inside the steps before it. */
export interface DrillStepView {
  dimension: string;
  segment: string;
  baselineCdr: number;
  targetCdr: number;
  /** Share of the loans observed, inside the step before: baseline, then target. */
  baselineWeight: number;
  targetWeight: number;
  /** In CDR, of the change left at this step: the segment's rate moving, and its share of the book moving. */
  rateEffect: number;
  mixEffect: number;
  /** Share of the change left at this step that the segment explains. */
  shareOfChange: number;
  lift: number;
  zScore: number;
}

/** What a segment had to pass to become a step (core's DRILL_DEFAULTS). */
export interface DrillThresholds {
  depth: number;
  minShare: number;
  minBaselineWeight: number;
  minZ: number;
  minLift: number;
}

export type DrillDownView =
  /** Setup is unfinished, or the latest load is not DONE. */
  | { outcome: 'NO_BOOK' }
  /** The request was refused; `reason` says why in plain words. */
  | { outcome: 'INVALID'; reason: string }
  /** One of the groups has no loans observed for that many months; `missing` names them. */
  | { outcome: 'NOT_OBSERVED'; monthsOnBook: number; missing: string[] }
  /** The target's CDR is not above the baseline's, so there is no rise to explain. */
  | { outcome: 'NO_RISE'; headline: DrillHeadline }
  /** No segment passed the thresholds: the rise is spread across the book. */
  | { outcome: 'SPREAD'; headline: DrillHeadline; thresholds: DrillThresholds }
  | { outcome: 'FOUND'; headline: DrillHeadline; steps: DrillStepView[]; thresholds: DrillThresholds };

/** One step of a finding's segment, in the order the drill-down narrowed it. */
export interface SegmentPart {
  dimension: string;
  segment: string;
}

/** A finding as stored (`risk_finding`): its figures as saved, never recomputed. */
export interface FindingView {
  findingId: string;
  /** Each group as the page names it: a year (`2024`), a quarter (`2024Q1`), or its quarters listed. */
  target: string;
  baseline: string;
  targetCohorts: string[];
  baselineCohorts: string[];
  /** The data cut-off the figures were computed at, such as 202510. */
  asOfPeriod: string;
  segment: SegmentPart[];
  metric: string;
  monthsOnBook: number | null;
  /** The metric for the baseline group and the target group, and the change, as decimals. */
  baselineValue: number;
  currentValue: number;
  delta: number;
  /** When it was saved, UTC, `YYYY-MM-DD HH:MM:SS`. */
  createdAt: string;
}

/** "Save as finding": the server runs the drill-down for these picks again and saves where it ends. */
export type SaveFindingResult =
  | { outcome: 'NO_BOOK' }
  /** Nothing was saved; `reason` says why in plain words. */
  | { outcome: 'NOT_SAVED'; reason: string }
  /** `alreadySaved`: the same finding was saved before, and that one is kept. */
  | { outcome: 'SAVED'; findingId: string; alreadySaved: boolean };

export type FindingsList =
  /** Setup is unfinished, so there is no table to read yet. */
  | { state: 'NO_SETUP' }
  /** Newest first; `more` when there are more than the list shows. */
  | { state: 'READY'; findings: FindingView[]; more: boolean };

/** The book loaded now, against a finding saved earlier. */
export type FindingBookCheck =
  | { state: 'NONE' }
  /** A load is running or failed, so the segment can't be checked now. */
  | { state: 'NOT_READY'; status: string }
  | {
      state: 'LOADED';
      asOfPeriod: string;
      /** The book was loaded again after the finding was saved. */
      loadedAfterSaving: boolean;
      /** Loans of each group in the segment, observed for the finding's month on book; null without one. */
      targetLoans: number | null;
      baselineLoans: number | null;
    };

export type FindingPage =
  | { outcome: 'NO_SETUP' }
  | { outcome: 'NOT_FOUND' }
  | { outcome: 'FOUND'; finding: FindingView; book: FindingBookCheck };
