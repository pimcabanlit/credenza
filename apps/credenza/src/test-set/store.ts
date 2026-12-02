// The agent test set's one Forge KVS entry: each question's latest ask and score. Only Credenza admin's
// resolvers write it, after checking Administer Jira.

import { kvs } from '@forge/kvs';
import type { StoredTestSet, TestSetStore } from './runs';

const KEY = 'credenza:agent-test-set';

export const kvsTestSetStore: TestSetStore = {
  read: async () => (await kvs.get<StoredTestSet>(KEY)) ?? null,
  save: (value) => kvs.set<StoredTestSet>(KEY, value),
};
