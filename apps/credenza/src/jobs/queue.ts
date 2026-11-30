// The app's one background queue. Its consumer (src/jobs/consumer.ts) runs each job for up to 15
// minutes. Task 6 adds the seed's SEED_CHUNK job.

import { Queue } from '@forge/events';
import { recordQueued } from '../setup/record';

/** Must match the consumer's `queue` in manifest.yml. */
export const JOBS_QUEUE_KEY = 'credenza-jobs';

export type MigrationReason = 'LIFECYCLE' | 'PAGE' | 'ADMIN_RETRY';

export type JobBody = { type: 'MIGRATE_SCHEMA'; reason: MigrationReason };

/** One schema migration at a time per installation. */
export const SCHEMA_CONCURRENCY = { key: 'credenza-schema', limit: 1 };

const queue = new Queue<JobBody>({ key: JOBS_QUEUE_KEY });

/** Pushes a schema migration job, then records when it was queued. Returns the job's ID. */
export async function queueSchemaMigration(reason: MigrationReason, now: Date = new Date()): Promise<string> {
  const { jobId } = await queue.push({ body: { type: 'MIGRATE_SCHEMA', reason }, concurrency: SCHEMA_CONCURRENCY });
  await recordQueued(now);
  return jobId;
}
