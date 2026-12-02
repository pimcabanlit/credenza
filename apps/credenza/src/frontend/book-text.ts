// What the pages say about the synthetic book, apart from UI Kit so it can be unit tested.

import type { BookStatus } from '../shared/book';
import type { Audience } from './setup-text';

export interface BookMessage {
  appearance: 'information' | 'success' | 'error';
  title: string;
  lines: string[];
}

const n = (x: number) => x.toLocaleString('en-US');

/** `202510` as `October 2025`. */
export function periodText(period: string): string {
  const month = Number(period.slice(4, 6));
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return month >= 1 && month <= 12 ? `${names[month - 1]} ${period.slice(0, 4)}` : period;
}

/**
 * A time the server wrote in UTC (`2026-11-30 05:45:07`) as people read it, in the viewer's time zone
 * unless one is given: `Nov 30, 2026, 1:45 PM` in Manila. Anything else is returned as it came.
 */
export function whenText(utc: string, timeZone?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(utc);
  if (!m) return utc;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])));
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone }).format(date);
}

export const progressLine = (b: BookStatus) => `${b.chunksDone} of ${b.chunksTotal} quarters, ${n(b.loansWritten)} of ${n(b.loansTotal)} loans`;

export function bookMessage(book: BookStatus, audience: Audience, timeZone?: string): BookMessage {
  switch (book.state) {
    case 'EMPTY':
      return {
        appearance: 'information',
        title: 'No book is loaded yet',
        lines: [
          audience === 'admin'
            ? 'Load the synthetic book: 67,500 made-up loans in 15 quarters, about 11 MiB. It takes a few minutes.'
            : 'A Jira admin can load it from Jira settings > Apps > Credenza admin.',
        ],
      };
    case 'LOADING':
      return { appearance: 'information', title: 'Loading the synthetic book', lines: [`${progressLine(book)}. This page updates by itself.`] };
    case 'DONE':
      return {
        appearance: 'success',
        title: 'The synthetic book is loaded',
        lines: [
          `${n(book.loansWritten)} loans in ${book.chunksTotal} quarters, with data to ${periodText(book.asOfPeriod ?? '')}.`,
          ...(book.finishedAt ? [`Loaded ${whenText(book.finishedAt, timeZone)}.`] : []),
        ],
      };
    default:
      return {
        appearance: 'error',
        title: 'The book did not load',
        lines: [
          book.failedCohort
            ? `Loading ${book.failedCohort} failed: ${book.error ?? 'something went wrong'}.`
            : (book.error ?? 'The load stopped.'),
          audience === 'admin' ? 'Load the book again; it replaces what was written.' : 'A Jira admin can load it again from Credenza admin.',
        ],
      };
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A day, `2026-12-09`, as `Dec 9, 2026`: a date with no time of day, so no time zone to convert. */
export function dayText(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${d}, ${y}`;
}
