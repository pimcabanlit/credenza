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

export const progressLine = (b: BookStatus) => `${b.chunksDone} of ${b.chunksTotal} quarters, ${n(b.loansWritten)} of ${n(b.loansTotal)} loans`;

export function bookMessage(book: BookStatus, audience: Audience): BookMessage {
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
          ...(book.finishedAt ? [`Finished ${book.finishedAt} UTC.`] : []),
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
