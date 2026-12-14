// Follow-ups (`finding_action`) on a real TiDB: v010's columns added once and safely again, a draft
// proposed twice kept as one row with its first text, two approvals at once changing it once, no
// status changed out of turn, and a created follow-up found by its issue's key (the issue's Credenza panel).

import { createConnection } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  actionByJiraKeyQuery,
  actionQuery,
  actionsForFindingQuery,
  approveActionStatement,
  claimCreateStatement,
  createdActionStatement,
  insertActionStatement,
  parseAction,
  parseActionByJiraKey,
  parseActionList,
  rejectActionStatement,
  type ActionRow,
} from '../../src/sql/actions';
import { MIGRATIONS } from '../../src/sql/schema';
import type { Statement } from '../../src/sql/queries';
import { createTestDatabase, TIDB_URL, type TestDatabase } from '../support/tidb';

const FINDING_ID = 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1';
const A = '0b7f61c2-1d0a-8c3e-9f2a-4e5d6c7b8a90';
const B = '1c8a72d3-2e1b-8d4f-a03b-5f6e7d8c9ba1';

describe.skipIf(!TIDB_URL)('follow-ups on TiDB', () => {
  let db: TestDatabase;
  const write = async (s: Statement) => {
    const [result] = await db.connection.execute(s.query, s.params as never[]);
    return (result as { affectedRows: number }).affectedRows;
  };
  const read = async (s: Statement) => (await db.connection.execute(s.query, s.params as never[]))[0] as ActionRow[];
  const one = async (id: string) => parseAction((await read(actionQuery(id)))[0]!);

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.migrate();
  });
  afterAll(async () => db?.drop());

  it('adds the five columns once, and running v010 again changes nothing', async () => {
    const columns = async () => (await db.rows<{ Field: string; Type: string; Null: string; Default: string | null }>('SHOW COLUMNS FROM finding_action')).map((c) => [c.Field, c.Type, c.Null, c.Default]);
    const before = await columns();
    // The five v010 added, before v013's due_date.
    expect(before.slice(-6, -1)).toEqual([
      ['title', 'varchar(255)', 'NO', ''],
      ['draft', 'varchar(24)', 'YES', null],
      ['proposed_by', 'varchar(128)', 'YES', null],
      ['proposed_at', 'datetime', 'YES', null],
      ['create_started_at', 'datetime', 'YES', null],
    ]);
    await db.connection.query(MIGRATIONS.find((m) => m.name === 'v010_finding_action_drafts')!.sql);
    expect(await columns()).toEqual(before);
  });

  it('keeps a draft proposed twice as one row, with its first text', async () => {
    const propose = (title: string, at: string) =>
      insertActionStatement({ actionId: A, findingId: FINDING_ID, draft: 'POLICY_LIMIT', title, description: 'Decide whether to return the cap to 40%.', proposedBy: 'acc-1', proposedAt: at });
    await write(propose('Review the cap', '2026-12-02 01:18:00'));
    await write(propose('Edited again', '2026-12-02 01:19:00'));
    await write(insertActionStatement({ actionId: B, findingId: FINDING_ID, draft: 'EXCEPTIONS', title: 'Review the exceptions', description: 'Decide.', proposedBy: 'acc-1', proposedAt: '2026-12-02 01:18:30' }));
    const { actions, more } = parseActionList(await read(actionsForFindingQuery(FINDING_ID)));
    expect(more).toBe(false);
    expect(actions.map((a) => [a.actionId, a.title, a.status, a.proposedAt])).toEqual([
      [A, 'Review the cap', 'PROPOSED', '2026-12-02 01:18:00'],
      [B, 'Review the exceptions', 'PROPOSED', '2026-12-02 01:18:30'],
    ]);
  });

  it('approves once when two people click at once, and changes no status out of turn', async () => {
    // Two connections, as two resolver calls would have.
    const other = await createConnection({ uri: TIDB_URL!, database: db.connection.config.database, dateStrings: true, timezone: 'Z' });
    // Each with its own assignee and due date: the one kept holds its own, never a mix.
    const second = approveActionStatement(A, 'Review the cap', 'Second approver.', 'acc-2', '2026-12-02 01:20:00', { ownerAccountId: 'owner-2', dueDate: '2026-12-20' });
    const changed = await Promise.all([
      write(approveActionStatement(A, 'Review the cap', 'First approver.', 'acc-1', '2026-12-02 01:20:00', { ownerAccountId: 'owner-1', dueDate: '2026-12-09' })),
      other.execute(second.query, second.params as never[]).then(([r]) => (r as { affectedRows: number }).affectedRows),
    ]);
    await other.end();
    expect(changed.sort()).toEqual([0, 1]);
    const approved = await one(A);
    expect(approved.status).toBe('APPROVED');
    expect([
      ['First approver.', 'owner-1', '2026-12-09'],
      ['Second approver.', 'owner-2', '2026-12-20'],
    ]).toContainEqual([approved.description, approved.ownerAccountId, approved.dueDate]);

    expect(await write(rejectActionStatement(A, 'acc-3', '2026-12-02 01:21:00'))).toBe(0);

    // One of two creates at once claims it; another can only after a minute.
    const claim = (at: string, staleBefore: string) => claimCreateStatement(A, at, staleBefore);
    const otherClaim = claim('2026-12-02 01:20:01', '2026-12-02 01:19:01');
    const third = await createConnection({ uri: TIDB_URL!, database: db.connection.config.database, dateStrings: true, timezone: 'Z' });
    const claimed = await Promise.all([
      write(claim('2026-12-02 01:20:01', '2026-12-02 01:19:01')),
      third.execute(otherClaim.query, otherClaim.params as never[]).then(([r]) => (r as { affectedRows: number }).affectedRows),
    ]);
    await third.end();
    expect(claimed.sort()).toEqual([0, 1]);
    expect(await write(claim('2026-12-02 01:20:30', '2026-12-02 01:19:30'))).toBe(0);
    expect(await write(claim('2026-12-02 01:21:30', '2026-12-02 01:20:30'))).toBe(1);
    expect(await write(claimCreateStatement(B, '2026-12-02 01:21:30', '2026-12-02 01:20:30'))).toBe(0);

    expect(await write(createdActionStatement(B, 'LEO-1'))).toBe(0);
    expect(await write(createdActionStatement(A, 'LEO-341'))).toBe(1);
    expect(await write(createdActionStatement(A, 'LEO-342'))).toBe(0);
    expect(await one(A)).toMatchObject({ status: 'CREATED', jiraKey: 'LEO-341' });

    expect(await write(rejectActionStatement(B, 'acc-3', '2026-12-02 01:21:00'))).toBe(1);
    expect(await write(approveActionStatement(B, 'T', 'D', 'acc-3', '2026-12-02 01:22:00'))).toBe(0);
    expect(await one(B)).toMatchObject({ status: 'REJECTED', approvedBy: 'acc-3', approvedAt: '2026-12-02 01:21:00', jiraKey: null });
  });

  it("finds the follow-up created as an issue by the issue's key, and nothing for a key Credenza didn't create", async () => {
    // A (CREATED as LEO-341) and B (REJECTED, no key) from the test before.
    const byKey = async (key: string) => parseActionByJiraKey(await read(actionByJiraKeyQuery(key)), key);
    expect(await byKey('LEO-341')).toMatchObject({ actionId: A, findingId: FINDING_ID, status: 'CREATED', jiraKey: 'LEO-341' });
    expect(await byKey('LEO-342')).toBeNull();
    expect(await byKey('LEO-1')).toBeNull();
    // A third approved but not created yet is no link, even if its key were written by hand.
    const C = '2d9b83e4-3f2c-8e5a-b14c-6a7f8e9dacb2';
    await write(insertActionStatement({ actionId: C, findingId: FINDING_ID, draft: 'INCOME_CHECKS', title: 'Check incomes', description: 'Decide.', proposedBy: 'acc-1', proposedAt: '2026-12-02 01:23:00' }));
    await write(approveActionStatement(C, 'Check incomes', 'Decide.', 'acc-2', '2026-12-02 01:24:00'));
    await db.connection.execute("UPDATE finding_action SET jira_key = 'LEO-343' WHERE action_id = ?", [C]);
    expect(await byKey('LEO-343')).toBeNull();
    // Two created with one key (never written by Credenza) are refused, not guessed between.
    await db.connection.execute("UPDATE finding_action SET status = 'CREATED', jira_key = 'LEO-341' WHERE action_id = ?", [C]);
    expect(await read(actionByJiraKeyQuery('LEO-341'))).toHaveLength(2);
    expect(await byKey('LEO-341')).toBeNull();
  });
});
