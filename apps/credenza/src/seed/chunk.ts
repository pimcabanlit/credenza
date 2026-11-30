// One SEED_CHUNK event: one cohort quarter of the book, written by @credenza/core's writeChunk.
// Chunks run one at a time (concurrency key credenza-seed, limit 1), so they stay far inside Forge
// SQL's 150 statements a second, and each is safe to run twice.

import { InvocationError, InvocationErrorCode, type AsyncEvent } from '@forge/events';
import { finishRunIfComplete, finishSeedRun, readLatestSeedRun, recordSeedChunk, runConfig, sqlDateTime, writeChunk, type SqlRunner } from '@credenza/core';
import type { JobBody } from '../jobs/queue';
import { plainSeedError } from './errors';

/** A chunk that throws is retried by the platform this many times, then marked FAILED. */
export const MAX_CHUNK_RETRIES = 2;
export const CHUNK_RETRY_AFTER_SECONDS = 30;

export type SeedChunkBody = Extract<JobBody, { type: 'SEED_CHUNK' }>;

export interface ChunkDeps {
  runner: SqlRunner;
  now: () => Date;
  log: (line: string) => void;
}

export async function runSeedChunk(event: AsyncEvent<JobBody>, body: SeedChunkBody, deps: ChunkDeps): Promise<InvocationError | void> {
  const retryCount = event.retryContext?.retryCount ?? 0;
  const { runId, cohort } = body;

  // Only the latest run, while it runs: an older run's event (a retry, or one delivered late) must not
  // write over a newer book, and once a chunk has failed the rest are skipped.
  const run = await readLatestSeedRun(deps.runner);
  if (!run || run.runId !== runId || run.status !== 'RUNNING') {
    deps.log(`Chunk ${cohort} of ${runId} skipped: the run is ${!run || run.runId !== runId ? 'no longer the latest' : run.status}`);
    return;
  }

  const started = deps.now().getTime();
  try {
    const counts = await writeChunk(deps.runner, runConfig(run), cohort);
    await deps.runner.write(recordSeedChunk(runId, { cohort, status: 'DONE', loans: counts.loan_origination, error: null, finishedAt: sqlDateTime(deps.now()) }));
    deps.log(`Chunk ${cohort} of ${runId} written in ${deps.now().getTime() - started} ms: ${Object.entries(counts).map(([t, n]) => `${t} ${n}`).join(', ')}`);
    if (await finishRunIfComplete(deps.runner, run, sqlDateTime(deps.now()))) deps.log(`Load ${runId} is done`);
  } catch (error) {
    deps.log(`Chunk ${cohort} of ${runId} failed (retry ${retryCount}): ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`);
    if (retryCount < MAX_CHUNK_RETRIES) {
      return new InvocationError({ retryAfter: CHUNK_RETRY_AFTER_SECONDS, retryReason: InvocationErrorCode.FUNCTION_RETRY_REQUEST });
    }
    const at = sqlDateTime(deps.now());
    await deps.runner.write(recordSeedChunk(runId, { cohort, status: 'FAILED', loans: 0, error: plainSeedError(error), finishedAt: at }));
    await deps.runner.write(finishSeedRun(runId, 'FAILED', at));
  }
}
