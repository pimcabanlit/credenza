// What the investigation shows, apart from UI Kit so it can be unit tested: the pickers' options,
// the pair the page opens on, the chart's rows, the drill-down's table and answers, and the figures
// in words.

import type { CurveComparison, CurvesView, DrillDownView, DrillHeadline, DrillStepView } from '../shared/investigation';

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
export const CURVES_SUBTITLE = 'CDR in %, by months since origination';
export const CURVES_CAPTION = 'Balance-weighted. Each point counts only loans observed for that many months.';

/** A line under the pickers when they need one, or null. */
export function pickNote(view: Ready, target: string, baseline: string): string | null {
  if (target === baseline) return 'Pick two different cohorts to compare them.';
  const empty = [target, baseline].filter((g) => !(view.curves.find((c) => c.group === g)?.points.length));
  if (empty.length > 0) return `${empty.join(' and ')} ${empty.length > 1 ? 'have' : 'has'} no loans observed yet.`;
  return null;
}

// The drill-down (Phase 3, task 3).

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

/** Coded segments in words, with the code kept so it matches the data (docs/data-model.md). */
const SEGMENT_LABELS: Record<string, Record<string, string>> = {
  channel: { WEBI: 'Web', BRCH: 'Branch', ADLR: 'Dealer', TLSL: 'Telesales' },
  incomeVerified: { VRFD: 'Verified', NVRF: 'Not verified', SCRT: 'Self-certified' },
  product: { PERSONAL: 'Personal loan', SALARY: 'Salary loan', SME: 'SME loan', BNPL: 'Buy now, pay later' },
  customerType: { NEW: 'New customer', EXISTING: 'Existing customer' },
};

/** `channel`, `WEBI` as `Channel: Web (WEBI)`; `riskBand`, `C` as `Risk band: C`. */
export function segmentText(dimension: string, segment: string): string {
  const name = SEGMENT_LABELS[dimension]?.[segment];
  return `${DIMENSION_LABELS[dimension] ?? dimension}: ${name ? `${name} (${segment})` : segment}`;
}

/** A share, such as of the change, with no decimals: 0.8031 as `80%`. */
export const share = (x: number) => `${(x * 100).toFixed(0)}%`;

/** A part of a CDR change in percentage points, signed: 0.01336 as `+1.34`. */
export function points(x: number): string {
  const v = (x * 100).toFixed(2);
  return Number(v) > 0 ? `+${v}` : Number(v) === 0 ? '0.00' : v;
}

/** `6.21% → 7.88%`, baseline first, as `npm run summary` prints a step. */
export const fromTo = (baseline: string, target: string) => `${baseline} → ${target}`;

/** One step's cells, in the table's column order. */
export function stepCells(step: DrillStepView, index: number): string[] {
  return [
    String(index + 1),
    segmentText(step.dimension, step.segment),
    fromTo(percent(step.baselineCdr), percent(step.targetCdr)),
    fromTo(share(step.baselineWeight), share(step.targetWeight)),
    points(step.rateEffect),
    points(step.mixEffect),
    share(step.shareOfChange),
    step.lift.toFixed(2),
    step.zScore.toFixed(1),
  ];
}

export const STEP_COLUMNS = ['Step', 'Segment', 'CDR', 'Share of book', 'Rate effect (points)', 'Mix effect (points)', 'Share of change', 'Lift', 'z-score'];

export const STEP_CAPTION =
  'Each step looks only inside the segment above it, so its share is of the change that is left. Rate effect: the segment defaulting faster. Mix effect: the segment growing in the book.';

/** `CDR at 12 months: 6.21% for 2023, 7.88% for 2024, up 1.67 points.` */
export function headlineText(h: DrillHeadline): string {
  const change = (h.targetCdr - h.baselineCdr) * 100;
  const direction = change > 0 ? `up ${change.toFixed(2)} points` : change < 0 ? `down ${(-change).toFixed(2)} points` : 'no change';
  return `CDR at ${h.monthsOnBook} months: ${percent(h.baselineCdr)} for ${h.baseline}, ${percent(h.targetCdr)} for ${h.target}, ${direction}.`;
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
