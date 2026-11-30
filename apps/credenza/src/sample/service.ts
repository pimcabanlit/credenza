// The sample content as the admin page's resolver uses it, on Forge.

import { isJiraAdmin } from '../atlassian/admin';
import { asUserClient, confluenceInstalled, hasScopes } from '../atlassian/client';
import { forgeSql } from '../db/forge-sql';
import { isSetupReady } from '../setup/service';
import type { AddSampleResult, SampleView } from '../shared/sample';
import { kvsSampleStore } from './record';
import { addSampleStep, sampleView, type SampleDeps } from './run';

const deps = (): SampleDeps => ({
  atl: asUserClient(),
  isAdmin: () => isJiraAdmin(),
  setupReady: isSetupReady,
  runner: forgeSql,
  store: kvsSampleStore,
  confluenceInstalled,
  hasScopes,
  now: () => new Date(),
  log: (line) => console.log(`[credenza-sample] ${line}`),
});

export const getSampleContent = (): Promise<SampleView> => sampleView(deps());

export const addSampleContent = (payload: unknown, accountId: string | null): Promise<AddSampleResult> => addSampleStep(deps(), payload, accountId);
