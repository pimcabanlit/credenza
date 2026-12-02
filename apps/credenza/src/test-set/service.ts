// The agent test set as Credenza admin's resolvers use it, on Forge.

import { isJiraAdmin } from '../atlassian/admin';
import { forgeSql } from '../db/forge-sql';
import { isSetupReady } from '../setup/service';
import type { TestSetResult, TestSetView } from '../shared/test-set';
import { askTestCase as ask, readTestSet, scoreTestCase as score, type TestSetDeps } from './runs';
import { kvsTestSetStore } from './store';

const deps = (): TestSetDeps => ({
  runner: forgeSql,
  store: kvsTestSetStore,
  isAdmin: () => isJiraAdmin(),
  setupReady: isSetupReady,
  now: () => new Date(),
  log: (line) => console.log(`[credenza-test-set] ${line}`),
});

export const getTestSet = (accountId: string | null): Promise<TestSetView> => readTestSet(deps(), accountId);

export const askTestCase = (payload: unknown, accountId: string | null): Promise<TestSetResult> => ask(deps(), payload, accountId);

export const scoreTestCase = (payload: unknown, accountId: string | null): Promise<TestSetResult> => score(deps(), payload, accountId);
