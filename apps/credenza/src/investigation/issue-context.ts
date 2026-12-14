// The Credenza panel on a follow-up issue (docs/build-plan.md, stretch goal 1; docs/architecture.md, "The
// follow-up issue's panel"): the investigation behind an issue Credenza created, its figures as saved and who
// approved the follow-up. Jira draws the panel only on issues carrying the `credenza-action` property
// (manifest.yml), but anyone who can edit an issue can set a property through Jira's REST API, so nothing here
// reads it. The issue's key is the platform's context; the link is Credenza's own `finding_action` row, whose
// key only `createdActionStatement` writes. Reads only (one statement for the follow-up, one for its finding), but
// for finishing a status change that stopped between its event and the row, as the investigation page does (`settle`).

import { actionByJiraKeyQuery, isIssueKey, parseActionByJiraKey, settle, type ActionRow, type SqlRunner } from '@credenza/core';
import { ACCESS_TEXT } from '../access/access';
import { forgeAccess } from '../access/service';
import { forgeSql } from '../db/forge-sql';
import { isSetupReady } from '../setup/service';
import type { Access } from '../shared/access';
import type { IssueContextView } from '../shared/issue-context';
import { findingView, uuidFor } from './findings';

export interface IssueContextDeps {
  runner: SqlRunner;
  /** Whether the viewer may open Credenza (D4), asked of Jira as them. */
  access: () => Promise<Access>;
  setupReady: () => Promise<boolean>;
  log: (line: string) => void;
}

/** The issue's key from a resolver's context (`extension.issue.key`, set by Jira), or null. */
export function issueKeyOf(context: unknown): string | null {
  const extension = (context as { extension?: { issue?: { key?: unknown } } } | null | undefined)?.extension;
  const key = extension?.issue?.key;
  return typeof key === 'string' ? key : null;
}

/**
 * The panel for the issue with this key: refused before any read unless it is an issue key and the viewer
 * may open Credenza; then the one follow-up created as that issue, and its investigation as saved.
 */
export async function readIssueContext(issueKey: string | null, deps: IssueContextDeps): Promise<IssueContextView> {
  if (!isIssueKey(issueKey)) {
    deps.log('Issue panel: no issue key in the context');
    return { outcome: 'NOT_LINKED' };
  }
  const access = await deps.access();
  if (access.state !== 'OPEN') return { outcome: 'NO_ACCESS', state: access.state, message: ACCESS_TEXT[access.state] };
  if (!(await deps.setupReady())) return { outcome: 'NOT_READY' };
  const action = parseActionByJiraKey(await deps.runner.read<ActionRow>(actionByJiraKeyQuery(issueKey)), issueKey);
  if (!action) {
    deps.log(`Issue panel: ${issueKey} is not a follow-up Credenza created`);
    return { outcome: 'NOT_LINKED' };
  }
  // As the investigation page reads it: a status change that stopped between its event and the row is finished first.
  const finding = await settle(deps.runner, action.findingId, uuidFor);
  if (!finding) {
    deps.log(`Issue panel: ${issueKey}'s investigation ${action.findingId} was not found`);
    return { outcome: 'NOT_LINKED' };
  }
  deps.log(`Issue panel: ${issueKey} is follow-up ${action.actionId} of investigation ${action.findingId}`);
  return {
    outcome: 'LINKED',
    finding: findingView(finding),
    followUp: { proposedBy: action.proposedBy, proposedAt: action.proposedAt, approvedBy: action.approvedBy, approvedAt: action.approvedAt },
  };
}

/** What the resolver calls, as the viewer. */
export function getIssueContext(issueKey: string | null): Promise<IssueContextView> {
  return readIssueContext(issueKey, { runner: forgeSql, access: forgeAccess, setupReady: isSetupReady, log: (line) => console.log(`[credenza-issue] ${line}`) });
}
