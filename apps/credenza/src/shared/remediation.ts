// Remediation (docs/build-plan.md, Phase 6 task 5): every follow-up across investigations, with where its
// Jira issue stands now, read as the viewer. The contract between the server and the page.

import type { FollowUpStatus } from './follow-ups';

/** Where a follow-up's issue stands in Jira, as the viewer sees it. */
export type JiraState =
  /** Not created: proposed, approved and waiting, or rejected. */
  | { state: 'NO_ISSUE' }
  /** Jira didn't return it: the viewer can't see it, or it is gone. */
  | { state: 'HIDDEN' }
  /** Jira couldn't be asked this time (`jiraNote` says why). */
  | { state: 'UNREAD' }
  /** The status's name and Jira's category for it. */
  | { state: 'READ'; status: string; category: 'new' | 'indeterminate' | 'done' };

export interface RemediationRow {
  actionId: string;
  findingId: string;
  /** The investigation's segment, as the drill-down narrowed it, and its cohorts. */
  investigation: string;
  cohorts: string;
  /** A person's text: shown as text only. */
  title: string;
  status: FollowUpStatus;
  jiraKey: string | null;
  href: string | null;
  jira: JiraState;
  /** Jira's assignee once the issue is read and has one; otherwise the one approved in Credenza. */
  assignee: string | null;
  /** `YYYY-MM-DD`: Jira's once the issue is read and has one; otherwise Credenza's. */
  dueDate: string | null;
  /**
   * Jira answered and the issue has no assignee or no due date, but one was approved in Credenza: the
   * approved one is shown, said to be not on the issue (it was left out, or since cleared in Jira).
   */
  notOnIssue: { assignee: boolean; dueDate: boolean };
  /**
   * Past the due date the work carries and known not to be done: no issue yet and Credenza's date, or Jira
   * answered with its own date and the issue isn't Done. Never for a rejected follow-up.
   */
  overdue: boolean;
  /** Done in Jira. */
  done: boolean;
}

export type RemediationView =
  | { outcome: 'NO_SETUP' }
  | {
      outcome: 'READY';
      rows: RemediationRow[];
      counts: { openInJira: number; overdue: number; done: number; waiting: number };
      /** Today, UTC, `YYYY-MM-DD`: what Overdue is measured against. */
      today: string;
      /** True when there are more follow-ups than listed. */
      more: boolean;
      /** Why Jira's side couldn't be read this time, in plain words; null when it was. */
      jiraNote: string | null;
    };
