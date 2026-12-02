import { beforeEach, describe, expect, it, vi } from 'vitest';

// The service, with Forge's KVS, SQL, queue and the admin check replaced.
const mocks = vi.hoisted(() => ({
  isJiraAdmin: vi.fn<() => Promise<boolean>>(),
  readSetupRecord: vi.fn(),
  queueSchemaMigration: vi.fn(async () => 'job-1'),
  listTables: vi.fn(async () => [] as string[]),
}));
vi.mock('../src/atlassian/admin', () => ({ isJiraAdmin: mocks.isJiraAdmin }));
vi.mock('../src/setup/record', () => ({ readSetupRecord: mocks.readSetupRecord }));
vi.mock('../src/jobs/queue', () => ({ queueSchemaMigration: mocks.queueSchemaMigration }));
vi.mock('../src/db/forge-sql', () => ({ listTables: mocks.listTables }));

const { getSetupStatus, runSetupAgain } = await import('../src/setup/service');
const { LATEST_MIGRATION } = await import('../src/setup/status');

describe('the setup service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it('refuses "Run setup again" for anyone who is not a Jira admin, and queues nothing', async () => {
    mocks.isJiraAdmin.mockResolvedValue(false);
    mocks.readSetupRecord.mockResolvedValue({});
    expect(await runSetupAgain()).toEqual({ queued: false, message: 'Only a Jira admin can run setup again.' });
    expect(mocks.queueSchemaMigration).not.toHaveBeenCalled();
  });

  it('queues setup for an admin, but not twice in a minute', async () => {
    mocks.isJiraAdmin.mockResolvedValue(true);
    mocks.readSetupRecord.mockResolvedValue({});
    expect(await runSetupAgain()).toEqual({ queued: true });
    expect(mocks.queueSchemaMigration).toHaveBeenCalledWith('ADMIN_RETRY');

    mocks.queueSchemaMigration.mockClear();
    mocks.readSetupRecord.mockResolvedValue({ queuedAt: new Date(Date.now() - 10_000).toISOString() });
    expect((await runSetupAgain()).queued).toBe(false);
    expect(mocks.queueSchemaMigration).not.toHaveBeenCalled();
  });

  it('reads no SQL once setup is complete', async () => {
    mocks.readSetupRecord.mockResolvedValue({ schemaVersion: LATEST_MIGRATION });
    expect((await getSetupStatus()).state).toBe('READY');
    expect(mocks.listTables).not.toHaveBeenCalled();
    expect(mocks.queueSchemaMigration).not.toHaveBeenCalled();
  });

  it('queues a missing migration itself, as after a minor version that adds a table', async () => {
    mocks.readSetupRecord.mockResolvedValue({ schemaVersion: 'v008_create_seed_run', queuedAt: '2026-11-01T00:00:00.000Z' });
    mocks.listTables.mockResolvedValue(['seed_run']);
    expect(await getSetupStatus()).toEqual({ state: 'SETTING_UP', tablesReady: 1, tablesTotal: 10 });
    expect(mocks.queueSchemaMigration).toHaveBeenCalledWith('PAGE');
  });

  it('still answers when the tables cannot be listed', async () => {
    mocks.readSetupRecord.mockResolvedValue({ queuedAt: new Date().toISOString() });
    mocks.listTables.mockRejectedValue(new Error('SQL not provisioned yet'));
    expect(await getSetupStatus()).toEqual({ state: 'SETTING_UP', tablesReady: 0, tablesTotal: 10 });
    expect(mocks.queueSchemaMigration).not.toHaveBeenCalled();
  });
});
