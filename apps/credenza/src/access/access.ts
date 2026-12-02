// Who may open Credenza (docs/build-plan.md, D4; Phase 6, task 7): anyone Jira says may browse the
// follow-up project, asked as them, and any Jira admin. Before an admin picks the follow-up project, only
// Jira admins. Every global-page resolver but `getAccess` and every agent action check it on the server
// (src/resolvers/index.ts, src/rovo/handlers.ts). One Jira call, `read:jira-work`, as the viewer.

import { route } from '@forge/api';
import { isAuthError, type JiraAsUser } from '../atlassian/admin';
import type { FollowUpProject } from '../shared/follow-ups';
import type { Access } from '../shared/access';

export interface AccessDeps {
  request: JiraAsUser;
  /** The follow-up project the admin picked, from Forge KVS; never from a page or an input. */
  project: () => Promise<FollowUpProject | null>;
}

const PROJECT_ID = /^\d{1,18}$/;

type Permissions = { permissions?: Record<string, { havePermission?: unknown } | undefined> } | null;

/**
 * OPEN for a Jira admin, or for someone with Browse projects in the follow-up project; NO_PROJECT when none
 * is picked and they aren't an admin; DENIED when Jira says no; UNCHECKED when Jira couldn't be asked, which
 * is refused too. A consent error is rethrown, so the platform can ask for it.
 */
export async function checkAccess(deps: AccessDeps): Promise<Access> {
  try {
    const project = await deps.project();
    const projectId = project && PROJECT_ID.test(project.projectId) ? project.projectId : null;
    const ask = async (query: URLSearchParams) => {
      const response = await deps.request(route`/rest/api/3/mypermissions?${query}`);
      if (!response.ok) return { status: response.status, has: null };
      const body = (await response.json()) as Permissions;
      return { status: response.status, has: (key: string) => body?.permissions?.[key]?.havePermission === true };
    };
    if (projectId) {
      const inProject = await ask(new URLSearchParams({ projectId, permissions: 'BROWSE_PROJECTS,ADMINISTER' }));
      if (inProject.has) {
        const isAdmin = inProject.has('ADMINISTER');
        return isAdmin || inProject.has('BROWSE_PROJECTS') ? { state: 'OPEN', isAdmin } : { state: 'DENIED', isAdmin: false };
      }
      // Jira wouldn't answer about the project (deleted since it was picked, say): a Jira admin still gets in, to pick another.
      const global = await ask(new URLSearchParams({ permissions: 'ADMINISTER' }));
      if (global.has?.('ADMINISTER')) return { state: 'OPEN', isAdmin: true };
      return { state: inProject.status === 404 && global.has ? 'DENIED' : 'UNCHECKED', isAdmin: false };
    }
    const global = await ask(new URLSearchParams({ permissions: 'ADMINISTER' }));
    if (!global.has) return { state: 'UNCHECKED', isAdmin: false };
    return global.has('ADMINISTER') ? { state: 'OPEN', isAdmin: true } : { state: 'NO_PROJECT', isAdmin: false };
  } catch (error) {
    if (isAuthError(error)) throw error;
    return { state: 'UNCHECKED', isAdmin: false };
  }
}

export const ACCESS_TEXT: Record<Exclude<Access['state'], 'OPEN'>, string> = {
  NO_PROJECT: "Credenza opens once a Jira admin picks its follow-up project on Credenza's admin page.",
  DENIED: 'Credenza is open to people who can browse its follow-up project in Jira. Ask a Jira admin for access.',
  UNCHECKED: "Credenza couldn't check your access with Jira. Try again in a moment.",
};

/** Thrown by a guarded resolver when the viewer may not open Credenza; its message is the one sentence. */
export class NoAccessError extends Error {
  constructor(readonly access: Access) {
    super(access.state === 'OPEN' ? 'Open' : ACCESS_TEXT[access.state]);
    this.name = 'NoAccessError';
  }
}

/** Resolves when the viewer may open Credenza; otherwise throws `NoAccessError` with the sentence. */
export async function requireAccess(check: () => Promise<Access>): Promise<Access> {
  const access = await check();
  if (access.state !== 'OPEN') throw new NoAccessError(access);
  return access;
}
