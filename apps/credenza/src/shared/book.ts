// Where the synthetic book stands, as both pages show it, and the admin's "Load the synthetic book".

export type BookState = 'EMPTY' | 'LOADING' | 'DONE' | 'FAILED';

export interface BookStatus {
  state: BookState;
  /** Cohort quarters written so far, and in all. */
  chunksDone: number;
  chunksTotal: number;
  loansWritten: number;
  loansTotal: number;
  /** The data cut-off of the book, such as 202510; null before any load. */
  asOfPeriod: string | null;
  /** UTC, `YYYY-MM-DD HH:MM:SS`. */
  startedAt: string | null;
  finishedAt: string | null;
  /** For FAILED: the quarter that failed and why, in plain words. */
  failedCohort: string | null;
  error: string | null;
  /** On the admin page once the book is loaded: rows in each book table. */
  tableRows?: Record<string, number>;
}

export interface LoadBookResult {
  started: boolean;
  /** Why the load did not start, in plain words. */
  message?: string;
}
