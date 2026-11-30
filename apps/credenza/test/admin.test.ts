import { describe, expect, it, vi } from 'vitest';
import { route } from '@forge/api';
import { isJiraAdmin, type JiraAsUser } from '../src/atlassian/admin';

const answer = (status: number, body: unknown): JiraAsUser => async () => ({ ok: status < 400, status, json: async () => body });

describe('the Jira admin check', () => {
  it('asks Jira, as the user, for the global Administer Jira permission only', async () => {
    const request = vi.fn(answer(200, { permissions: { ADMINISTER: { havePermission: true } } }));
    expect(await isJiraAdmin(request)).toBe(true);
    expect(request).toHaveBeenCalledWith(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  });

  it('refuses anyone Jira does not say is an admin', async () => {
    expect(await isJiraAdmin(answer(200, { permissions: { ADMINISTER: { havePermission: false } } }))).toBe(false);
    expect(await isJiraAdmin(answer(200, { permissions: { ADMINISTER: { havePermission: 'true' } } }))).toBe(false);
    expect(await isJiraAdmin(answer(200, {}))).toBe(false);
    expect(await isJiraAdmin(answer(200, null))).toBe(false);
    expect(await isJiraAdmin(answer(403, { permissions: { ADMINISTER: { havePermission: true } } }))).toBe(false);
    expect(await isJiraAdmin(async () => Promise.reject(new Error('network')))).toBe(false);
  });

  it('passes on a missing consent, so the platform can ask for it', async () => {
    const consent = Object.assign(new Error('needs consent'), { name: 'NeedsAuthenticationError' });
    await expect(isJiraAdmin(async () => Promise.reject(consent))).rejects.toBe(consent);
  });
});
