import { describe, expect, it, vi } from 'vitest';

const status = { state: 'READY', tablesReady: 9, tablesTotal: 9 } as const;
// Open to this viewer: access itself is tested in access.test.ts.
vi.mock('../src/access/service', () => ({
  forgeAccess: vi.fn(async () => ({ state: 'OPEN', isAdmin: false })),
  getAccess: vi.fn(async () => ({ state: 'OPEN', isAdmin: false, message: null })),
}));
vi.mock('../src/setup/service', () => ({
  getSetupStatus: vi.fn(async () => status),
  runSetupAgain: vi.fn(async () => ({ queued: true })),
}));

vi.mock('../src/seed/service', () => ({
  getBook: vi.fn(async (options: { withTableRows: boolean }) => ({ state: 'DONE', withTableRows: options.withTableRows })),
  loadBook: vi.fn(async () => ({ started: true })),
}));

vi.mock('../src/investigation/curves', () => ({
  getCurves: vi.fn(async () => ({ state: 'NO_BOOK' })),
  getViewer: vi.fn(async () => ({ isAdmin: false })),
}));

vi.mock('../src/investigation/drilldown', () => ({
  drillDown: vi.fn(async (payload: unknown) => ({ outcome: 'INVALID', reason: JSON.stringify(payload) })),
}));

vi.mock('../src/follow-ups/service', () => ({
  getFollowUpProject: vi.fn(async (accountId: string | null) => ({ state: 'READY', accountId })),
  saveFollowUpProject: vi.fn(async (payload: unknown, accountId: string | null) => ({ ok: false, message: JSON.stringify({ payload, accountId }), saved: null })),
}));

const echo = (name: string) => vi.fn(async (payload: unknown, accountId?: string | null) => ({ ok: false, message: JSON.stringify({ name, payload, accountId }), view: { outcome: 'NOT_FOUND' } }));
vi.mock('../src/investigation/follow-ups', () => ({
  getFollowUps: vi.fn(async (payload: unknown) => ({ outcome: 'NOT_FOUND', payload })),
  proposeFollowUps: echo('propose'),
  approveFollowUp: echo('approve'),
  rejectFollowUp: echo('reject'),
  createFollowUpIssue: echo('create'),
}));

const decide = (name: string) => vi.fn(async (payload: unknown, accountId: string | null) => ({ ok: false, message: JSON.stringify({ name, payload, accountId }), investigation: null }));
vi.mock('../src/investigation/decisions', () => ({
  getActivity: vi.fn(async (payload: unknown) => ({ outcome: 'NOT_FOUND', payload })),
  changeInvestigationStatus: decide('status'),
  changeInvestigationOwner: decide('owner'),
}));

const { adminHandler, handler } = await import('../src/index');

// The manifest's resolver functions are `index.handler` and `index.adminHandler`; these call them
// the way Forge does when a page runs invoke().
describe('resolvers', () => {
  it('answers getStatus on both pages', async () => {
    expect(await handler({ call: { functionKey: 'getStatus', payload: {} }, context: {} })).toEqual(status);
    expect(await adminHandler({ call: { functionKey: 'getStatus', payload: {} }, context: {} })).toEqual(status);
  });

  it("shows a failure's error text on the admin page only", async () => {
    const failed = { state: 'FAILED', tablesReady: 4, tablesTotal: 9, error: 'ForgeSQLAPIError: rate limited' } as const;
    const { getSetupStatus } = await import('../src/setup/service');
    vi.mocked(getSetupStatus).mockResolvedValue(failed);
    expect(await handler({ call: { functionKey: 'getStatus', payload: {} }, context: {} })).toEqual({ state: 'FAILED', tablesReady: 4, tablesTotal: 9 });
    vi.mocked(getSetupStatus).mockResolvedValue(failed);
    expect(await adminHandler({ call: { functionKey: 'getStatus', payload: {} }, context: {} })).toEqual(failed);
  });

  it('offers "Run setup again" on the admin page only', async () => {
    expect(await adminHandler({ call: { functionKey: 'runSetupAgain', payload: {} }, context: {} })).toEqual({ queued: true });
    await expect(handler({ call: { functionKey: 'runSetupAgain', payload: {} }, context: {} })).rejects.toThrow(
      "Resolver has no definition for 'runSetupAgain'.",
    );
  });

  it('reads the book on both pages, with the table counts on the admin page only', async () => {
    expect(await handler({ call: { functionKey: 'getBook', payload: {} }, context: {} })).toEqual({ state: 'DONE', withTableRows: false });
    expect(await adminHandler({ call: { functionKey: 'getBook', payload: {} }, context: {} })).toEqual({ state: 'DONE', withTableRows: true });
  });

  it('offers "Load the synthetic book" on the admin page only', async () => {
    expect(await adminHandler({ call: { functionKey: 'loadBook', payload: {} }, context: {} })).toEqual({ started: true });
    await expect(handler({ call: { functionKey: 'loadBook', payload: {} }, context: {} })).rejects.toThrow("Resolver has no definition for 'loadBook'.");
  });

  it('reads the curves and the viewer on the global page only', async () => {
    expect(await handler({ call: { functionKey: 'getCurves', payload: {} }, context: {} })).toEqual({ state: 'NO_BOOK' });
    expect(await handler({ call: { functionKey: 'getViewer', payload: {} }, context: {} })).toEqual({ isAdmin: false });
    for (const functionKey of ['getCurves', 'getViewer']) {
      await expect(adminHandler({ call: { functionKey, payload: {} }, context: {} })).rejects.toThrow(`Resolver has no definition for '${functionKey}'.`);
    }
  });

  it("passes the drill-down's payload to the server's checks, on the global page only", async () => {
    const payload = { target: '2024', baseline: '2023', monthsOnBook: 12 };
    expect(await handler({ call: { functionKey: 'drillDown', payload }, context: {} })).toEqual({ outcome: 'INVALID', reason: JSON.stringify(payload) });
    await expect(adminHandler({ call: { functionKey: 'drillDown', payload }, context: {} })).rejects.toThrow("Resolver has no definition for 'drillDown'.");
  });

  it("passes the follow-up project's payload and the caller's account to the server's checks, on the admin page only", async () => {
    // The account comes from the platform's principal, never from the page's context or payload.
    const runtime = { principal: { accountId: 'admin-1' } };
    const call = (functionKey: string, payload: unknown, context: object = {}) => adminHandler({ call: { functionKey, payload }, context }, runtime);
    expect(await call('getFollowUpProject', {}, { accountId: 'forged' })).toEqual({ state: 'READY', accountId: 'admin-1' });
    const payload = { projectKey: 'RISK', issueTypeId: '10001', accountId: 'forged' };
    expect(await call('saveFollowUpProject', payload)).toEqual({ ok: false, message: JSON.stringify({ payload, accountId: 'admin-1' }), saved: null });
    expect(await adminHandler({ call: { functionKey: 'getFollowUpProject', payload: {} }, context: {} })).toEqual({ state: 'READY', accountId: null });
    for (const functionKey of ['getFollowUpProject', 'saveFollowUpProject']) {
      await expect(handler({ call: { functionKey, payload }, context: {} }, runtime)).rejects.toThrow(`Resolver has no definition for '${functionKey}'.`);
    }
  });

  it("passes a finding's follow-ups and the caller's account to the server's checks, on the global page only", async () => {
    const runtime = { principal: { accountId: 'user-1' } };
    const call = (functionKey: string, payload: unknown) => handler({ call: { functionKey, payload }, context: { accountId: 'forged' } }, runtime);
    expect(await call('getFollowUps', { findingId: 'f' })).toEqual({ outcome: 'NOT_FOUND', payload: { findingId: 'f' } });
    const payload = { actionId: 'a', title: 't', description: 'd', accountId: 'forged' };
    for (const [functionKey, name] of [
      ['proposeFollowUps', 'propose'],
      ['approveFollowUp', 'approve'],
      ['rejectFollowUp', 'reject'],
      ['createFollowUpIssue', 'create'],
    ] as const) {
      expect(await call(functionKey, payload)).toEqual({ ok: false, message: JSON.stringify({ name, payload, accountId: 'user-1' }), view: { outcome: 'NOT_FOUND' } });
      await expect(adminHandler({ call: { functionKey, payload }, context: {} }, runtime)).rejects.toThrow(`Resolver has no definition for '${functionKey}'.`);
    }
  });

  it("passes an investigation's decision and the caller's account to the server's checks, on the global page only", async () => {
    const runtime = { principal: { accountId: 'manager-1' } };
    const call = (functionKey: string, payload: unknown) => handler({ call: { functionKey, payload }, context: { accountId: 'forged' } }, runtime);
    // Whatever the page adds (an account, evidence, a time) reaches the server's checks as payload only: who decides is the platform's.
    const payload = { findingId: 'f', to: 'CONFIRMED', reason: 'r', accountId: 'forged', evidence: { pages: ['1'] } };
    for (const [functionKey, name] of [
      ['changeInvestigationStatus', 'status'],
      ['changeInvestigationOwner', 'owner'],
    ] as const) {
      expect(await call(functionKey, payload)).toEqual({ ok: false, message: JSON.stringify({ name, payload, accountId: 'manager-1' }), investigation: null });
      await expect(adminHandler({ call: { functionKey, payload }, context: {} }, runtime)).rejects.toThrow(`Resolver has no definition for '${functionKey}'.`);
    }
  });
});
