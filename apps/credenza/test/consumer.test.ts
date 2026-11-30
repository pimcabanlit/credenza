import { describe, expect, it, vi } from 'vitest';
import { InvocationErrorCode, type AsyncEvent } from '@forge/events';
import { handler, MAX_EVENT_RETRIES, migrateSchema, MIGRATION_BUDGET_MS, RETRY_DELAY_MS, type MigrationDeps } from '../src/jobs/consumer';
import type { JobBody } from '../src/jobs/queue';
import { LATEST_MIGRATION, type SetupRecord } from '../src/setup/status';

const event = (retryCount?: number): AsyncEvent<JobBody> => ({
  queueName: 'credenza-jobs',
  jobId: 'job-1',
  eventId: 'event-1',
  body: { type: 'MIGRATE_SCHEMA', reason: 'LIFECYCLE' },
  ...(retryCount === undefined ? {} : { retryContext: { retryCount, retryReason: 'FUNCTION_RETRY_REQUEST', retryData: null } }),
});

/** A clock that moves only when the job sleeps, and a runner that answers from `answers` in turn. */
function fakes(answers: (string[] | Error)[]) {
  let now = Date.parse('2026-12-01T09:00:00Z');
  const updates: Omit<SetupRecord, 'queuedAt'>[] = [];
  const lines: string[] = [];
  const run = vi.fn(async () => {
    const next = answers.shift();
    if (!next) throw new Error('no more answers');
    if (next instanceof Error) throw next;
    return next;
  });
  const deps: MigrationDeps = {
    runner: () => ({ run }),
    updateRun: async (changes) => {
      updates.push(changes);
    },
    now: () => new Date(now),
    sleep: async (ms) => {
      now += ms;
    },
    log: (line) => lines.push(line),
  };
  return { deps, updates, lines, run };
}

describe('the schema migration job', () => {
  it('records the last migration when every one is applied', async () => {
    const { deps, updates } = fakes([['v001_create_loan_origination', 'v002_create_loan_outcome']]);
    expect(await migrateSchema(event(), deps)).toBeUndefined();
    expect(updates[0]).toEqual({ startedAt: '2026-12-01T09:00:00.000Z' });
    expect(updates[1]).toEqual({ finishedAt: '2026-12-01T09:00:00.000Z', schemaVersion: LATEST_MIGRATION, lastError: undefined, failedAt: undefined });
  });

  it('applies nothing on a second run, and still records that setup is complete', async () => {
    const { deps, updates, lines } = fakes([[]]);
    await migrateSchema(event(), deps);
    expect(updates.at(-1)).toMatchObject({ schemaVersion: LATEST_MIGRATION });
    expect(lines.join('\n')).toContain('nothing to apply');
  });

  it('retries in the same invocation every 20 seconds while the DDL limit catches up', async () => {
    const { deps, updates, run } = fakes([new Error('rate limited'), new Error('rate limited'), ['v009_create_seed_chunk']]);
    await migrateSchema(event(), deps);
    expect(run).toHaveBeenCalledTimes(3);
    expect(updates.at(-1)).toMatchObject({ schemaVersion: LATEST_MIGRATION, finishedAt: new Date(Date.parse('2026-12-01T09:00:00Z') + 2 * RETRY_DELAY_MS).toISOString() });
  });

  it('asks the platform to retry once its 11 minutes are used, then records the error after the last retry', async () => {
    const attempts = Math.ceil(MIGRATION_BUDGET_MS / RETRY_DELAY_MS) + 1;
    const failing = () => Array.from({ length: attempts }, () => new Error('rate limited'));

    const first = fakes(failing());
    const retry = await migrateSchema(event(), first.deps);
    // InvocationError's constructor returns the plain object the platform reads.
    expect(retry).toEqual({ _retry: true, retryOptions: { retryAfter: 60, retryReason: InvocationErrorCode.FUNCTION_RETRY_REQUEST } });
    expect(first.updates.some((u) => 'lastError' in u)).toBe(false);

    const last = fakes(failing());
    expect(await migrateSchema(event(MAX_EVENT_RETRIES), last.deps)).toBeUndefined();
    expect(last.updates.at(-1)).toEqual({ lastError: 'Error: rate limited', failedAt: expect.any(String) });
  });

  it('drops a job of a type it does not know', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const unknown = { ...event(), body: { type: 'SOMETHING_NEW' } } as unknown as AsyncEvent<JobBody>;
    expect(await handler(unknown)).toBeUndefined();
    expect(log).toHaveBeenCalledWith('[credenza-jobs] Dropped a job of unknown type "SOMETHING_NEW"');
    log.mockRestore();
  });
});
