// What the Findings section shows, apart from UI Kit so it can be unit tested: a finding's name, its
// tiles, the list's rows, what "Save as finding" answers, and what the book loaded now says about it.

import { periodText, whenText } from './book-text';
import { percent, points, segmentText, type Tile } from './investigation-text';
import type { FindingBookCheck, FindingView, SaveFindingResult, SegmentPart } from '../shared/investigation';

/** The segment in words, in the order the drill-down narrowed it: `Channel: Web, Risk band: C`. */
export const segmentWords = (segment: readonly SegmentPart[]) => (segment.length > 0 ? segment.map((s) => segmentText(s.dimension, s.segment)).join(', ') : 'All loans');

/** The cohorts compared, and at which month on book: `2024 against 2023, at 12 months`. */
export function comparisonWords(f: Pick<FindingView, 'target' | 'baseline' | 'monthsOnBook'>): string {
  return f.monthsOnBook === null ? `${f.target} against ${f.baseline}` : `${f.target} against ${f.baseline}, at ${f.monthsOnBook} months`;
}

/** The metric's name with its month: `CDR at 12 months`. */
const metricAt = (f: Pick<FindingView, 'metric' | 'monthsOnBook'>) => (f.monthsOnBook === null ? f.metric : `${f.metric} at ${f.monthsOnBook} months`);

/** The finding's three tiles, as saved: each group's figure in the segment, and the change. */
export function findingTiles(f: FindingView): Tile[] {
  return [
    { label: `${f.baseline}, ${metricAt(f)}`, value: percent(f.baselineValue) },
    { label: `${f.target}, ${metricAt(f)}`, value: percent(f.currentValue) },
    { label: 'Change', value: `${points(f.delta)} points` },
  ];
}

/** The path as chips: all loans, then each step's segment. */
export const findingChips = (f: FindingView) => ['All loans', ...f.segment.map((s) => segmentText(s.dimension, s.segment))];

export interface FindingRow {
  findingId: string;
  segment: string;
  /** `2024 against 2023`. */
  cohorts: string;
  /** The month on book, `12`; empty for a metric without one. */
  monthsOnBook: string;
  /** The figure for each group in the segment, before and after: `18.17% to 27.75%`. */
  values: string;
  /** In points: `+9.58`. */
  change: string;
  saved: string;
}

/** The list's rows, newest first as the server sends them. */
export function findingRows(findings: readonly FindingView[], timeZone?: string): FindingRow[] {
  return findings.map((f) => ({
    findingId: f.findingId,
    segment: segmentWords(f.segment),
    cohorts: `${f.target} against ${f.baseline}`,
    monthsOnBook: f.monthsOnBook === null ? '' : String(f.monthsOnBook),
    values: `${percent(f.baselineValue)} to ${percent(f.currentValue)}`,
    change: points(f.delta),
    saved: whenText(f.createdAt, timeZone),
  }));
}

/** What the finding page says beside the figures: when it was saved and which data they came from. */
export function savedFacts(f: FindingView, timeZone?: string): { label: string; value: string }[] {
  return [
    { label: 'Saved', value: whenText(f.createdAt, timeZone) },
    { label: 'Data to', value: periodText(f.asOfPeriod) },
  ];
}

export interface BookNote {
  /** A warning only when the book loaded now can't back the finding; otherwise plain lines. */
  warning?: { title: string; text: string };
  lines: string[];
}

const n = (x: number) => x.toLocaleString('en-US');

/**
 * The book loaded now, against the finding: its figures are always as saved, so this only says whether
 * the book was loaded again since and whether the segment still has loans in each group.
 */
export function bookNote(f: FindingView, book: FindingBookCheck): BookNote {
  const asSaved = 'The figures here are as saved, from the book loaded then.';
  switch (book.state) {
    case 'NONE':
      return { lines: [`No book is loaded now. ${asSaved}`] };
    case 'NOT_READY':
      return { lines: [`The book is ${book.status === 'RUNNING' ? 'loading' : 'not loaded'} now, so its loans in this segment can't be counted. ${asSaved}`] };
    case 'LOADED': {
      const reloaded = book.loadedAfterSaving ? `The book was loaded again after this finding was saved, with data to ${periodText(book.asOfPeriod)}.` : null;
      const observed = f.monthsOnBook === null ? '' : ` observed for ${f.monthsOnBook} months`;
      const missing = [...(book.targetLoans === 0 ? [f.target] : []), ...(book.baselineLoans === 0 ? [f.baseline] : [])];
      if (missing.length > 0) {
        return {
          warning: { title: 'This segment is not in the book loaded now', text: `The book loaded now has no loans of ${missing.join(' or ')} in this segment${observed}. ${asSaved}` },
          lines: reloaded ? [reloaded] : [],
        };
      }
      const lines = reloaded ? [`${reloaded} ${asSaved}`] : [];
      if (book.targetLoans !== null && book.baselineLoans !== null) {
        lines.push(`This segment has ${n(book.targetLoans)} loans of ${f.target} and ${n(book.baselineLoans)} of ${f.baseline}${observed}.`);
      }
      return { lines };
    }
  }
}

/** What "Save as finding" answers when it doesn't open the finding, or null when it does. */
export function saveAnswer(result: SaveFindingResult): string | null {
  switch (result.outcome) {
    case 'SAVED':
      return null;
    case 'NO_BOOK':
      return 'A finding can be saved once the book is loaded.';
    case 'NOT_SAVED':
      return result.reason;
  }
}
