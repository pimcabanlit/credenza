// The setup record: two small Forge KVS entries that say when the schema migration was last queued,
// started and finished, and the last error. Forge SQL can't hold this, because the tables it
// describes may not exist yet. Modelled on Qorren's src/setup/record.ts, which runs on the same site.
//
// KVS has no transactions, so the record is split by writer: the lifecycle trigger and the
// resolvers only write the queue entry, and only the consumer (one migration at a time) writes the
// run entry. Neither can overwrite what the other wrote.

import { kvs } from '@forge/kvs';
import type { SetupRecord } from './status';

type QueueEntry = Pick<SetupRecord, 'queuedAt'>;
type RunEntry = Omit<SetupRecord, 'queuedAt'>;

const QUEUE_KEY = 'credenza:setup:queue';
const RUN_KEY = 'credenza:setup:run';

export async function readSetupRecord(): Promise<SetupRecord> {
  const [queued, run] = await Promise.all([kvs.get<QueueEntry>(QUEUE_KEY), kvs.get<RunEntry>(RUN_KEY)]);
  return { ...(run ?? {}), ...(queued ?? {}) };
}

/** Written by whoever pushes a migration job. */
export async function recordQueued(at: Date): Promise<void> {
  await kvs.set<QueueEntry>(QUEUE_KEY, { queuedAt: at.toISOString() });
}

/** Written only by the consumer. Merges `changes` into the run entry; undefined removes a field. */
export async function updateRunRecord(changes: RunEntry): Promise<void> {
  const merged: RunEntry = { ...((await kvs.get<RunEntry>(RUN_KEY)) ?? {}), ...changes };
  for (const key of Object.keys(merged) as (keyof RunEntry)[]) {
    if (merged[key] === undefined) delete merged[key];
  }
  await kvs.set<RunEntry>(RUN_KEY, merged);
}
