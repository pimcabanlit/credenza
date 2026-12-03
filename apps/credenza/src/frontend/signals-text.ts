// The emerging risk signals' words (Phase 7, task 10; docs/architecture.md, "The global page"): the brief code
// writes on the top signal, a line for each signal with its rule and thresholds for the tooltip, what each rule
// checked when it raised nothing, the question Ask Rovo opens with, and the rows behind each signal. Each signal
// is an observed change, never a cause. Pure, so it is unit tested (test/signals.test.ts). Every number
// is the server's; this only formats it, and the agent's get-portfolio-overview writes the same words.

import type { CohortSignalView, RateMonthView, RollSignalView, SegmentSignalView, SignalRulesView, SignalsView, SignalView } from '../shared/portfolio';
import { segmentText } from './investigation-text';
import { cdrRowsTable, count, monthText, pct, pointsChange, share, type ShownTable } from './portfolio-text';

const NOT_A_CAUSE = 'It is an observed change, not a cause.';
/** A z-score as the summary prints it. */
const z = (x: number) => x.toFixed(2);
/** A share in points with two decimals, such as `0.50 points`. */
const pointsOf = (x: number) => `${(x * 100).toFixed(2)} points`;
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
/** A threshold share as a whole percent, such as `5%`. */
const wholePct = (x: number) => `${Math.round(x * 100)}%`;

/** `2 months` and `1 month`. */
const months = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`;

export const SIGNALS_TAB = 'Signals';
export const NO_SIGNAL = 'No emerging risk signal on the book loaded now.';
export const SIGNALS_HINT =
  'Three rules run on the book loaded now, each time the page opens: a year of cohorts defaulting faster than the year before, a segment past due more each month, and the roll from current to 30 days past due. Each signal is an observed change with its figures, never a cause.';

/** What a signal is about, in a few words: its line's title. */
export function signalTitle(s: SignalView): string {
  if (s.kind === 'COHORT_CDR') return `${s.target.group} against ${s.baseline.group} at ${months(s.monthsOnBook)} on book`;
  if (s.kind === 'SEGMENT_DPD') return `${segmentText(s.dimension, s.segment)}, 30+ days past due`;
  return 'Roll rate from current to 30 days past due';
}

const first = (s: SegmentSignalView | RollSignalView) => s.months[0]!;
const last = (s: SegmentSignalView | RollSignalView) => s.months.at(-1)!;

/** A signal's figures in one line. */
export function signalFigures(s: SignalView): string {
  if (s.kind === 'COHORT_CDR') return `${pct(s.target.cdr)} against ${pct(s.baseline.cdr)}, ${lower(pointsChange(s.target.cdr, s.baseline.cdr))}; z-score ${z(s.zScore)}.`;
  if (s.kind === 'SEGMENT_DPD') return `${s.months.map((m) => pct(m.rate)).join(', ')} from ${monthText(first(s).period)} to ${monthText(last(s).period)}, ${lower(pointsChange(last(s).rate, first(s).rate))}.`;
  return `${pct(last(s).rate)} in ${monthText(last(s).period)}, against ${pct(s.mean)} ± ${pointsOf(s.sd)} over the ${months(s.months.length - 1)} before; z-score ${z(s.zScore)}.`;
}

/** The rule a signal was held to and its thresholds, with the counts behind it: the line's tooltip. */
export function signalRule(s: SignalView, rules: SignalRulesView): string {
  if (s.kind === 'COHORT_CDR') {
    const younger =
      s.monthsOnBook < rules.cohortMonthsOnBook
        ? ` ${s.target.group} hasn't reached ${rules.cohortMonthsOnBook} months on book, so it is compared at ${s.monthsOnBook}, the furthest it has reached.`
        : '';
    return `Raised when a year's CDR at ${rules.cohortMonthsOnBook} months on book is higher than the year before's, and the two-proportion z-score on loan counts is at least ${rules.cohortMinZ}. The CDR is by original principal.${younger} Here ${count(s.target.defaults)} of ${count(s.target.loans)} loans defaulted against ${count(s.baseline.defaults)} of ${count(s.baseline.loans)}.`;
  }
  if (s.kind === 'SEGMENT_DPD')
    return `Raised when a risk band, product or channel holding at least ${wholePct(rules.segmentMinShare)} of principal has its 30+ DPD rate rise in each of the last ${rules.segmentRises} months, and by at least ${pointsOf(rules.segmentMinRise)} in all. ${segmentText(s.dimension, s.segment)} holds ${share(s.share)} of principal.`;
  return `Raised when the latest month's share of current principal that rolled to 30 to 59 days past due is at least ${rules.rollMinZ} standard deviations above its mean over the ${months(rules.rollWindow)} before.`;
}

/**
 * The brief code writes on the top signal: its figures, the threshold it passed, and that it is not a cause.
 * `where` says where the other signals are: beside the brief on the page, in the items for the agent.
 */
export function signalBrief(view: SignalsView, where = 'listed beside it'): string {
  const top = view.raised[0];
  if (!top) return NO_SIGNAL;
  const more = view.raised.length - 1;
  const rest = more > 0 ? ` ${more === 1 ? 'One more signal is' : `${more} more signals are`} ${where}.` : '';
  return `${briefOf(top, view.rules)} ${NOT_A_CAUSE}${rest}`;
}

function briefOf(s: SignalView, rules: SignalRulesView): string {
  if (s.kind === 'COHORT_CDR') {
    const change = pointsChange(s.target.cdr, s.baseline.cdr);
    return `${s.target.group}'s cohorts have defaulted faster than ${s.baseline.group}'s: ${pct(s.target.cdr)} of original principal by ${months(s.monthsOnBook)} on book, against ${pct(s.baseline.cdr)}, ${lower(change)}. The rise is beyond noise (z-score ${z(s.zScore)}; the threshold is ${rules.cohortMinZ}).`;
  }
  if (s.kind === 'SEGMENT_DPD') {
    const label = segmentText(s.dimension, s.segment);
    return `The 30+ days past due rate of ${label} has risen ${rules.segmentRises} months running: ${pct(last(s).rate)} in ${monthText(last(s).period)}, from ${pct(first(s).rate)} in ${monthText(first(s).period)}, ${lower(pointsChange(last(s).rate, first(s).rate))} (the threshold is ${pointsOf(rules.segmentMinRise)}).`;
  }
  return `The share of current principal that rolled to 30 days past due was ${pct(last(s).rate)} in ${monthText(last(s).period)}, against ${pct(s.mean)} on average over the ${months(s.months.length - 1)} before (z-score ${z(s.zScore)}; the threshold is ${rules.rollMinZ}).`;
}

/** What each rule checked that raised nothing, one line each: so "no signal" is said, never silent. */
export function quietLines(view: SignalsView): string[] {
  const lines = view.cohorts
    .filter((c) => !c.raised)
    .map((c) => {
      const younger = c.monthsOnBook < view.rules.cohortMonthsOnBook ? ` (${c.target.group} hasn't reached ${view.rules.cohortMonthsOnBook})` : '';
      const why = c.target.cdr <= c.baseline.cdr ? 'not a rise' : `under the threshold of ${view.rules.cohortMinZ}`;
      return `${signalTitle(c)}${younger}: ${pct(c.target.cdr)} against ${pct(c.baseline.cdr)}, ${lower(pointsChange(c.target.cdr, c.baseline.cdr))}; z-score ${z(c.zScore)}, ${why}.`;
    });
  if (view.cohorts.length === 0) lines.push('No two years of cohorts have been observed at the same month on book yet.');
  const quiet = view.segments.filter((s) => !s.raised).length;
  const raisedAny = view.segments.some((s) => s.raised);
  const held = `holding at least ${wholePct(view.rules.segmentMinShare)} of principal`;
  const rule = `in each of the last ${view.rules.segmentRises} months by ${pointsOf(view.rules.segmentMinRise)} or more`;
  if (view.segments.length === 0) lines.push('No risk band, product or channel has four months of 30+ DPD figures yet.');
  else if (quiet === 1) lines.push(`1 ${raisedAny ? 'other ' : ''}risk band, product or channel ${held}: it did not rise ${rule}.`);
  else if (quiet > 1) lines.push(`${count(quiet)} ${raisedAny ? 'other ' : ''}risk bands, products and channels ${held}: none rose ${rule}.`);
  if (!view.roll) lines.push(`The roll rate needs ${months(view.rules.rollWindow + 1)} of the book; it has fewer.`);
  else if (!view.roll.raised) lines.push(`Roll rate from current to 30 days past due: ${signalFigures(view.roll)}`);
  return lines;
}

/**
 * The question "Ask Rovo" sends (`rovo.open` sends its prompt): the signals themselves, which the agent reads
 * with get-portfolio-overview, a read that saves nothing. It then offers the drill-down; the person asks for it.
 */
export const ROVO_QUESTION = "What are the portfolio's emerging risk signals right now?";

/** What Start investigation picks: the signal's cohorts and month on book, for Potential drivers. */
export const investigationPick = (s: CohortSignalView) => ({ target: s.target.group, baseline: s.baseline.group, monthsOnBook: s.monthsOnBook });

function rateTable(title: string, columns: string[], rows: readonly RateMonthView[], sum: string): ShownTable {
  return { title, columns, rows: rows.map((m) => [monthText(m.period), Math.round(m.base).toLocaleString('en-US'), Math.round(m.part).toLocaleString('en-US'), pct(m.rate)]), total: null, sum };
}

/** The rows behind a signal: both years' quarters for a cohort signal, a segment's four months, the roll rate's thirteen. */
export function signalRows(s: SignalView): ShownTable[] {
  if (s.kind === 'COHORT_CDR') {
    const year = (y: CohortSignalView['target']) => cdrRowsTable(`${y.group} CDR at ${months(y.monthsOnBook)}`, y.monthsOnBook, y.quarters, y);
    return [year(s.target), year(s.baseline)];
  }
  if (s.kind === 'SEGMENT_DPD') {
    const rises = s.months.slice(1).every((m, i) => m.rate > s.months[i]!.rate);
    return [
      rateTable(
        signalTitle(s),
        ['Month', 'Principal outstanding', '30+ days past due', 'Rate'],
        s.months,
        `${pointsChange(last(s).rate, first(s).rate)} from ${monthText(first(s).period)} to ${monthText(last(s).period)}${rises ? ', up each month' : ''}.`,
      ),
    ];
  }
  return [
    rateTable(
      signalTitle(s),
      ['Month', 'Current the month before', 'Rolled to 30 days past due', 'Roll rate'],
      s.months,
      `${monthText(last(s).period)}: ${pct(last(s).rate)}. The ${months(s.months.length - 1)} before: mean ${pct(s.mean)}, standard deviation ${pointsOf(s.sd)}, so a z-score of ${z(s.zScore)}.`,
    ),
  ];
}
