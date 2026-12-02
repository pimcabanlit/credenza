// Remediation's rules and words (Phase 6, task 5), pure: which follow-ups are overdue, done, open in Jira or
// waiting, whose assignee and due date are shown, and how the page words them. The section's read against a
// fake Jira is in follow-ups.test.ts ("Remediation").

import { describe, expect, it } from 'vitest';
import type { FindingAction } from '@credenza/core';
import { remediationRows } from '../src/investigation/remediation';
import type { IssueState } from '../src/atlassian/jira';
import { dayText } from '../src/frontend/book-text';
import { dueWords, jiraWords, remediationNotes, TILES } from '../src/frontend/remediation-text';
import { assignmentLine, fieldsNote } from '../src/frontend/follow-ups-text';

const action = (n: number, patch: Partial<FindingAction>): FindingAction => ({
  actionId: `00000000-0000-8000-8000-00000000000${n}`,
  findingId: 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1',
  title: `Follow-up ${n}`,
  description: 'Text',
  draft: null,
  ownerAccountId: null,
  status: 'CREATED',
  jiraKey: `LEO-40${n}`,
  proposedBy: 'acc-1',
  proposedAt: '2026-12-02 01:00:00',
  approvedBy: 'acc-2',
  approvedAt: '2026-12-02 01:10:00',
  dueDate: null,
  ...patch,
});
const state = (key: string, category: IssueState['category'], patch: Partial<IssueState> = {}): IssueState => ({ key, status: category === 'done' ? 'Done' : 'To Do', category, assignee: null, dueDate: null, ...patch });

describe('Remediation', () => {
  const today = '2026-12-02';

  it("is overdue only past its date and not Done, reading Jira's date and assignee over Credenza's", () => {
    const actions = [
      action(1, { dueDate: '2026-12-01', ownerAccountId: 'acc-9' }),
      action(2, { dueDate: '2026-12-01' }),
      action(3, { dueDate: '2026-12-02' }),
      action(4, { dueDate: '2026-12-09' }),
      action(5, { status: 'REJECTED', jiraKey: null, dueDate: null }),
      action(6, { status: 'APPROVED', jiraKey: null, dueDate: '2026-11-01' }),
      action(7, { dueDate: '2026-11-01' }),
    ];
    const states = new Map([
      ['LEO-401', state('LEO-401', 'new', { assignee: 'acc-jira', dueDate: '2026-12-20' })],
      ['LEO-402', state('LEO-402', 'done')],
      ['LEO-403', state('LEO-403', 'indeterminate')],
      ['LEO-404', state('LEO-404', 'new')],
    ]);
    const { rows, counts } = remediationRows(actions, [], states, today);
    const by = (n: number) => rows[n - 1]!;
    // Jira's own due date and assignee win: moved to Dec 20 there, so not overdue.
    expect(by(1)).toMatchObject({ assignee: 'acc-jira', dueDate: '2026-12-20', overdue: false, jira: { state: 'READ', category: 'new' } });
    // Done in Jira is never overdue.
    expect(by(2)).toMatchObject({ done: true, overdue: false });
    // Due today is not overdue yet.
    expect(by(3)).toMatchObject({ overdue: false, jira: { state: 'READ', category: 'indeterminate' } });
    expect(by(4).overdue).toBe(false);
    expect(by(5)).toMatchObject({ jira: { state: 'NO_ISSUE' }, overdue: false });
    // Approved, no issue yet, past its date: overdue on Credenza's date.
    expect(by(6)).toMatchObject({ jira: { state: 'NO_ISSUE' }, overdue: true });
    // Jira didn't return it: only Credenza's side, and not called overdue, since it may be Done.
    expect(by(7)).toMatchObject({ jira: { state: 'HIDDEN' }, overdue: false, done: false });
    expect(by(1).investigation).toBe('An investigation not listed');
    expect(counts).toEqual({ openInJira: 3, overdue: 1, done: 1, waiting: 1 });
  });

  it("shows the assignee and date approved when Jira's issue has none, says they are not on the issue, and is never overdue on that date", () => {
    // Made without them (the create screen had no field), or cleared in Jira since: Jira answered, and the issue carries neither.
    const states = new Map([['LEO-401', state('LEO-401', 'indeterminate')], ['LEO-402', state('LEO-402', 'new', { assignee: 'acc-jira', dueDate: '2026-11-01' })]]);
    const { rows, counts } = remediationRows([action(1, { ownerAccountId: 'acc-9', dueDate: '2026-11-01' }), action(2, { ownerAccountId: 'acc-9', dueDate: '2026-11-01' })], [], states, today);
    expect(rows[0]).toMatchObject({ assignee: 'acc-9', dueDate: '2026-11-01', notOnIssue: { assignee: true, dueDate: true }, overdue: false });
    // On the issue: Jira's own values, and overdue on Jira's date.
    expect(rows[1]).toMatchObject({ assignee: 'acc-jira', notOnIssue: { assignee: false, dueDate: false }, overdue: true });
    expect(counts.overdue).toBe(1);
    expect(remediationNotes({ outcome: 'READY', rows, counts, today, more: false, jiraNote: null }).some((n) => n.startsWith('"Not on the issue"'))).toBe(true);
  });

  it("shows Credenza's side when Jira couldn't be read", () => {
    const { rows, counts } = remediationRows([action(1, { ownerAccountId: 'acc-9', dueDate: '2026-11-30' })], [], null, today);
    expect(rows[0]).toMatchObject({ jira: { state: 'UNREAD' }, assignee: 'acc-9', overdue: false });
    expect(counts.openInJira).toBe(0);
  });

  it('words the days, Jira, the tiles and the notes', () => {
    expect(dayText('2026-12-09')).toBe('Dec 9, 2026');
    expect(dayText('2027-01-31')).toBe('Jan 31, 2027');
    expect(dueWords({ dueDate: null })).toBe('None');
    expect(jiraWords({ jira: { state: 'READ', status: 'In Review', category: 'indeterminate' } })).toEqual({ lozenge: { text: 'In Review', appearance: 'inprogress' } });
    expect(jiraWords({ jira: { state: 'READ', status: 'Done', category: 'done' } })).toEqual({ lozenge: { text: 'Done', appearance: 'success' } });
    expect(jiraWords({ jira: { state: 'HIDDEN' } })).toEqual({ text: 'Not visible to you' });
    expect(jiraWords({ jira: { state: 'NO_ISSUE' } })).toEqual({ text: 'No issue' });
    expect(TILES({ openInJira: 2, overdue: 1, done: 1, waiting: 0 }).map((t) => [t.label, t.value])).toEqual([
      ['Open in Jira', '2'],
      ['Overdue', '1'],
      ['Done', '1'],
      ['Waiting for a decision', '0'],
    ]);
    const notes = remediationNotes({ outcome: 'READY', rows: [], counts: { openInJira: 0, overdue: 0, done: 0, waiting: 0 }, today, more: true, jiraNote: null });
    expect(notes[0]).toContain('Dec 2, 2026 is today, in UTC');
    expect(notes.at(-1)).toBe('The 100 newest follow-ups are listed.');
  });

  it("words a follow-up's assignment and what the create screen takes", () => {
    expect(assignmentLine({ assignee: null, dueDate: null })).toBeNull();
    expect(assignmentLine({ assignee: 'acc-9', dueDate: '2026-12-09' })).toEqual({ assignee: 'acc-9', text: 'due Dec 9, 2026' });
    expect(assignmentLine({ assignee: null, dueDate: '2026-12-09' })).toEqual({ assignee: null, text: 'Nobody assigned, due Dec 9, 2026' });
    const project = { projectKey: 'LEO', projectName: 'Legal Team', issueTypeName: 'Task' };
    expect(fieldsNote({ project, approve: { state: 'READY', fields: { assignee: true, dueDate: true } } })).toBeNull();
    expect(fieldsNote({ project, approve: { state: 'READY', fields: { assignee: true, dueDate: false } } })).toBe(
      "Jira doesn't let you set a due date when creating a Task in Legal Team (the create screen has no field for it, or you lack the permission), so the issue is made without it. Credenza keeps what you pick, and Remediation shows it.",
    );
    expect(fieldsNote({ project, approve: { state: 'READY', fields: { assignee: false, dueDate: false } } })).toMatch(/set an assignee or a due date .* made without them/);
    expect(fieldsNote({ project, approve: { state: 'READY', fields: null } })).toMatch(/^Credenza couldn't ask Jira/);
    expect(fieldsNote({ project, approve: { state: 'NO_PERMISSION' } })).toBeNull();
  });

  it("keeps only the refused field's own words from Jira's answer", async () => {
    const { ProductError } = await import('../src/atlassian/client');
    const { refusedFields } = await import('../src/atlassian/jira');
    expect(refusedFields(new ProductError('Jira', 400, "assignee: User 'x' cannot be assigned issues. labels: Bad label."))).toEqual({ assignee: "User 'x' cannot be assigned issues", dueDate: null });
    expect(refusedFields(new ProductError('Jira', 400, "Something. duedate: Field 'duedate' cannot be set. assignee: No."))).toEqual({ assignee: 'No', dueDate: "Field 'duedate' cannot be set" });
    expect(refusedFields(new ProductError('Jira', 400, 'summary: Too long.'))).toBeNull();
    expect(refusedFields(new ProductError('Jira', 500, 'assignee: x'))).toBeNull();
    expect(refusedFields(new Error('assignee: x'))).toBeNull();
  });
});
