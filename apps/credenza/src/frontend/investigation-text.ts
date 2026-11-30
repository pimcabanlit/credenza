// What the investigation shows, apart from UI Kit so it can be unit tested: the pickers' options,
// the pair the page opens on, the chart's rows and the figures in words.

import type { CurveComparison, CurvesView } from '../shared/investigation';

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
