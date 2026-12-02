// The follow-up project as the admin page's resolver uses it, on Forge.

import { isJiraAdmin } from '../atlassian/admin';
import { asUserClient } from '../atlassian/client';
import type { FollowUpProjectView, SaveFollowUpProjectResult } from '../shared/follow-ups';
import { followUpProjectView, saveFollowUpProject as save, type FollowUpProjectDeps } from './settings';
import { kvsFollowUpProjectStore } from './store';

const deps = (): FollowUpProjectDeps => ({
  atl: asUserClient(),
  isAdmin: () => isJiraAdmin(),
  store: kvsFollowUpProjectStore,
  now: () => new Date(),
  log: (line) => console.log(`[credenza-follow-ups] ${line}`),
});

export const getFollowUpProject = (accountId: string | null): Promise<FollowUpProjectView> => followUpProjectView(deps(), accountId);

export const saveFollowUpProject = (payload: unknown, accountId: string | null): Promise<SaveFollowUpProjectResult> => save(deps(), payload, accountId);
