// The queue consumer: runs the jobs pushed to credenza-jobs, one invocation per event, for up to
// 15 minutes each (`timeoutSeconds: 900` in manifest.yml).

import { InvocationError, InvocationErrorCode, type AsyncEvent } from '@forge/events';
import { updateRunRecord } from '../setup/record';
import { applyMigrations, schemaRunner, type RunnerLike } from '../setup/migrate';
import { describeError, LATEST_MIGRATION, type SetupRecord } from '../setup/status';
import { forgeSql } from '../db/forge-sql';
import { runSeedChunk } from '../seed/chunk';
import type { JobBody } from './queue';

/**
 * Stop retrying inside one invocation well before the 900-second timeout: the last attempt may
 * still apply up to 25 statements (a minute or more of DDL) after the deadline check.
 */
export const MIGRATION_BUDGET_MS = 11 * 60 * 1000;
/** Long enough for the one-minute DDL rate-limit window to move on. */
export const RETRY_DELAY_MS = 20 * 1000;
/** After this many platform retries of the same event, give up and show the failure. */
export const MAX_EVENT_RETRIES = 3;
export const EVENT_RETRY_AFTER_SECONDS = 60;

/** What the migration job uses, so a test can pass fakes. */
export interface MigrationDeps {
  runner: () => RunnerLike;
  updateRun: (changes: Omit<SetupRecord, 'queuedAt'>) => Promise<void>;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  log: (line: string) => void;
}

const log = (line: string) => console.log(`[credenza-jobs] ${line}`);

const forgeDeps: MigrationDeps = {
  runner: schemaRunner,
  updateRun: updateRunRecord,
  now: () => new Date(),
  sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  log,
};

export async function handler(event: AsyncEvent<JobBody>): Promise<InvocationError | void> {
  const body = event.body;
  switch (body.type) {
    case 'MIGRATE_SCHEMA':
      return migrateSchema(event, forgeDeps);
    case 'SEED_CHUNK':
      return runSeedChunk(event, body, { runner: forgeSql, now: forgeDeps.now, log: (line) => console.log(`[credenza-seed] ${line}`) });
    default:
      // A type this version does not know (pushed by a newer version just before a rollback, say).
      // Retrying would not help, so it is logged and dropped.
      log(`Dropped a job of unknown type ${JSON.stringify((body as { type?: unknown }).type)}`);
  }
}

export async function migrateSchema(event: AsyncEvent<JobBody>, deps: MigrationDeps): Promise<InvocationError | void> {
  const retryCount = event.retryContext?.retryCount ?? 0;
  const reason = event.body.type === 'MIGRATE_SCHEMA' ? event.body.reason : 'unknown';
  deps.log(`Schema migration started (reason ${reason}, retry ${retryCount})`);
  try {
    // Inside the try, so a KVS failure is retried like any other.
    await deps.updateRun({ startedAt: deps.now().toISOString() });
    const applied = await applyMigrations(deps.runner(), {
      deadlineMs: deps.now().getTime() + MIGRATION_BUDGET_MS,
      retryDelayMs: RETRY_DELAY_MS,
      now: () => deps.now().getTime(),
      sleep: deps.sleep,
      log: deps.log,
    });
    deps.log(`Schema is at ${LATEST_MIGRATION}${applied.length ? `; applied ${applied.join(', ')}` : '; nothing to apply'}`);
    await deps.updateRun({ finishedAt: deps.now().toISOString(), schemaVersion: LATEST_MIGRATION, lastError: undefined, failedAt: undefined });
  } catch (error) {
    const message = describeError(error);
    if (retryCount < MAX_EVENT_RETRIES) {
      deps.log(`Schema migration will be retried by the platform: ${message}`);
      return new InvocationError({ retryAfter: EVENT_RETRY_AFTER_SECONDS, retryReason: InvocationErrorCode.FUNCTION_RETRY_REQUEST });
    }
    // Out of retries: record the failure, so the pages show it and an admin can run setup again.
    deps.log(`Schema migration failed for good: ${message}`);
    await deps.updateRun({ lastError: message, failedAt: deps.now().toISOString() });
  }
}
