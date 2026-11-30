// The admin page's resolver (Jira settings > Apps > Credenza admin). The page is shown only to Jira
// admins; each write checks Administer Jira again on the server. The sample content's calls to Jira and
// Confluence are made as the admin (src/sample/).

import { makeResolver } from '@forge/resolver';
import { addSampleContent, getSampleContent } from '../sample/service';
import { getBook, loadBook } from '../seed/service';
import { getSetupStatus, runSetupAgain } from '../setup/service';
import type { AdminPageResolvers } from '../shared/resolvers';

export const adminHandler = makeResolver<AdminPageResolvers>({
  getStatus: getSetupStatus,
  getBook: () => getBook({ withTableRows: true }),
  runSetupAgain,
  loadBook,
  getSampleContent,
  addSampleContent: ({ payload, context }) => addSampleContent(payload, typeof context.accountId === 'string' ? context.accountId : null),
});
