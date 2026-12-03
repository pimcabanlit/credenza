import { describe, expect, it } from 'vitest';
import { MIGRATIONS, TABLES } from '@credenza/core';
import {
  canRetryNow,
  computeSetupStatus,
  describeError,
  EXPECTED_TABLES,
  LATEST_MIGRATION,
  MANUAL_RETRY_GAP_MS,
  REQUEUE_AFTER_MS,
  shouldRequeue,
} from '../src/setup/status';
import { setupMessage } from '../src/frontend/setup-text';

const at = (iso: string) => Date.parse(iso);

describe('setup status', () => {
  it("expects core's tables and its last migration", () => {
    expect(EXPECTED_TABLES).toEqual(TABLES);
    expect(EXPECTED_TABLES).toHaveLength(12);
    expect(LATEST_MIGRATION).toBe(MIGRATIONS.at(-1)!.name);
    expect(LATEST_MIGRATION).toBe('v015_create_portfolio_segment_month_agg');
  });

  it('is READY only when a run finished at the last migration, whatever tables exist', () => {
    expect(computeSetupStatus([], { schemaVersion: LATEST_MIGRATION })).toEqual({ state: 'READY', tablesReady: 12, tablesTotal: 12 });
    // Every table exists, but the recorded run is from a version with fewer migrations.
    expect(computeSetupStatus([...TABLES], { schemaVersion: 'v008_create_seed_run' })).toEqual({ state: 'SETTING_UP', tablesReady: 12, tablesTotal: 12 });
  });

  it('counts only the tables this version expects', () => {
    expect(computeSetupStatus(['loan_origination', 'loan_outcome', 'something_else'], {})).toEqual({ state: 'SETTING_UP', tablesReady: 2, tablesTotal: 12 });
    expect(computeSetupStatus(null, {})).toEqual({ state: 'SETTING_UP', tablesReady: 0, tablesTotal: 12 });
  });

  it('is FAILED until a run is queued after the failure', () => {
    const failed = { lastError: 'ForgeSQLAPIError: rate limited', failedAt: '2026-12-01T09:10:00.000Z', queuedAt: '2026-12-01T09:00:00.000Z' };
    expect(computeSetupStatus(['seed_run'], failed)).toEqual({ state: 'FAILED', tablesReady: 1, tablesTotal: 12, error: failed.lastError });
    expect(computeSetupStatus(['seed_run'], { ...failed, queuedAt: '2026-12-01T09:11:00.000Z' }).state).toBe('SETTING_UP');
  });

  it('queues a migration again only when setup is unfinished and nothing was queued in 16 minutes', () => {
    const settingUp = computeSetupStatus([], {});
    const now = at('2026-12-01T10:00:00Z');
    expect(shouldRequeue(settingUp, {}, now)).toBe(true);
    expect(shouldRequeue(settingUp, { queuedAt: new Date(now - REQUEUE_AFTER_MS + 1000).toISOString() }, now)).toBe(false);
    expect(shouldRequeue(settingUp, { queuedAt: new Date(now - REQUEUE_AFTER_MS - 1000).toISOString() }, now)).toBe(true);
    expect(shouldRequeue({ state: 'READY', tablesReady: 12, tablesTotal: 12 }, {}, now)).toBe(false);
    expect(shouldRequeue({ state: 'FAILED', tablesReady: 0, tablesTotal: 12 }, {}, now)).toBe(false);
  });

  it('lets an admin run setup again at most once a minute', () => {
    const now = at('2026-12-01T10:00:00Z');
    expect(canRetryNow({}, now)).toBe(true);
    expect(canRetryNow({ queuedAt: new Date(now - MANUAL_RETRY_GAP_MS + 1000).toISOString() }, now)).toBe(false);
    expect(canRetryNow({ queuedAt: new Date(now - MANUAL_RETRY_GAP_MS - 1000).toISOString() }, now)).toBe(true);
  });

  it('describes an error in one short line', () => {
    expect(describeError(new TypeError('bad'))).toBe('TypeError: bad');
    expect(describeError('plain')).toBe('plain');
    expect(describeError(new Error('x'.repeat(400)))).toHaveLength(300);
  });
});

describe("the pages' setup message", () => {
  it('says how far setup has got, and who can run it again', () => {
    expect(setupMessage({ state: 'SETTING_UP', tablesReady: 3, tablesTotal: 12 }, 'page').body).toContain('3 of 12 tables');
    expect(setupMessage({ state: 'READY', tablesReady: 12, tablesTotal: 12 }, 'page')).toMatchObject({ appearance: 'success', title: 'Credenza is set up' });
    const failed = { state: 'FAILED', tablesReady: 4, tablesTotal: 12 } as const;
    expect(setupMessage(failed, 'page').body).toContain('Jira settings > Apps > Credenza admin');
    expect(setupMessage(failed, 'admin').body).toContain('Run setup again below');
    expect(setupMessage(failed, 'admin').appearance).toBe('error');
  });
});
