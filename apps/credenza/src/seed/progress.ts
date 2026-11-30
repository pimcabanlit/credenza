// The latest load as the pages show it.

import { cohortMonths, cohortsOf, DATA_TABLES, readLatestSeedRun, readSeedProgress, runConfig, type SeedProgress, type SeedRun, type SqlRunner } from '@credenza/core';
import type { BookStatus } from '../shared/book';

/** Loans a run books in all: every month of its window, `loansPerMonth` each. */
export function loansTotal(run: SeedRun): number {
  const config = runConfig(run);
  return cohortsOf(config).reduce((n, cohort) => n + cohortMonths(config, cohort).length, 0) * config.loansPerMonth;
}

export const EMPTY_BOOK: BookStatus = {
  state: 'EMPTY',
  chunksDone: 0,
  chunksTotal: 0,
  loansWritten: 0,
  loansTotal: 0,
  asOfPeriod: null,
  startedAt: null,
  finishedAt: null,
  failedCohort: null,
  error: null,
};

/** A run and its chunks as a BookStatus; null (no run yet) is EMPTY. */
export function bookStatus(progress: SeedProgress | null): BookStatus {
  if (!progress) return EMPTY_BOOK;
  const { run } = progress;
  const state = run.status === 'DONE' ? 'DONE' : run.status === 'FAILED' || progress.failed ? 'FAILED' : 'LOADING';
  return {
    state,
    chunksDone: progress.chunksDone,
    chunksTotal: run.chunksTotal,
    loansWritten: progress.loansWritten,
    loansTotal: loansTotal(run),
    asOfPeriod: run.asOfPeriod,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    failedCohort: progress.failed?.cohort ?? null,
    error: progress.failed?.error ?? (run.status === 'FAILED' ? 'The load could not be queued.' : null),
  };
}

export async function readBook(runner: SqlRunner): Promise<BookStatus> {
  const run = await readLatestSeedRun(runner);
  return bookStatus(run ? await readSeedProgress(runner, run) : null);
}

/** Rows in each book table. Table names come from core's DATA_TABLES, never from input. */
export async function tableRows(runner: SqlRunner): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of DATA_TABLES) {
    const [row] = await runner.read<{ n: number | string }>({ query: `SELECT COUNT(*) AS n FROM ${table}`, params: [] });
    out[table] = Number(row?.n ?? 0);
  }
  return out;
}
