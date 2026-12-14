// The investigation as the global page shows it, shared by its resolver and the UI Kit frontend.

import type { InvestigationStatus } from './decisions';

/** The admin page's module key in manifest.yml, for the empty state's "Open Credenza admin". */
export const ADMIN_PAGE_KEY = 'credenza-admin-page';

/** The global page's module key in manifest.yml, for the follow-up issue panel's links to an investigation. */
export const GLOBAL_PAGE_KEY = 'credenza-global-page';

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
  /** Where the investigation stands (docs/data-model.md, `risk_finding`); OPEN until a person changes it. */
  status: InvestigationStatus;
  ownerAccountId: string | null;
  /** Who saved it; null for a finding saved before Phase 5. */
  openedBy: string | null;
  /** Who last changed the status, and when (UTC); null while it has never changed. */
  statusChangedBy: string | null;
  statusChangedAt: string | null;
}

/** "Start investigation": the server runs the drill-down for these picks again and saves where it ends. */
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

/**
 * An investigation's Analysis: the drill-down for its own cohorts and month on book, run again on the book
 * loaded now. The figures saved with it never change; `asSaved` says whether this run ends on the same
 * segment with the same figures.
 */
export type AnalysisView =
  | { outcome: 'NO_SETUP' }
  | { outcome: 'NOT_FOUND' }
  /** The finding has no month on book, so there is no drill-down to run for it. */
  | { outcome: 'NOT_ANALYSED' }
  /** `curves` are the curves of the book the drill-down ran on, so the chart and the steps are one book's. */
  | { outcome: 'READY'; request: DrillDownRequest; drill: DrillDownView; curves: CurvesView; asSaved: boolean };

export type FindingPage =
  | { outcome: 'NO_SETUP' }
  | { outcome: 'NOT_FOUND' }
  | { outcome: 'FOUND'; finding: FindingView; book: FindingBookCheck };

/** A group's loans in the segment under one policy version, from SQL. */
export interface PolicyLoans {
  policyVersion: string;
  loans: number;
  /** Of them, the loans booked with an approved exception. */
  exceptions: number;
}

/** A Confluence page or Jira ticket the Explain step found, searching as the viewer. Its text is the site's: shown as text only. */
export interface ExplainPage {
  id: string;
  title: string;
  space: string | null;
  href: string;
}

export interface ExplainTicket {
  key: string;
  summary: string;
  status: string | null;
  href: string;
}

/** Why a search shows nothing: a part that could not run says so in one line, and the rest still shows. */
export type SearchBlocked =
  /** Credenza isn't installed in Confluence on this site. */
  | { state: 'NOT_CONNECTED' }
  /** The installed version hasn't been granted the scope yet: a site admin upgrades the app. */
  | { state: 'SCOPES_PENDING' }
  /** The search failed; `message` says so in plain words, and the detail is logged. */
  | { state: 'FAILED'; message: string };

export type PolicyPagesPart =
  | SearchBlocked
  /** For each policy version the segment's loans were booked under, what was searched for and the pages found. */
  | { state: 'READY'; versions: Array<{ policyVersion: string; searchedFor: string; pages: ExplainPage[] }> };

export type TicketsPart =
  | SearchBlocked
  /**
   * The exception numbers on the target group's loans in the segment (`refs`, at most 50; `more` when there
   * are more), and the tickets labelled with them. `old` counts numbers from a book loaded before unique
   * numbers, which no ticket can carry.
   */
  | { state: 'READY'; refs: string[]; more: boolean; old: number; tickets: ExplainTicket[] };

export type ExplainView =
  | { outcome: 'NO_SETUP' }
  | { outcome: 'NOT_FOUND' }
  /** The book isn't loaded (or a load is running), so the loans behind the finding can't be read. */
  | { outcome: 'NO_BOOK' }
  /** The finding has no month on book, so its loans can't be told apart. */
  | { outcome: 'NOT_EXPLAINED' }
  | {
      outcome: 'READY';
      /** Each group's loans in the segment by policy version, target first. */
      policies: Array<{ group: string; versions: PolicyLoans[] }>;
      pages: PolicyPagesPart;
      /** The decision records for the same versions (a credit committee's decision page), from the same search. */
      decisions: PolicyPagesPart;
      tickets: TicketsPart;
    };

/** A Confluence page the graph links to a policy page. Its title is the site's: shown as text only. */
export interface RelatedPage {
  id: string;
  title: string;
  href: string;
  /** The titles of the policy pages that link to it (the page id when the graph gave no title). */
  from: string[];
}

/** A Jira issue the graph links to an exception ticket or follow-up issue. Its summary is the site's. */
export interface RelatedIssue {
  key: string;
  summary: string;
  href: string;
  /** The keys of the finding's tickets and follow-up issues it is linked to. */
  from: string[];
}

/** Someone the graph says owns or contributed to a policy page: only the name and account id are read. */
export interface RelatedPerson {
  accountId: string;
  name: string;
  /** What they are to which policy page, such as "Owner of Underwriting policy UL-v3". */
  roles: string[];
}

/** Why a finding's related work can't be shown, or what it is (src/investigation/related.ts). */
export type RelatedWorkView =
  | { outcome: 'NO_SETUP' }
  | { outcome: 'NOT_FOUND' }
  /** The installed version hasn't been granted the graph's scopes yet: a site admin upgrades the app. */
  | { outcome: 'SCOPES_PENDING' }
  /** Explain found no policy page or ticket for the finding, and it has no follow-up issue. */
  | { outcome: 'NOTHING_TO_START' }
  /** Teamwork Graph didn't answer (an error, no data, or a failed call). */
  | { outcome: 'UNAVAILABLE' }
  | {
      outcome: 'READY';
      /** Where the graph started: the policy pages (by title) and the issue keys the viewer can see. */
      started: { pages: string[]; issues: string[] };
      pages: RelatedPage[];
      issues: RelatedIssue[];
      people: RelatedPerson[];
      /** Some of the graph's queries came back with no answer; what did is shown. */
      partial: boolean;
    };
