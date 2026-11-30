// Whether the signed-in user is a Jira admin. The admin page is shown only to Jira admins, but its
// resolver can still be invoked directly, so every admin write checks this on the server first.
// The call is made as the user (asUser), with `read:jira-work`.

import api, { route, type Route } from '@forge/api';

/** What the check needs from a product response; tests pass a fake. */
export interface JiraResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

export type JiraAsUser = (path: Route) => Promise<JiraResponse>;

export const jiraAsUser: JiraAsUser = (path) => api.asUser().requestJira(path, { headers: { Accept: 'application/json' } });

/** A missing consent or scope: rethrown, so the platform can show its consent prompt. */
export function isAuthError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { name?: unknown; code?: unknown };
  return e.name === 'NeedsAuthenticationError' || e.code === 'NEEDS_AUTHENTICATION_ERR' || e.name === 'NEEDS_AUTHENTICATION_ERR';
}

/** True only when Jira says the user has the global Administer Jira permission. */
export async function isJiraAdmin(request: JiraAsUser = jiraAsUser): Promise<boolean> {
  try {
    const response = await request(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
    if (!response.ok) return false;
    const body = (await response.json()) as { permissions?: { ADMINISTER?: { havePermission?: unknown } } } | null;
    return body?.permissions?.ADMINISTER?.havePermission === true;
  } catch (error) {
    if (isAuthError(error)) throw error;
    return false;
  }
}
