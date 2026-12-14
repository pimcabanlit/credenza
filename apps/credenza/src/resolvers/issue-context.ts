// The resolver behind the Credenza panel on a follow-up issue (Jira's issue view, `jira:issueContext` in
// manifest.yml). Reads only. The issue is the one Jira draws the panel on, from the platform's context, which
// the page can't change; the payload is never read. The access check (D4) runs inside `readIssueContext`, before
// any read, so the panel can say why it is closed rather than fail.

import { makeResolver } from '@forge/resolver';
import { getIssueContext, issueKeyOf } from '../investigation/issue-context';
import type { IssueContextResolvers } from '../shared/resolvers';

export const issueContextHandler = makeResolver<IssueContextResolvers>({
  getIssueContext: ({ context }) => getIssueContext(issueKeyOf(context)),
});
