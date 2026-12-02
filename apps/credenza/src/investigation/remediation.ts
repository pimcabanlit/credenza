// Remediation (docs/build-plan.md, Phase 6 task 5; docs/architecture.md, "Act"): every follow-up across
// investigations, newest proposed first, with its investigation, Credenza's status and, for one whose
// issue was created, Jira's status, assignee and due date now, read in one bulk fetch as the viewer: an
// issue they can't see shows only what Credenza holds, and is never called overdue, since Credenza can't
// tell whether it is done. Overdue is worked out here, against today's date in UTC. Reads only.

import {
  findingsByIdQuery,
  parseFinding,
  parseRemediationList,
  remediationQuery,
  type ActionRow,
  type Finding,
  type FindingAction,
  type FindingRow,
  type SqlRunner,
} from '@credenza/core';
import { asUserClient, failureText, hasScopes, rethrowAuth, type Atlassian } from '../atlassian/client';
import { issueStates, MAX_BULK_FETCH, type IssueState } from '../atlassian/jira';
import { forgeSql } from '../db/forge-sql';
import { comparisonWords, segmentWords } from '../frontend/findings-text';
import { isSetupReady } from '../setup/service';
import type { JiraState, RemediationRow, RemediationView } from '../shared/remediation';
import { issueHref } from './explain';
import { findingView } from './findings';

export interface RemediationDeps {
  runner: SqlRunner;
  atl: Atlassian;
  hasScopes: (scopes: readonly string[]) => boolean;
  now: () => Date;
  log: (line: string) => void;
}

/** The rows and their tallies, from the follow-ups, their investigations and Jira's answer. Pure. */
export function remediationRows(
  actions: readonly FindingAction[],
  findings: readonly Finding[],
  states: ReadonlyMap<string, IssueState> | null,
  today: string,
): { rows: RemediationRow[]; counts: { openInJira: number; overdue: number; done: number; waiting: number } } {
  const byId = new Map(findings.map((f) => [f.findingId, f]));
  const rows = actions.map((a): RemediationRow => {
    const f = byId.get(a.findingId);
    const view = f ? findingView(f) : null;
    const issue = a.jiraKey && states ? states.get(a.jiraKey) : undefined;
    const jira: JiraState = !a.jiraKey ? { state: 'NO_ISSUE' } : !states ? { state: 'UNREAD' } : issue ? { state: 'READ', status: issue.status, category: issue.category } : { state: 'HIDDEN' };
    const done = issue?.category === 'done';
    const dueDate = issue?.dueDate ?? a.dueDate;
    const notOnIssue = { assignee: !!issue && issue.assignee === null && a.ownerAccountId !== null, dueDate: !!issue && issue.dueDate === null && a.dueDate !== null };
    // Overdue only where Credenza knows the work isn't done, against the date the work carries: no issue yet,
    // or Jira answered with its own date and it isn't Done.
    const known = jira.state === 'NO_ISSUE' || (jira.state === 'READ' && !notOnIssue.dueDate);
    return {
      actionId: a.actionId,
      findingId: a.findingId,
      investigation: view ? segmentWords(view.segment) : 'An investigation not listed',
      cohorts: view ? comparisonWords(view) : '',
      title: a.title,
      status: a.status,
      jiraKey: a.jiraKey,
      href: a.jiraKey ? issueHref(a.jiraKey) : null,
      jira,
      // Jira's when it has one; the one approved when the issue was made without (or Jira can't be read).
      assignee: issue?.assignee ?? a.ownerAccountId,
      dueDate,
      notOnIssue,
      overdue: known && a.status !== 'REJECTED' && dueDate !== null && dueDate < today && !done,
      done,
    };
  });
  return {
    rows,
    counts: {
      openInJira: rows.filter((r) => r.jira.state === 'READ' && !r.done).length,
      overdue: rows.filter((r) => r.overdue).length,
      done: rows.filter((r) => r.done).length,
      waiting: rows.filter((r) => r.status === 'PROPOSED' || r.status === 'APPROVED').length,
    },
  };
}

const READ_SCOPES = ['read:jira-work'] as const;

export async function readRemediation(deps: RemediationDeps): Promise<RemediationView> {
  const { actions, more } = parseRemediationList(await deps.runner.read<ActionRow>(remediationQuery()));
  const ids = [...new Set(actions.map((a) => a.findingId))];
  const findings = ids.length > 0 ? (await deps.runner.read<FindingRow>(findingsByIdQuery(ids))).map(parseFinding) : [];
  const keys = [...new Set(actions.flatMap((a) => (a.jiraKey ? [a.jiraKey] : [])))].slice(0, MAX_BULK_FETCH);
  let states: Map<string, IssueState> | null = new Map();
  let jiraNote: string | null = null;
  if (keys.length > 0) {
    if (!deps.hasScopes(READ_SCOPES)) {
      states = null;
      jiraNote = "Credenza's latest version needs Jira permissions on this site before it can read the issues. A site admin allows them by upgrading the app.";
    } else {
      try {
        states = new Map((await issueStates(deps.atl, keys)).map((s) => [s.key, s]));
      } catch (error) {
        rethrowAuth(error);
        deps.log(`Could not read the follow-up issues: ${String(error)}`);
        states = null;
        jiraNote = `${failureText('read the follow-up issues', error)} Their Jira status isn't shown.`;
      }
    }
  }
  const today = deps.now().toISOString().slice(0, 10);
  const { rows, counts } = remediationRows(actions, findings, states, today);
  deps.log(`Remediation: ${rows.length} follow-ups, ${keys.length} issues asked, ${counts.overdue} overdue`);
  return { outcome: 'READY', rows, counts, today, more, jiraNote };
}

/** What the resolver calls, as the viewer. */
export async function getRemediation(): Promise<RemediationView> {
  if (!(await isSetupReady())) return { outcome: 'NO_SETUP' };
  return readRemediation({ runner: forgeSql, atl: asUserClient(), hasScopes, now: () => new Date(), log: (line) => console.log(`[credenza-remediation] ${line}`) });
}
