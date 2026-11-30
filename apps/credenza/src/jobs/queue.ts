// The app's one background queue. Its consumer (src/jobs/consumer.ts) runs each job for up to 15
// minutes: the schema migration, and the synthetic book's chunks.

import { Queue } from '@forge/events';
import { recordQueued } from '../setup/record';

/** Must match the consumer's `queue` in manifest.yml. */
export const JOBS_QUEUE_KEY = 'credenza-jobs';

export type MigrationReason = 'LIFECYCLE' | 'PAGE' | 'ADMIN_RETRY';

export type JobBody =
  | { type: 'MIGRATE_SCHEMA'; reason: MigrationReason }
  /** One cohort quarter of a load (src/seed/chunk.ts): two short strings, never data. */
  | { type: 'SEED_CHUNK'; runId: string; cohort: string };

/** One schema migration at a time per installation. */
export const SCHEMA_CONCURRENCY = { key: 'credenza-schema', limit: 1 };

/** The book's chunks run one at a time per installation, so loads never interleave. */
export const SEED_CONCURRENCY = { key: 'credenza-seed', limit: 1 };

/** Forge takes at most 50 events in one push. */
export const MAX_EVENTS_PER_PUSH = 50;

const queue = new Queue<JobBody>({ key: JOBS_QUEUE_KEY });

/** Pushes a schema migration job, then records when it was queued. Returns the job's ID. */
export async function queueSchemaMigration(reason: MigrationReason, now: Date = new Date()): Promise<string> {
  const { jobId } = await queue.push({ body: { type: 'MIGRATE_SCHEMA', reason }, concurrency: SCHEMA_CONCURRENCY });
  await recordQueued(now);
  return jobId;
}

/** Pushes one SEED_CHUNK event per cohort quarter of a load. */
export async function queueSeedChunks(runId: string, cohorts: readonly string[]): Promise<void> {
  for (let i = 0; i < cohorts.length; i += MAX_EVENTS_PER_PUSH) {
    await queue.push(
      cohorts.slice(i, i + MAX_EVENTS_PER_PUSH).map((cohort) => ({ body: { type: 'SEED_CHUNK' as const, runId, cohort }, concurrency: SEED_CONCURRENCY })),
    );
  }
}
