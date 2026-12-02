// The admin page's resolver (Jira settings > Apps > Credenza admin). The page is shown only to Jira
// admins; each write checks Administer Jira again on the server. The sample content's calls to Jira and
// Confluence (src/sample/) and the follow-up project's (src/follow-ups/) are made as the admin. The agent
// test set (src/test-set/) scores an admin's pasted answers against that admin's own agent steps.

import { makeResolver } from '@forge/resolver';
import { getFollowUpProject, saveFollowUpProject } from '../follow-ups/service';
import { addSampleContent, getSampleContent } from '../sample/service';
import { getBook, loadBook } from '../seed/service';
import { askTestCase, getTestSet, scoreTestCase } from '../test-set/service';
import { getSetupStatus, runSetupAgain } from '../setup/service';
import type { AdminPageResolvers } from '../shared/resolvers';

const accountOf = (context: { accountId?: unknown }) => (typeof context.accountId === 'string' ? context.accountId : null);

export const adminHandler = makeResolver<AdminPageResolvers>({
  getStatus: getSetupStatus,
  getBook: () => getBook({ withTableRows: true }),
  runSetupAgain,
  loadBook,
  getSampleContent,
  addSampleContent: ({ payload, context }) => addSampleContent(payload, accountOf(context)),
  getFollowUpProject: ({ context }) => getFollowUpProject(accountOf(context)),
  saveFollowUpProject: ({ payload, context }) => saveFollowUpProject(payload, accountOf(context)),
  getTestSet: ({ context }) => getTestSet(accountOf(context)),
  askTestCase: ({ payload, context }) => askTestCase(payload, accountOf(context)),
  scoreTestCase: ({ payload, context }) => scoreTestCase(payload, accountOf(context)),
});
