// "Load the synthetic book": the checks, the run's row in seed_run, and one SEED_CHUNK event per
// cohort quarter. The chunks then run one at a time (src/seed/chunk.ts).

import { cohortsOf, DEFAULT_CONFIG, finishSeedRun, insertSeedRun, newSeedRun, readLatestSeedRun, sqlDateTime, type GeneratorConfig, type SqlRunner } from '@credenza/core';
import type { LoadBookResult } from '../shared/book';

/** A RUNNING run younger than this is still loading; an older one is taken as dead. */
export const RUN_STALE_AFTER_MS = 20 * 60 * 1000;

export interface StartDeps {
  isAdmin: () => Promise<boolean>;
  setupReady: () => Promise<boolean>;
  runner: SqlRunner;
  pushChunks: (runId: string, cohorts: readonly string[]) => Promise<void>;
  now: () => Date;
  newId: () => string;
  log: (line: string) => void;
}

/** `YYYY-MM-DD HH:MM:SS` (UTC) as milliseconds since the epoch. */
export const sqlTimeMs = (text: string): number => Date.parse(`${text.replace(' ', 'T')}Z`);

export async function startLoad(deps: StartDeps, config: GeneratorConfig = DEFAULT_CONFIG): Promise<LoadBookResult> {
  if (!(await deps.isAdmin())) return { started: false, message: 'Only a Jira admin can load the synthetic book.' };
  if (!(await deps.setupReady())) return { started: false, message: 'Credenza is still setting up its tables. Try again when setup is complete.' };

  const latest = await readLatestSeedRun(deps.runner);
  const now = deps.now();
  if (latest?.status === 'RUNNING' && now.getTime() - sqlTimeMs(latest.startedAt) < RUN_STALE_AFTER_MS) {
    return { started: false, message: 'The book is already loading. Wait for it to finish.' };
  }

  const run = newSeedRun(deps.newId(), config, sqlDateTime(now));
  await deps.runner.write(insertSeedRun(run));
  try {
    await deps.pushChunks(run.runId, cohortsOf(config));
  } catch (error) {
    // Nothing was queued, so the run would never finish: end it, and the page offers the button again.
    await deps.runner.write(finishSeedRun(run.runId, 'FAILED', sqlDateTime(deps.now())));
    deps.log(`Could not queue the load ${run.runId}: ${error instanceof Error ? error.message : String(error)}`);
    return { started: false, message: 'Credenza could not queue the load. Try again in a minute.' };
  }
  deps.log(`Load ${run.runId} queued: ${run.chunksTotal} chunks, ${config.loansPerMonth} loans a month`);
  return { started: true };
}
