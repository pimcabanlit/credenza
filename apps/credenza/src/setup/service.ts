// Setup as the resolvers use it: the status both pages show, and the admin's "Run setup again".

import { listTables } from '../db/forge-sql';
import { isJiraAdmin } from '../atlassian/admin';
import { queueSchemaMigration } from '../jobs/queue';
import { readSetupRecord } from './record';
import { canRetryNow, computeSetupStatus, describeError, LATEST_MIGRATION, shouldRequeue } from './status';
import type { RunSetupAgainResult, SetupStatus } from '../shared/setup';

const log = (line: string) => console.log(`[credenza-setup] ${line}`);

/**
 * Where setup stands. Once setup is complete the usual page load reads one KVS entry and no SQL.
 * If setup is unfinished and nothing is queued, it queues the migration itself: Forge sends no
 * upgrade event for a minor version, and the trigger's retries may all have failed.
 */
export async function getSetupStatus(): Promise<SetupStatus> {
  const record = await readSetupRecord();
  let tables: string[] | null = [];
  if (record.schemaVersion !== LATEST_MIGRATION) {
    try {
      tables = await listTables();
    } catch (error) {
      log(`Could not list tables: ${describeError(error)}`);
      tables = null;
    }
  }
  const status = computeSetupStatus(tables, record);
  if (shouldRequeue(status, record, Date.now())) {
    await queueSchemaMigration('PAGE');
    log('Setup unfinished and nothing queued: schema migration queued');
  }
  return status;
}

/**
 * Safe to call again and again: the migration is idempotent, one runs at a time, and a request
 * within a minute of the last queued run is ignored.
 */
export async function runSetupAgain(): Promise<RunSetupAgainResult> {
  if (!(await isJiraAdmin())) return { queued: false, message: 'Only a Jira admin can run setup again.' };
  if (!canRetryNow(await readSetupRecord(), Date.now())) {
    return { queued: false, message: 'Setup was queued less than a minute ago. Wait for it to finish.' };
  }
  await queueSchemaMigration('ADMIN_RETRY');
  log('An admin asked to run setup again: schema migration queued');
  return { queued: true };
}

/** True once a migration run reached this version's last migration. One KVS read, no SQL. */
export async function isSetupReady(): Promise<boolean> {
  return (await readSetupRecord()).schemaVersion === LATEST_MIGRATION;
}
