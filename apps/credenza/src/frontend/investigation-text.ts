// What the investigation shows, apart from UI Kit so it can be unit tested: the pickers' options, the
// pair the page opens on, the overview's figures, the chart's rows and the table beside it, the
// drill-down's tiles, path, table, hints and answers, and the figures in words.

import type { CurveComparison, CurvesView, DrillDownView, DrillHeadline, DrillStepView, DrillThresholds } from '../shared/investigation';

type Ready = Extract<CurvesView, { state: 'READY' }>;

export interface GroupOption {
  label: string;
  value: string;
}

/** The pickers' options, years then quarters, under a heading each. */
export function groupOptions(view: Ready): { label: string; options: GroupOption[] }[] {
  const option = (group: string) => ({ label: group, value: group });
  return [
    { label: 'Years', options: view.years.map(option) },
    { label: 'Quarters', options: view.quarters.map(option) },
  ].filter((g) => g.options.length > 0);
}

/**
 * The pair the page opens on: the server's default, taken from the data. With fewer than two years
 * observed at the headline month, the latest two years, or the latest two quarters; null when the
 * book has fewer than two groups of one kind.
 */
export function initialPair(view: Ready): Pick<CurveComparison, 'target' | 'baseline'> | null {
  if (view.defaults) return { target: view.defaults.target, baseline: view.defaults.baseline };
  for (const list of [view.years, view.quarters]) {
    if (list.length >= 2) return { target: list.at(-1)!, baseline: list.at(-2)! };
  }
  return null;
}

/** A CDR fraction as a percentage with two decimals: 0.07878 as `7.88%`. */
export const percent = (cdr: number) => `${(cdr * 100).toFixed(2)}%`;

/** One row of the line chart: a cohort's CDR, in %, at one month on book. */
export interface ChartRow {
  monthsOnBook: number;
  cdr: number;
  cohort: string;
}

/**
 * The chart's long-form rows for the cohorts picked, sorted by month so the categorical x axis runs
 * 3, 6, 9 … whichever cohort has a month the other lacks. A month a cohort has not reached has no
 * row, so its line ends where its data ends. Picking the same cohort twice draws one line.
 */
export function chartRows(view: Ready, picks: readonly string[]): ChartRow[] {
  const rows: ChartRow[] = [];
  for (const group of new Set(picks)) {
    const curve = view.curves.find((c) => c.group === group);
    for (const p of curve?.points ?? []) rows.push({ monthsOnBook: p.monthsOnBook, cdr: Number((p.cdr * 100).toFixed(2)), cohort: group });
  }
  const order = [...new Set(picks)];
  return rows.sort((a, b) => a.monthsOnBook - b.monthsOnBook || order.indexOf(a.cohort) - order.indexOf(b.cohort));
}

export const CURVES_TITLE = 'Cumulative default rate by months on book';
/** The chart's and the table's hint: what a point is, and which loans it counts. */
export const CURVES_HINT = "The share of the cohort's balance that has defaulted, in %. Each point counts only the loans observed for that many months.";

/** A line under the pickers when they need one, or null. */
export function pickNote(view: Ready, target: string, baseline: string): string | null {
  if (target === baseline) return 'Pick two different cohorts to compare them.';
  const empty = [target, baseline].filter((g) => !(view.curves.find((c) => c.group === g)?.points.length));
  if (empty.length > 0) return `${empty.join(' and ')} ${empty.length > 1 ? 'have' : 'has'} no loans observed yet.`;
  return null;
}


/** A change in CDR, a fraction, in percentage points, signed: 0.01336 as `+1.34`, and 0 as `0.00`. */
export function points(x: number): string {
  const v = (x * 100).toFixed(2);
  return Number(v) > 0 ? `+${v}` : Number(v) === 0 ? '0.00' : v;
}

/** A share, such as of the change, with no decimals: 0.8031 as `80%`. */
export const share = (x: number) => `${(x * 100).toFixed(0)}%`;

const pointAt = (view: Ready, group: string, monthsOnBook: number) => view.curves.find((c) => c.group === group)?.points.find((p) => p.monthsOnBook === monthsOnBook);

const n = (x: number) => x.toLocaleString('en-US');

// The table beside the chart (Cohort curves).

export interface CurveTableRow {
  monthsOnBook: number;
  baseline: string;
  target: string;
  /** The target's CDR less the baseline's, in points; empty unless both have reached the month. */
  change: string;
  /** The month on book picked above, shown in bold. */
  picked: boolean;
}

/** One row per month on book that either cohort has reached; `Not yet` where one has not. */
export function curveTable(view: Ready, target: string, baseline: string, monthsOnBook: number): CurveTableRow[] {
  return view.monthsOnBook.flatMap((m) => {
    const b = pointAt(view, baseline, m);
    const t = pointAt(view, target, m);
    if (!b && !t) return [];
    return [
      {
        monthsOnBook: m,
        baseline: b ? percent(b.cdr) : 'Not yet',
        target: t ? percent(t.cdr) : 'Not yet',
        change: b && t ? points(t.cdr - b.cdr) : '',
        picked: m === monthsOnBook,
      },
    ];
  });
}

// The overview.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The months the book's cohorts were booked in: `Jan 2022 to Sep 2025`, from its first and last quarter. */
export function bookSpan(view: Ready): string | null {
  const first = /^(\d{4})Q([1-4])$/.exec(view.quarters[0] ?? '');
  const last = /^(\d{4})Q([1-4])$/.exec(view.quarters.at(-1) ?? '');
  if (!first || !last) return null;
  return `${MONTHS[(Number(first[2]) - 1) * 3]} ${first[1]} to ${MONTHS[Number(last[2]) * 3 - 1]} ${last[1]}`;
}

export interface Tile {
  label: string;
  value: string;
  hint?: string;
}

/** The comparison the page opens on, as a tile: `2024 against 2023, at 12 months`, `+1.67 points`. */
export function comparisonTile(view: Ready): Tile | null {
  const d = view.defaults;
  if (!d) return null;
  const t = pointAt(view, d.target, d.monthsOnBook);
  const b = pointAt(view, d.baseline, d.monthsOnBook);
  if (!t || !b) return null;
  return { label: `${d.target} against ${d.baseline}, at ${d.monthsOnBook} months`, value: `${points(t.cdr - b.cdr)} points`, hint: `${percent(t.cdr)} against ${percent(b.cdr)}` };
}

/** The overview's sentence on that comparison, or null without one. */
export function whereToLook(view: Ready): string | null {
  const d = view.defaults;
  if (!d) return null;
  const t = pointAt(view, d.target, d.monthsOnBook);
  const b = pointAt(view, d.baseline, d.monthsOnBook);
  if (!t || !b) return null;
  return `By ${d.monthsOnBook} months on book, ${percent(t.cdr)} of the ${d.target} cohort's balance had defaulted, against ${percent(b.cdr)} for ${d.baseline}.`;
}

export interface YearRow {
  cohort: string;
  cdr: string;
  /** The loans counted at that month: only those observed for that long. */
  loans: string;
}

/** Each year's CDR at the headline month on book, and how many loans it counts. */
export function yearRows(view: Ready): YearRow[] {
  return view.years.map((year) => {
    const p = pointAt(view, year, view.headlineMonthsOnBook);
    return { cohort: year, cdr: p ? percent(p.cdr) : 'Not reached yet', loans: p ? n(p.loans) : 'None yet' };
  });
}

// Potential drivers (the drill-down).

/** Each drill dimension in words. A dimension not listed shows as it is stored. */
export const DIMENSION_LABELS: Record<string, string> = {
  riskBand: 'Risk band',
  channel: 'Channel',
  product: 'Product',
  incomeVerified: 'Income',
  dtiBand: 'Debt-to-income',
  region: 'Region',
  customerType: 'Customer',
  policyVersion: 'Policy',
};

/** Coded segments in words (docs/data-model.md). The code stays in the segment's hint. */
const SEGMENT_LABELS: Record<string, Record<string, string>> = {
  channel: { WEBI: 'Web', BRCH: 'Branch', ADLR: 'Dealer', TLSL: 'Telesales' },
  incomeVerified: { VRFD: 'Verified', NVRF: 'Not verified', SCRT: 'Self-certified' },
  product: { PERSONAL: 'Personal loan', SALARY: 'Salary loan', SME: 'SME loan', BNPL: 'Buy now, pay later' },
  customerType: { NEW: 'New customer', EXISTING: 'Existing customer' },
};

/** `channel`, `WEBI` as `Channel: Web`; `riskBand`, `C` as `Risk band: C`. */
export function segmentText(dimension: string, segment: string): string {
  return `${DIMENSION_LABELS[dimension] ?? dimension}: ${SEGMENT_LABELS[dimension]?.[segment] ?? segment}`;
}

/** The code the data holds for a segment shown in words, such as `In the data: WEBI`; null when it shows as stored. */
export function segmentHint(dimension: string, segment: string): string | null {
  return SEGMENT_LABELS[dimension]?.[segment] ? `In the data: ${segment}` : null;
}

/** The three tiles over the result: each cohort's CDR at the month on book, and the change. */
export function headlineTiles(h: DrillHeadline): Tile[] {
  return [
    { label: `${h.baseline}, CDR at ${h.monthsOnBook} months`, value: percent(h.baselineCdr) },
    { label: `${h.target}, CDR at ${h.monthsOnBook} months`, value: percent(h.targetCdr) },
    { label: 'Change', value: `${points(h.targetCdr - h.baselineCdr)} points` },
  ];
}

/** How the rise was narrowed down: all loans, then each step's segment. */
export const pathChips = (steps: readonly DrillStepView[]) => ['All loans', ...steps.map((s) => segmentText(s.dimension, s.segment))];

/** The table's columns, named after the cohorts compared. */
export const stepColumns = (h: DrillHeadline) => ['Step', 'Segment', `${h.baseline} CDR`, `${h.target} CDR`, `${h.baseline} share`, `${h.target} share`, 'Explains', 'Lift', 'z-score'];

/** What a column means, shown on its name; null for a column that explains itself. */
export function columnHint(index: number, t: DrillThresholds): string | null {
  switch (index) {
    case 4:
    case 5:
      return "The segment's share, by balance, of the loans it was picked from.";
    case 6:
      return `How much of the rise left at this step the segment explains. A step needs ${share(t.minShare)} or more.`;
    case 7:
      return `How much more of the rise it explains than its size alone would; 1 is in proportion. A step needs ${t.minLift} or more.`;
    case 8:
      return `How far the segment's rise is beyond chance. A step needs ${t.minZ} or more.`;
    default:
      return null;
  }
}

/** One step's cells, in the columns' order. */
export function stepCells(step: DrillStepView, index: number): string[] {
  return [
    String(index + 1),
    segmentText(step.dimension, step.segment),
    percent(step.baselineCdr),
    percent(step.targetCdr),
    share(step.baselineWeight),
    share(step.targetWeight),
    share(step.shareOfChange),
    step.lift.toFixed(2),
    step.zScore.toFixed(1),
  ];
}

/** The Explains cell's hint: what share of which rise, split into its rate and mix effects. */
export function explainsHint(step: DrillStepView, index: number): string {
  const of = index === 0 ? 'the whole rise' : `the rise left after step ${index}`;
  return `Explains ${share(step.shareOfChange)} of ${of}. Loans defaulting faster: ${points(step.rateEffect)} points. More of the book in this segment: ${points(step.mixEffect)} points.`;
}

/** The plain answer for an outcome that has no table, or null for FOUND. */
export function drillAnswer(view: DrillDownView): string | null {
  switch (view.outcome) {
    case 'NO_BOOK':
      return 'The drill-down runs once the book is loaded.';
    case 'INVALID':
      return view.reason;
    case 'NOT_OBSERVED':
      return `${view.missing.join(' and ')} ${view.missing.length > 1 ? 'have' : 'has'} no loans observed for ${view.monthsOnBook} months yet. Pick an earlier month on book.`;
    case 'NO_RISE': {
      const h = view.headline;
      return `${h.target}'s CDR at ${h.monthsOnBook} months (${percent(h.targetCdr)}) is not above ${h.baseline}'s (${percent(h.baselineCdr)}), so there is no rise to explain.`;
    }
    case 'SPREAD': {
      const t = view.thresholds;
      return `No segment explains at least ${share(t.minShare)} of the rise beyond its size and beyond noise (a z-score of ${t.minZ} or more), so the rise is spread across the book.`;
    }
    case 'FOUND':
      return null;
  }
}
