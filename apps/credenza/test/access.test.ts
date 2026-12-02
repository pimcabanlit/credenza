// Who may open Credenza (D4; Phase 6, task 7): Jira's Browse projects in the follow-up project, asked as the
// viewer, or Administer Jira. Every global-page resolver but getAccess is refused without it; the agent's
// actions are tried in rovo.test.ts ("access").

import { describe, expect, it, vi } from 'vitest';
import type { Route } from '@forge/api';
import { ACCESS_TEXT, checkAccess, NoAccessError, requireAccess } from '../src/access/access';
import type { JiraResponse } from '../src/atlassian/admin';
import type { Access } from '../src/shared/access';
import type { FollowUpProject } from '../src/shared/follow-ups';

const PROJECT: FollowUpProject = { projectId: '10001', projectKey: 'LEO', projectName: 'Legal Team', issueTypeId: '10002', issueTypeName: 'Task', savedBy: 'acc-admin', savedAt: '2026-12-01T00:00:00.000Z' };

/** Jira's mypermissions as the viewer: the keys they have, and each path asked. */
function jira(have: string[], answer: Partial<JiraResponse> = {}) {
  const paths: string[] = [];
  const request = async (path: Route): Promise<JiraResponse> => {
    paths.push(path.value);
    const asked = new URL(`https://x${path.value}`).searchParams.get('permissions')!.split(',');
    return { ok: true, status: 200, json: async () => ({ permissions: Object.fromEntries(asked.map((k) => [k, { havePermission: have.includes(k) }])) }), ...answer };
  };
  return { request, paths };
}

describe('Access', () => {
  it('opens to someone who can browse the follow-up project, asked about that project only', async () => {
    const j = jira(['BROWSE_PROJECTS']);
    expect(await checkAccess({ request: j.request, project: async () => PROJECT })).toEqual({ state: 'OPEN', isAdmin: false });
    expect(j.paths).toEqual(['/rest/api/3/mypermissions?projectId=10001&permissions=BROWSE_PROJECTS%2CADMINISTER']);
  });

  it('opens to a Jira admin, with or without a follow-up project', async () => {
    expect(await checkAccess({ request: jira(['ADMINISTER']).request, project: async () => PROJECT })).toEqual({ state: 'OPEN', isAdmin: true });
    const j = jira(['ADMINISTER']);
    expect(await checkAccess({ request: j.request, project: async () => null })).toEqual({ state: 'OPEN', isAdmin: true });
    expect(j.paths).toEqual(['/rest/api/3/mypermissions?permissions=ADMINISTER']);
  });

  it('refuses someone who can only do other things in the project, or anyone else before a project is picked', async () => {
    expect(await checkAccess({ request: jira(['CREATE_ISSUES']).request, project: async () => PROJECT })).toEqual({ state: 'DENIED', isAdmin: false });
    expect(await checkAccess({ request: jira([]).request, project: async () => PROJECT })).toEqual({ state: 'DENIED', isAdmin: false });
    // Browse projects means nothing without a project to ask about.
    expect(await checkAccess({ request: jira(['BROWSE_PROJECTS']).request, project: async () => null })).toEqual({ state: 'NO_PROJECT', isAdmin: false });
  });

  it('fails closed when Jira or the store fails, or answers something else, and passes a consent error on', async () => {
    const refused = { state: 'UNCHECKED', isAdmin: false };
    expect(await checkAccess({ request: jira(['BROWSE_PROJECTS'], { ok: false, status: 500 }).request, project: async () => PROJECT })).toEqual(refused);
    expect(await checkAccess({ request: jira([], { json: async () => null }).request, project: async () => PROJECT })).toEqual({ state: 'DENIED', isAdmin: false });
    expect(await checkAccess({ request: jira([], { json: async () => ({ permissions: { BROWSE_PROJECTS: { havePermission: 'true' } } }) }).request, project: async () => PROJECT })).toEqual({ state: 'DENIED', isAdmin: false });
    expect(await checkAccess({ request: async () => Promise.reject(new Error('network')), project: async () => PROJECT })).toEqual(refused);
    expect(await checkAccess({ request: jira(['BROWSE_PROJECTS']).request, project: async () => Promise.reject(new Error('kvs')) })).toEqual(refused);
    const consent = Object.assign(new Error('needs consent'), { name: 'NeedsAuthenticationError' });
    await expect(checkAccess({ request: async () => Promise.reject(consent), project: async () => PROJECT })).rejects.toBe(consent);
  });

  it('still lets a Jira admin in when Jira won\'t answer about the project, as when it was deleted', async () => {
    const gone = (admin: boolean, status = 404) => async (path: Route): Promise<JiraResponse> =>
      path.value.includes('projectId=')
        ? { ok: false, status, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ permissions: { ADMINISTER: { havePermission: admin } } }) };
    expect(await checkAccess({ request: gone(true), project: async () => PROJECT })).toEqual({ state: 'OPEN', isAdmin: true });
    expect(await checkAccess({ request: gone(false), project: async () => PROJECT })).toEqual({ state: 'DENIED', isAdmin: false });
    expect(await checkAccess({ request: gone(false, 500), project: async () => PROJECT })).toEqual({ state: 'UNCHECKED', isAdmin: false });
  });

  it('never asks about a project id that is not a number', async () => {
    const j = jira(['BROWSE_PROJECTS']);
    expect(await checkAccess({ request: j.request, project: async () => ({ ...PROJECT, projectId: '1&permissions=ADMINISTER' }) })).toEqual({ state: 'NO_PROJECT', isAdmin: false });
    expect(j.paths).toEqual(['/rest/api/3/mypermissions?permissions=ADMINISTER']);
  });

  it('lets a guarded call through only when open, and says why in one sentence otherwise', async () => {
    const open: Access = { state: 'OPEN', isAdmin: false };
    expect(await requireAccess(async () => open)).toBe(open);
    for (const state of ['NO_PROJECT', 'DENIED', 'UNCHECKED'] as const) {
      const refused = requireAccess(async () => ({ state, isAdmin: false }));
      await expect(refused).rejects.toBeInstanceOf(NoAccessError);
      await expect(refused).rejects.toThrow(ACCESS_TEXT[state]);
      expect(ACCESS_TEXT[state]).toMatch(/^[A-Z][^.]*\.( [A-Z][^.]*\.)?$/);
    }
    // The project's name and key are never in the sentence: someone refused can't see the project.
    expect(Object.values(ACCESS_TEXT).join(' ')).not.toMatch(/LEO|Legal/);
  });
});

describe('Access on the global page', () => {
  it('refuses every resolver but getAccess, and runs nothing behind it', async () => {
    const { guardAll } = await import('../src/resolvers/index');
    const ran: string[] = [];
    const answer = (name: string) => async (request: never) => (void request, ran.push(name), name);
    const handlers = { getAccess: answer('getAccess'), getCurves: answer('getCurves'), saveFinding: answer('saveFinding') };
    let state: Access['state'] = 'DENIED';
    const guarded = guardAll(handlers, ['getAccess'], async () => ({ state, isAdmin: false }));
    await expect(guarded.getCurves({} as never)).rejects.toThrow(ACCESS_TEXT.DENIED);
    await expect(guarded.saveFinding({} as never)).rejects.toThrow(ACCESS_TEXT.DENIED);
    expect(await guarded.getAccess({} as never)).toBe('getAccess');
    expect(ran).toEqual(['getAccess']);
    state = 'OPEN';
    expect(await guarded.saveFinding({} as never)).toBe('saveFinding');
  });

  it('guards every resolver the global page has, so one added later is too', async () => {
    const access = vi.fn(async (): Promise<Access> => ({ state: 'DENIED', isAdmin: false }));
    vi.doMock('../src/access/service', () => ({ forgeAccess: access, getAccess: vi.fn(async () => ({ state: 'DENIED', isAdmin: false, message: ACCESS_TEXT.DENIED })) }));
    vi.resetModules();
    const { globalPageHandlers } = await import('../src/resolvers/index');
    const keys = Object.keys(globalPageHandlers);
    expect(keys.length).toBeGreaterThan(20);
    for (const key of keys.filter((k) => k !== 'getAccess')) {
      const call = (globalPageHandlers as Record<string, (r: unknown) => Promise<unknown>>)[key]!;
      await expect(call({ payload: { findingId: 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1' }, context: { accountId: 'acc-x' } }), key).rejects.toThrow(ACCESS_TEXT.DENIED);
    }
    expect(access).toHaveBeenCalledTimes(keys.length - 1);
    expect(await (globalPageHandlers.getAccess as (r: unknown) => Promise<unknown>)({ payload: {}, context: {} })).toMatchObject({ state: 'DENIED', message: ACCESS_TEXT.DENIED });
    vi.doUnmock('../src/access/service');
  });
});
