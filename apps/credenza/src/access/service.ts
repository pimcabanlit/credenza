// The access check on Forge: the follow-up project from Forge KVS, Jira asked as the viewer.

import { jiraAsUser } from '../atlassian/admin';
import { kvsFollowUpProjectStore } from '../follow-ups/store';
import type { Access, AccessView } from '../shared/access';
import { ACCESS_TEXT, checkAccess } from './access';

export const forgeAccess = (): Promise<Access> => checkAccess({ request: jiraAsUser, project: kvsFollowUpProjectStore.read });

/** The global page's `getAccess`: the one resolver open to everyone, so the page can say why it is closed. */
export async function getAccess(): Promise<AccessView> {
  const access = await forgeAccess();
  return { ...access, message: access.state === 'OPEN' ? null : ACCESS_TEXT[access.state] };
}
