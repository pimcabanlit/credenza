// Remediation's words (Phase 6, task 5), pure so they are unit tested (test/remediation.test.ts).

import type { RemediationRow, RemediationView } from '../shared/remediation';
import { dayText } from './book-text';
import { STATUS as FOLLOW_UP_STATUS } from './follow-ups-text';

type Appearance = 'default' | 'inprogress' | 'removed' | 'success' | 'moved' | 'new';
type Ready = Extract<RemediationView, { outcome: 'READY' }>;

export const REMEDIATION_LEAD = "Every follow-up across investigations, newest first, with its Jira issue's status, assignee and due date read as you.";

export const TILES = (counts: Ready['counts']) => [
  { label: 'Open in Jira', value: String(counts.openInJira), hint: 'Issues not yet in a Done status.' },
  { label: 'Overdue', value: String(counts.overdue), hint: 'Past the due date and not Done.' },
  { label: 'Done', value: String(counts.done), hint: 'In a Done status in Jira.' },
  { label: 'Waiting for a decision', value: String(counts.waiting), hint: 'Proposed, or approved with no issue yet.' },
];

export const credenzaStatus = (r: Pick<RemediationRow, 'status'>) => FOLLOW_UP_STATUS[r.status];

/** Jira's side, as a lozenge when Jira answered, otherwise in words. */
export function jiraWords(r: Pick<RemediationRow, 'jira'>): { lozenge: { text: string; appearance: Appearance } } | { text: string } {
  switch (r.jira.state) {
    case 'NO_ISSUE':
      return { text: 'No issue' };
    case 'HIDDEN':
      return { text: 'Not visible to you' };
    case 'UNREAD':
      return { text: 'Not read' };
    case 'READ':
      return { lozenge: { text: r.jira.status, appearance: r.jira.category === 'done' ? 'success' : r.jira.category === 'indeterminate' ? 'inprogress' : 'default' } };
  }
}

export const NOT_ON_ISSUE = 'Not on the issue';

export const dueWords = (r: Pick<RemediationRow, 'dueDate'>) => (r.dueDate ? dayText(r.dueDate) : 'None');

export function remediationNotes(view: Ready): string[] {
  return [
    `Overdue: past its due date (${dayText(view.today)} is today, in UTC) and not Done in Jira. A rejected follow-up is never overdue.`,
    "An issue Jira doesn't show you lists only what Credenza holds, the assignee and due date approved, and isn't marked overdue, since it may be Done.",
    ...(view.rows.some((r) => r.notOnIssue.assignee || r.notOnIssue.dueDate) ? ['"Not on the issue" marks what was approved in Credenza but the Jira issue doesn\'t carry, left out when it was made or cleared since. A due date not on the issue never makes it overdue.'] : []),
    ...(view.more ? ['The 100 newest follow-ups are listed.'] : []),
  ];
}

export const EMPTY = 'No follow-ups yet. Open an investigation, propose its follow-ups, and approve them on its Follow-ups section.';
