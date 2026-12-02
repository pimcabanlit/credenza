// The follow-up project's one Forge KVS entry. Only the admin page's save writes it; the global page's
// follow-ups read it (PR B).

import { kvs } from '@forge/kvs';
import type { FollowUpProject } from '../shared/follow-ups';

const KEY = 'credenza:follow-ups';

export interface FollowUpProjectStore {
  read: () => Promise<FollowUpProject | null>;
  save: (project: FollowUpProject) => Promise<void>;
}

export const kvsFollowUpProjectStore: FollowUpProjectStore = {
  read: async () => (await kvs.get<FollowUpProject>(KEY)) ?? null,
  save: (project) => kvs.set<FollowUpProject>(KEY, project),
};
