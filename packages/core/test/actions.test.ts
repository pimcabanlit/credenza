// Follow-up drafts and their statements (docs/build-plan.md, Phase 3 task 7): the drafts written from a
// finding, its policy mix and POLICIES, with no figure typed in; the text a person edits, tidied and
// capped; and each status changed only from the one before it.

import { describe, expect, it } from 'vitest';
import {
  actionByJiraKeyQuery,
  actionKey,
  actionQuery,
  actionsForFindingQuery,
  approveActionStatement,
  checkAssignee,
  checkDueDate,
  checkFollowUpText,
  claimCreateStatement,
  createdActionStatement,
  followUpDrafts,
  insertActionStatement,
  isIssueKey,
  MAX_ACTIONS,
  MAX_DESCRIPTION,
  MAX_ISSUE_KEY,
  parseAction,
  parseActionByJiraKey,
  parseActionList,
  parseRemediationList,
  POLICIES,
  remediationQuery,
  rejectActionStatement,
  type ActionRow,
  type DraftInput,
  type UnderwritingPolicy,
} from '../src';

/** The default book's band C web finding: 2024 against 2023 at 12 months (apps/credenza/test/explain.test.ts). */
const FINDING: DraftInput = {
  segment: { channel: 'WEBI', riskBand: 'C', incomeVerified: 'NVRF' },
  metric: 'CDR',
  monthsOnBook: 12,
  baseline: 0.1817,
  current: 0.2775,
  target: '2024',
  baselineGroup: '2023',
  targetPolicies: [
    { policyVersion: 'UL-v2', loans: 50, exceptions: 0 },
    { policyVersion: 'UL-v3', loans: 617, exceptions: 11 },
  ],
  exceptionTickets: ['LEO-82', 'LEO-85', 'LEO-96'],
};

describe('follow-up drafts', () => {
  it('drafts the cap, the income checks and the exceptions for the band C web finding', () => {
    expect(followUpDrafts(FINDING)).toEqual([
      {
        draft: 'POLICY_LIMIT',
        title: "Review UL-v3's debt-to-income cap for Risk band C, Web",
        description:
          'UL-v3, in effect from April 2024, raised the debt-to-income cap for Risk band C, Web from 40% to 50%. ' +
          "In this segment, 617 of 2024's 667 loans were booked under UL-v3 and the CDR at 12 months rose from 18.17% for 2023 to 27.75% for 2024 (+9.58 points)." +
          '\n\nDecide whether to return the cap to 40%.',
      },
      {
        draft: 'INCOME_CHECKS',
        title: "Review UL-v3's income verification for Risk band C, Web",
        description:
          'UL-v3, in effect from April 2024, expects income verification for Risk band C, Web as Verified 50%, Not verified 45%, Self-certified 5%, ' +
          'where UL-v2 expected Verified 88%, Not verified 7%, Self-certified 5%. ' +
          "In this segment, 617 of 2024's 667 loans were booked under UL-v3 and the CDR at 12 months rose from 18.17% for 2023 to 27.75% for 2024 (+9.58 points)." +
          "\n\nDecide whether to return to UL-v2's income verification for Risk band C, Web.",
      },
      {
        draft: 'EXCEPTIONS',
        title: 'Review the 11 exceptions booked under UL-v3 in this segment',
        description:
          "11 of the segment's 2024 loans were booked under UL-v3 with an approved exception. Their exception tickets: LEO-82, LEO-85 and LEO-96. " +
          'In this segment, the CDR at 12 months rose from 18.17% for 2023 to 27.75% for 2024 (+9.58 points).' +
          '\n\nDecide whether each exception was justified.',
      },
    ]);
  });

  it('takes every policy figure from POLICIES', () => {
    const tighter: UnderwritingPolicy[] = POLICIES.map((p) => (p.version === 'UL-v3' ? { ...p, dtiCap: () => 0.3, incomeVerification: POLICIES[0]!.incomeVerification } : p));
    const drafts = followUpDrafts(FINDING, tighter);
    expect(drafts.map((d) => d.draft)).toEqual(['POLICY_LIMIT', 'EXCEPTIONS']);
    expect(drafts[0]!.description).toContain('lowered the debt-to-income cap for Risk band C, Web from 40% to 30%');
    expect(drafts[0]!.description).toContain('Decide whether to return the cap to 40%.');
  });

  it('falls back to a general review when the policy changed nothing for the segment, or it has no band and channel', () => {
    const branch = followUpDrafts({ ...FINDING, segment: { channel: 'BRCH', riskBand: 'C' } });
    expect(branch.map((d) => d.draft)).toEqual(['POLICY_REVIEW', 'EXCEPTIONS']);
    expect(branch[0]).toEqual({
      draft: 'POLICY_REVIEW',
      title: 'Review UL-v3 for this segment',
      description:
        "In this segment, 617 of 2024's 667 loans were booked under UL-v3, in effect from April 2024, and the CDR at 12 months rose from 18.17% for 2023 to 27.75% for 2024 (+9.58 points)." +
        '\n\nDecide whether UL-v3 needs a change for these loans.',
    });
    expect(followUpDrafts({ ...FINDING, segment: { product: 'UNSECURED' }, targetPolicies: [{ policyVersion: 'UL-v3', loans: 10, exceptions: 0 }] }).map((d) => d.draft)).toEqual(['POLICY_REVIEW']);
  });

  it('reviews the only policy there is, and drafts nothing without loans', () => {
    const only = followUpDrafts({ ...FINDING, targetPolicies: [{ policyVersion: 'UL-v2', loans: 169, exceptions: 2 }], exceptionTickets: [] });
    expect(only.map((d) => d.draft)).toEqual(['POLICY_REVIEW', 'EXCEPTIONS']);
    expect(only[1]!.title).toBe('Review the 2 exceptions booked under UL-v2 in this segment');
    expect(only[1]!.description).not.toContain('Their exception tickets');
    expect(followUpDrafts({ ...FINDING, targetPolicies: [] })).toEqual([]);
    expect(followUpDrafts({ ...FINDING, targetPolicies: [{ policyVersion: 'UL-v9', loans: 5, exceptions: 1 }] })).toEqual([]);
  });

  it('names one exception, and at most 20 tickets', () => {
    const one = followUpDrafts({ ...FINDING, targetPolicies: [{ policyVersion: 'UL-v3', loans: 9, exceptions: 1 }], exceptionTickets: ['RISK-1'] }).at(-1)!;
    expect(one.title).toBe('Review the exception booked under UL-v3 in this segment');
    expect(one.description).toMatch(/^1 of the segment's 2024 loans was booked under UL-v3 with an approved exception\. Their exception tickets: RISK-1\. /);
    const many = Array.from({ length: 25 }, (_, i) => `RISK-${i + 1}`);
    const lots = followUpDrafts({ ...FINDING, exceptionTickets: many }).at(-1)!;
    expect(lots.description).toContain('RISK-20 and 5 more.');
    expect(lots.description).not.toContain('RISK-21');
  });

  it('says when the metric fell', () => {
    const [d] = followUpDrafts({ ...FINDING, baseline: 0.2, current: 0.15 });
    expect(d!.description).toContain('the CDR at 12 months fell from 20.00% for 2023 to 15.00% for 2024 (-5.00 points)');
  });
});

describe('a follow-up as a person edits it', () => {
  it('tidies the title onto one line and keeps paragraphs in the description', () => {
    expect(checkFollowUpText('  Review\nthe   cap\u0007 ', 'First line.\r\n\r\n\r\n\r\nSecond  \t paragraph.\u0000  ')).toEqual({
      title: 'Review the cap',
      description: 'First line.\n\nSecond paragraph.',
    });
  });

  it('refuses empty, overlong or missing text', () => {
    expect(checkFollowUpText('', 'x')).toBe('Give the follow-up a title.');
    expect(checkFollowUpText('  \n ', 'x')).toBe('Give the follow-up a title.');
    expect(checkFollowUpText('x'.repeat(256), 'x')).toBe('Keep the title to 255 characters.');
    expect(checkFollowUpText('x', ' \n\n ')).toBe('Give the follow-up a description.');
    expect(checkFollowUpText('x', 'x'.repeat(MAX_DESCRIPTION + 1))).toBe('Keep the description to 5,000 characters.');
    expect(checkFollowUpText(undefined, 'x')).toBe('A follow-up needs a title and a description.');
    expect(checkFollowUpText('x', { text: 'x' })).toBe('A follow-up needs a title and a description.');
  });
});

const FINDING_ID = 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1';
const ACTION_ID = '0b7f61c2-1d0a-8c3e-9f2a-4e5d6c7b8a90';

describe('finding_action statements', () => {
  it('keys an action by its finding and draft', () => {
    expect(actionKey(FINDING_ID, 'EXCEPTIONS')).toBe(JSON.stringify(['finding_action', FINDING_ID, 'EXCEPTIONS']));
    expect(() => actionKey('not-a-finding', 'EXCEPTIONS')).toThrow('Invalid finding id');
    expect(() => actionKey(FINDING_ID, 'DROP' as never)).toThrow('Unknown draft');
  });

  it('proposes once, with bound parameters and the text tidied', () => {
    const s = insertActionStatement({
      actionId: ACTION_ID,
      findingId: FINDING_ID,
      draft: 'POLICY_LIMIT',
      title: ' Review  the cap ',
      description: "Robert'); DROP TABLE risk_finding;--",
      proposedBy: '712020:abc-def',
      proposedAt: '2026-12-02 01:18:00',
    });
    expect(s.query).toContain("VALUES (?, ?, ?, ?, ?, 'PROPOSED', ?, ?)");
    expect(s.query).toContain('ON DUPLICATE KEY UPDATE action_id = action_id');
    expect(s.query).not.toContain('DROP');
    expect(s.params).toEqual([ACTION_ID, FINDING_ID, 'Review the cap', "Robert'); DROP TABLE risk_finding;--", 'POLICY_LIMIT', '712020:abc-def', '2026-12-02 01:18:00']);
    expect(() => insertActionStatement({ actionId: ACTION_ID, findingId: FINDING_ID, draft: 'POLICY_LIMIT', title: '', description: 'x', proposedBy: 'a', proposedAt: '2026-12-02 01:18:00' })).toThrow('Give the follow-up a title.');
    expect(() => insertActionStatement({ actionId: ACTION_ID, findingId: FINDING_ID, draft: 'POLICY_LIMIT', title: 'x', description: 'x', proposedBy: 'a b', proposedAt: '2026-12-02 01:18:00' })).toThrow('Invalid account id');
  });

  it('claims an approved action for one create at a time', () => {
    expect(claimCreateStatement(ACTION_ID, '2026-12-02 01:21:00', '2026-12-02 01:20:00')).toEqual({
      query: "UPDATE finding_action SET create_started_at = ? WHERE action_id = ? AND status = 'APPROVED' AND (create_started_at IS NULL OR create_started_at < ?)",
      params: ['2026-12-02 01:21:00', ACTION_ID, '2026-12-02 01:20:00'],
    });
    expect(() => claimCreateStatement('x', '2026-12-02 01:21:00', '2026-12-02 01:20:00')).toThrow('Invalid action id');
    expect(() => claimCreateStatement(ACTION_ID, 'now', '2026-12-02 01:20:00')).toThrow('Invalid time');
  });

  it('changes each status only from the one before it', () => {
    const approve = approveActionStatement(ACTION_ID, 'Title', 'Text', 'acc-1', '2026-12-02 01:20:00');
    expect(approve.query).toBe(
      "UPDATE finding_action SET status = 'APPROVED', title = ?, description = ?, approved_by = ?, approved_at = ?, owner_account_id = ?, due_date = ? WHERE action_id = ? AND status = 'PROPOSED'",
    );
    expect(approve.params).toEqual(['Title', 'Text', 'acc-1', '2026-12-02 01:20:00', null, null, ACTION_ID]);
    const assigned = approveActionStatement(ACTION_ID, 'Title', 'Text', 'acc-1', '2026-12-02 01:20:00', { ownerAccountId: 'acc-9', dueDate: '2026-12-09' });
    expect(assigned.params).toEqual(['Title', 'Text', 'acc-1', '2026-12-02 01:20:00', 'acc-9', '2026-12-09', ACTION_ID]);
    expect(() => approveActionStatement(ACTION_ID, 'T', 'D', 'a', '2026-12-02 01:20:00', { ownerAccountId: 'x y', dueDate: null })).toThrow('Invalid assignee');
    expect(() => approveActionStatement(ACTION_ID, 'T', 'D', 'a', '2026-12-02 01:20:00', { ownerAccountId: null, dueDate: '2026-02-30' })).toThrow('Invalid due date');
    expect(rejectActionStatement(ACTION_ID, 'acc-1', '2026-12-02 01:21:00').query).toMatch(/SET status = 'REJECTED'.* WHERE action_id = \? AND status = 'PROPOSED'$/);
    const created = createdActionStatement(ACTION_ID, 'LEO-341');
    expect(created.query).toMatch(/SET status = 'CREATED', jira_key = \? WHERE action_id = \? AND status = 'APPROVED'$/);
    expect(created.params).toEqual(['LEO-341', ACTION_ID]);
    expect(() => createdActionStatement(ACTION_ID, 'leo-1')).toThrow('Not an issue key');
    expect(() => approveActionStatement('x', 'T', 'D', 'a', '2026-12-02 01:20:00')).toThrow('Invalid action id');
    expect(() => rejectActionStatement(ACTION_ID, 'a', '2026-12-02T01:20:00Z')).toThrow('Invalid time');
  });

  it("reads a finding's follow-ups in the order proposed, capped, and refuses a row it can't trust", () => {
    expect(actionsForFindingQuery(FINDING_ID)).toEqual({
      query: expect.stringMatching(/WHERE finding_id = \? ORDER BY proposed_at, action_id LIMIT 21$/),
      params: [FINDING_ID],
    });
    expect(actionQuery(ACTION_ID).params).toEqual([ACTION_ID]);
    const row: ActionRow = {
      action_id: ACTION_ID,
      finding_id: FINDING_ID,
      title: 'Title',
      description: 'Text',
      draft: 'EXCEPTIONS',
      owner_account_id: null,
      status: 'CREATED',
      jira_key: 'LEO-341',
      proposed_by: 'acc-1',
      proposed_at: '2026-12-02T01:18:00.000Z',
      approved_by: 'acc-2',
      approved_at: '2026-12-02 01:20:00',
    };
    expect(parseAction(row)).toEqual({
      actionId: ACTION_ID,
      findingId: FINDING_ID,
      title: 'Title',
      description: 'Text',
      draft: 'EXCEPTIONS',
      ownerAccountId: null,
      status: 'CREATED',
      jiraKey: 'LEO-341',
      proposedBy: 'acc-1',
      proposedAt: '2026-12-02 01:18:00',
      approvedBy: 'acc-2',
      approvedAt: '2026-12-02 01:20:00',
      dueDate: null,
    });
    expect(parseAction({ ...row, due_date: '2026-12-31T00:00:00.000Z' }).dueDate).toBe('2026-12-31');
    expect(() => parseAction({ ...row, status: 'DONE' })).toThrow('Unknown status');
    expect(() => parseAction({ ...row, jira_key: '<b>' })).toThrow('Not an issue key');
    const rows = Array.from({ length: MAX_ACTIONS + 1 }, () => row);
    expect(parseActionList(rows)).toMatchObject({ more: true });
    expect(parseActionList(rows).actions).toHaveLength(MAX_ACTIONS);
    // Drafts proposed in the same second keep the order they were drafted in; an earlier proposal comes first.
    const at = (draft: string, proposed_at: string, id: string): ActionRow => ({ ...row, draft, proposed_at, action_id: id });
    const mixed = [
      at('EXCEPTIONS', '2026-12-02 01:18:00', '00000000-0000-8000-8000-000000000001'),
      at('POLICY_LIMIT', '2026-12-02 01:18:00', '00000000-0000-8000-8000-000000000002'),
      at('INCOME_CHECKS', '2026-12-02 01:18:00', '00000000-0000-8000-8000-000000000003'),
      at('POLICY_REVIEW', '2026-12-02 01:19:00', '00000000-0000-8000-8000-000000000004'),
    ];
    expect(parseActionList(mixed).actions.map((a) => a.draft)).toEqual(['POLICY_LIMIT', 'INCOME_CHECKS', 'EXCEPTIONS', 'POLICY_REVIEW']);
  });

  it('takes a due date that is a real day in range, past ones included, and an account id as assignee', () => {
    for (const none of [undefined, null, '']) {
      expect(checkDueDate(none)).toEqual({ dueDate: null });
      expect(checkAssignee(none)).toEqual({ assignee: null });
    }
    expect(checkDueDate('2026-12-09')).toEqual({ dueDate: '2026-12-09' });
    expect(checkDueDate('2026-12-01')).toEqual({ dueDate: '2026-12-01' });
    expect(checkDueDate('2028-02-29')).toEqual({ dueDate: '2028-02-29' });
    for (const bad of ['2026-02-29', '2026-13-01', '2026-12-9', '09/12/2026', 20261209, '2026-12-09T00:00:00Z']) expect(checkDueDate(bad)).toHaveProperty('error');
    expect(checkDueDate('2019-12-31')).toEqual({ error: 'Pick a due date between 2020 and 2100.' });
    expect(checkDueDate('2101-01-01')).toHaveProperty('error');
    expect(checkAssignee('557058:0a1b2c3d-4e5f')).toEqual({ assignee: '557058:0a1b2c3d-4e5f' });
    for (const bad of ['a b', 'x'.repeat(129), 42, '<script>']) expect(checkAssignee(bad)).toHaveProperty('error');
  });

  it("reads every investigation's follow-ups for Remediation, newest first, capped", () => {
    expect(remediationQuery()).toEqual({ query: expect.stringMatching(/FROM finding_action ORDER BY proposed_at DESC, action_id LIMIT 101$/), params: [] });
    const row = (i: number): ActionRow => ({
      action_id: `00000000-0000-8000-8000-${String(i).padStart(12, '0')}`,
      finding_id: FINDING_ID,
      title: 'T',
      description: 'D',
      draft: 'POLICY_LIMIT',
      owner_account_id: i === 0 ? 'acc-9' : null,
      status: 'APPROVED',
      jira_key: null,
      proposed_by: 'acc-1',
      proposed_at: '2026-12-02 01:00:00',
      approved_by: 'acc-2',
      approved_at: '2026-12-02 01:10:00',
      due_date: i === 0 ? '2026-12-09' : null,
    });
    const list = parseRemediationList(Array.from({ length: 101 }, (_, i) => row(i)));
    expect(list.more).toBe(true);
    expect(list.actions).toHaveLength(100);
    expect(list.actions[0]).toMatchObject({ ownerAccountId: 'acc-9', dueDate: '2026-12-09' });
    expect(parseRemediationList([row(1)]).more).toBe(false);
  });

  it("finds the follow-up created as an issue by the issue's key, only one, and refuses a key that isn't one", () => {
    expect(actionByJiraKeyQuery('LEO-395')).toEqual({
      query: expect.stringMatching(/FROM finding_action WHERE jira_key = \? AND status = 'CREATED' LIMIT 2$/),
      params: ['LEO-395'],
    });
    for (const bad of ['leo-395', 'L-1', 'LEO-', 'LEO 395', "LEO-1' OR '1'='1", `${'A'.repeat(27)}-12345`, 42, null]) {
      expect(isIssueKey(bad)).toBe(false);
      expect(() => actionByJiraKeyQuery(bad as string)).toThrow('Not an issue key');
    }
    // 32 characters is the column's width; Jira's pattern alone would take 42.
    expect(isIssueKey(`${'A'.repeat(26)}-12345`)).toBe(true);
    expect(MAX_ISSUE_KEY).toBe(32);
    const row = (over: Partial<ActionRow> = {}): ActionRow => ({
      action_id: ACTION_ID,
      finding_id: FINDING_ID,
      title: 'Review the exceptions',
      description: 'D',
      draft: 'EXCEPTIONS',
      owner_account_id: 'acc-9',
      status: 'CREATED',
      jira_key: 'LEO-395',
      proposed_by: 'acc-1',
      proposed_at: '2026-12-03 01:00:00',
      approved_by: 'acc-2',
      approved_at: '2026-12-03 01:10:00',
      due_date: '2026-12-20',
      ...over,
    });
    expect(parseActionByJiraKey([row()], 'LEO-395')).toMatchObject({ actionId: ACTION_ID, findingId: FINDING_ID, approvedBy: 'acc-2', jiraKey: 'LEO-395' });
    expect(parseActionByJiraKey([], 'LEO-395')).toBeNull();
    expect(parseActionByJiraKey([row(), row()], 'LEO-395')).toBeNull();
    // Whatever the database answered, a row for another issue or not yet created is no link.
    expect(parseActionByJiraKey([row({ jira_key: 'LEO-396' })], 'LEO-395')).toBeNull();
    expect(parseActionByJiraKey([row({ status: 'APPROVED' })], 'LEO-395')).toBeNull();
  });
});
