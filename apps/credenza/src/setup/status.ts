// The rules for where setup stands, apart from Forge so they can be unit tested.

import { MIGRATIONS, TABLES } from '@credenza/core';
import type { SetupStatus } from '../shared/setup';

/** What the KVS setup record holds (src/setup/record.ts). Times are ISO strings. */
export interface SetupRecord {
  /** When a migration job was last pushed to the queue. */
  queuedAt?: string;
  /** When a consumer last started the migration. */
  startedAt?: string;
  /** When a run last finished with every migration applied. */
  finishedAt?: string;
  /** The last migration's name when a run last finished, such as `v009_create_seed_chunk`. */
  schemaVersion?: string;
  /** The last failure, one short line without a stack or Forge context. Cleared on success. */
  lastError?: string;
  /** When lastError happened. A run queued after it means setup is being tried again. */
  failedAt?: string;
}

/** The tables this version of the app creates. */
export const EXPECTED_TABLES: readonly string[] = TABLES;

/** The last migration this version defines: setup is complete once a run has reached it. */
export const LATEST_MIGRATION: string = MIGRATIONS[MIGRATIONS.length - 1]!.name;

/**
 * A migration job runs for at most 15 minutes (the consumer's timeout), so one queued longer ago
 * than this has finished or died. Only then do the pages queue it again.
 */
export const REQUEUE_AFTER_MS = 16 * 60 * 1000;

/** "Run setup again" does nothing if a run was queued less than this long ago. */
export const MANUAL_RETRY_GAP_MS = 60 * 1000;

/**
 * Where setup stands. READY only when a run finished with this version's last migration: tables
 * existing is not enough, because a later version may add a migration. `existingTables` (null when
 * they could not be read) only counts progress.
 */
export function computeSetupStatus(existingTables: readonly string[] | null, record: SetupRecord): SetupStatus {
  const tablesTotal = EXPECTED_TABLES.length;
  if (record.schemaVersion === LATEST_MIGRATION) return { state: 'READY', tablesReady: tablesTotal, tablesTotal };

  const present = new Set(existingTables ?? []);
  const tablesReady = EXPECTED_TABLES.filter((t) => present.has(t)).length;
  // A failure counts only if nothing was queued after it: a newer run means setup is being retried.
  const failed = record.lastError !== undefined && (record.queuedAt === undefined || (record.failedAt ?? '') >= record.queuedAt);
  if (failed) return { state: 'FAILED', tablesReady, tablesTotal, error: record.lastError };
  return { state: 'SETTING_UP', tablesReady, tablesTotal };
}

/**
 * True when setup is unfinished and no run is queued or running. This is how a page sets up a
 * version that adds a migration: Forge sends `avi:forge:upgraded:app` only for a major version.
 */
export function shouldRequeue(status: SetupStatus, record: SetupRecord, nowMs: number): boolean {
  if (status.state !== 'SETTING_UP') return false;
  if (record.queuedAt === undefined) return true;
  return nowMs - Date.parse(record.queuedAt) > REQUEUE_AFTER_MS;
}

export function canRetryNow(record: SetupRecord, nowMs: number): boolean {
  return record.queuedAt === undefined || nowMs - Date.parse(record.queuedAt) > MANUAL_RETRY_GAP_MS;
}

/** One short line for the logs and the admin page; never a stack trace or a Forge context. */
export function describeError(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text.length > 300 ? `${text.slice(0, 297)}...` : text;
}
