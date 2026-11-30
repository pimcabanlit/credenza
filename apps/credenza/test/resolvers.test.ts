import { describe, expect, it, vi } from 'vitest';

const status = { state: 'READY', tablesReady: 9, tablesTotal: 9 } as const;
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
});
