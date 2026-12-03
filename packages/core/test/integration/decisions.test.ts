// The investigation's status and the decision log on a real TiDB (Phase 5, task 1's done-when): v012 to
// v014 run twice change nothing, a finding saved before v012 reads as OPEN, two status changes at once
// change it once, every change has exactly one event (a second click, a retry and a stop between the
// event and the row included), and a follow-up's event is written once.

import { createConnection, type Connection } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertActionStatement, parseAction, actionQuery, actionsForFindingsQuery, approveActionStatement, type ActionRow } from '../../src/sql/actions';
import {
  activityOf,
  changeOwner,
  changeStatus,
  eventKey,
  eventsForFindingQuery,
  followEventStatement,
  followUpEvent,
  historyOf,
  insertEventStatement,
  parseEventList,
  parseRecentEvents,
  recentEventsQuery,
  settle,
  type DecisionEvent,
  type EventRow,
} from '../../src/sql/decisions';
import { findingQuery, listFindingsQuery, parseFinding, parseFindingList, type FindingRow } from '../../src/sql/findings';
import type { Statement } from '../../src/sql/queries';
import { MIGRATIONS } from '../../src/sql/schema';
import type { SqlRunner } from '../../src/sql/seed';
import { idFor, saveFinding } from '../support/decisions';
import { createTestDatabase, TIDB_URL, type TestDatabase } from '../support/tidb';

const OLD = 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1';
const RACE = idFor('race');
const CLICK = idFor('click');
const STOP = idFor('stop');
const LIFE = idFor('life');
const ACTION = idFor('action');

const runnerOn = (connection: Connection): SqlRunner => ({
  write: async (s: Statement) => ((await connection.execute(s.query, s.params as never[]))[0] as { affectedRows: number }).affectedRows,
  read: async <T>(s: Statement) => (await connection.execute(s.query, s.params as never[]))[0] as T[],
});

describe.skipIf(!TIDB_URL)('the investigation status and decision log on TiDB', () => {
  let db: TestDatabase;
  let runner: SqlRunner;
  let other: Connection;
  const finding = async (id: string) => parseFinding((await runner.read<FindingRow>(findingQuery(id)))[0]!);
  const events = async (id: string) => parseEventList(await runner.read<EventRow>(eventsForFindingQuery(id))).events;
  const confirm = (findingId: string, over: object = {}) => ({ findingId, to: 'CONFIRMED' as const, reason: 'The cap change explains it.', actorAccountId: 'acc-2', at: '2026-12-03 02:00:00', ...over });

  beforeAll(async () => {
    db = await createTestDatabase();
    // The schema as 5.3.0 has it, with a finding saved then: v001 to v011 only.
    for (const m of MIGRATIONS.filter((m) => m.name < 'v012')) await db.connection.query(m.sql);
    await db.connection.execute(
      `INSERT INTO risk_finding (finding_id, target_cohorts, baseline_cohorts, as_of_period, segment_json, metric, months_on_book, baseline, current_value, delta, created_at, confluence_page_ids, jira_issue_keys)
VALUES (?, '["2024Q1","2024Q2","2024Q3","2024Q4"]', '["2023Q1","2023Q2","2023Q3","2023Q4"]', '202510', '{"channel":"WEBI","riskBand":"C","incomeVerified":"NVRF"}', 'CDR', 12, '0.181700', '0.277500', '0.095800', '2026-11-30 07:50:12', '["131073"]', '["LEO-12"]')`,
      [OLD],
    );
    for (const m of MIGRATIONS.filter((m) => m.name >= 'v012')) await db.connection.query(m.sql);
    runner = runnerOn(db.connection);
    other = await createConnection({ uri: TIDB_URL!, database: db.connection.config.database, dateStrings: true, timezone: 'Z' });
  });
  afterAll(async () => {
    await other?.end();
    await db?.drop();
  });

  it('adds the columns and the table once, and running v012 to v014 again changes nothing', async () => {
    const columns = async (table: string) => (await db.rows<{ Field: string; Type: string; Null: string; Default: string | null }>(`SHOW COLUMNS FROM ${table}`)).map((c) => [c.Field, c.Type, c.Null, c.Default]);
    const before = { finding: await columns('risk_finding'), action: await columns('finding_action'), event: await columns('decision_event') };
    expect(before.finding.slice(-6)).toEqual([
      ['status', 'varchar(10)', 'NO', 'OPEN'],
      ['owner_account_id', 'varchar(128)', 'YES', null],
      ['status_changed_by', 'varchar(128)', 'YES', null],
      ['status_changed_at', 'datetime', 'YES', null],
      ['created_by', 'varchar(128)', 'YES', null],
      ['event_seq', 'int', 'NO', '0'],
    ]);
    expect(before.action.at(-1)).toEqual(['due_date', 'date', 'YES', null]);
    expect(before.event.map((c) => c[0])).toEqual(['event_id', 'finding_id', 'action_id', 'kind', 'seq', 'from_value', 'to_value', 'actor_account_id', 'reason', 'evidence_json', 'created_at']);
    const indexes = await db.rows<{ Key_name: string; Column_name: string }>('SHOW INDEX FROM decision_event');
    expect(indexes.map((i) => `${i.Key_name}:${i.Column_name}`).sort()).toEqual(['PRIMARY:event_id', 'idx_event_created:created_at', 'idx_event_finding:created_at', 'idx_event_finding:finding_id']);
    for (const name of ['v012_investigation_status', 'v013_finding_action_due_date', 'v014_create_decision_event']) {
      await db.connection.query(MIGRATIONS.find((m) => m.name === name)!.sql);
    }
    expect({ finding: await columns('risk_finding'), action: await columns('finding_action'), event: await columns('decision_event') }).toEqual(before);
    // v012 to v014 are one change, in order, with nothing between them.
    const at = (name: string) => MIGRATIONS.findIndex((m) => m.name === name);
    expect([at('v013_finding_action_due_date'), at('v014_create_decision_event')]).toEqual([at('v012_investigation_status') + 1, at('v012_investigation_status') + 2]);
  });

  it('reads a finding saved before v012 as OPEN, with its figures and links as they were', async () => {
    expect(await finding(OLD)).toMatchObject({
      status: 'OPEN',
      ownerAccountId: null,
      statusChangedBy: null,
      statusChangedAt: null,
      createdBy: null,
      eventSeq: 0,
      baseline: 0.1817,
      current: 0.2775,
      createdAt: '2026-11-30 07:50:12',
      confluencePageIds: ['131073'],
      jiraIssueKeys: ['LEO-12'],
    });
    expect(parseFindingList(await runner.read<FindingRow>(listFindingsQuery())).findings.map((f) => f.status)).toEqual(['OPEN']);
    // Saving it again (as the page's "Save as finding" would) keeps the row: who opened it stays unknown.
    await runner.write(saveFinding(OLD, 'acc-9'));
    expect(await finding(OLD)).toMatchObject({ createdBy: null, createdAt: '2026-11-30 07:50:12' });
    // It can be decided like any other, and its event holds the links it had.
    const result = await changeStatus(runner, confirm(OLD), idFor);
    expect(result).toMatchObject({ ok: true, finding: { status: 'CONFIRMED', eventSeq: 1 }, event: { evidence: { pages: ['131073'], issues: ['LEO-12'], followUps: [], explanationStepId: null } } });
  });

  it('changes the status once when two people decide at once, with one event', async () => {
    await runner.write(saveFinding(RACE));
    const results = await Promise.all([
      changeStatus(runner, confirm(RACE), idFor),
      changeStatus(runnerOn(other), confirm(RACE, { to: 'DISMISSED', reason: 'Noise.', actorAccountId: 'acc-3' }), idFor),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const lost = results.find((r) => !r.ok)!;
    // CONFLICT when both read it OPEN; NOT_ALLOWED if the second read it after the first had finished.
    expect(['CONFLICT', 'NOT_ALLOWED']).toContain(!lost.ok && lost.why);
    const won = results.find((r) => r.ok)!;
    const [event, ...rest] = await events(RACE);
    expect(rest).toEqual([]);
    const now = await finding(RACE);
    expect(now).toMatchObject({ status: event!.to, statusChangedBy: event!.actorAccountId, eventSeq: 1 });
    expect(won.ok && won.event).toEqual(event);
    expect(!lost.ok && lost.why !== 'NOT_FOUND' && lost.finding).toEqual(now);
  });

  it('stores one of two events written at once for the same change, and the row follows it once', async () => {
    await runner.write(saveFinding(CLICK));
    const event = (to: 'CONFIRMED' | 'DISMISSED', actor: string): DecisionEvent => ({
      eventId: idFor(eventKey(CLICK, 0)),
      findingId: CLICK,
      actionId: null,
      kind: 'STATUS',
      seq: 0,
      from: 'OPEN',
      to,
      actorAccountId: actor,
      reason: 'Decided.',
      evidence: { pages: [], issues: [], followUps: [], explanationStepId: null },
      createdAt: '2026-12-03 02:00:00',
    });
    // Both statements at the database at once, on two connections, as two resolver calls would have.
    const a = insertEventStatement(event('CONFIRMED', 'acc-2'));
    const b = insertEventStatement(event('DISMISSED', 'acc-3'));
    await Promise.all([db.connection.execute(a.query, a.params as never[]), other.execute(b.query, b.params as never[])]);
    const [stored, ...rest] = await events(CLICK);
    expect(rest).toEqual([]);
    const follow = followEventStatement(stored!);
    const changed = await Promise.all([
      runner.write(follow),
      other.execute(follow.query, follow.params as never[]).then(([r]) => (r as { affectedRows: number }).affectedRows),
    ]);
    expect(changed.sort()).toEqual([0, 1]);
    expect(await runner.write(follow)).toBe(0);
    expect(await finding(CLICK)).toMatchObject({ status: stored!.to, statusChangedBy: stored!.actorAccountId, eventSeq: 1 });
    // The same click again (a retry of the whole change) adds nothing: it is no longer OPEN.
    expect(await changeStatus(runner, confirm(CLICK, { to: stored!.to }), idFor)).toMatchObject({ ok: false, why: 'NOT_ALLOWED' });
    expect(await events(CLICK)).toHaveLength(1);
  });

  it('never leaves a status without its event: a change that stopped after its event is finished on the next read', async () => {
    await runner.write(saveFinding(STOP));
    let stop = true;
    const stopping: SqlRunner = {
      read: runner.read,
      write: async (s) => {
        if (stop && s.query.startsWith('UPDATE risk_finding')) {
          stop = false;
          throw new Error('The app stopped');
        }
        return runner.write(s);
      },
    };
    await expect(changeStatus(stopping, confirm(STOP), idFor)).rejects.toThrow('The app stopped');
    expect(await finding(STOP)).toMatchObject({ status: 'OPEN', eventSeq: 0 });
    expect(await events(STOP)).toHaveLength(1);
    // Someone else's change arrives next: the stopped one is finished first, so theirs is judged from CONFIRMED.
    expect(await changeStatus(runner, confirm(STOP, { to: 'DISMISSED', reason: 'Noise.', actorAccountId: 'acc-3' }), idFor)).toMatchObject({ ok: false, why: 'NOT_ALLOWED', finding: { status: 'CONFIRMED', statusChangedBy: 'acc-2', eventSeq: 1 } });
    expect(await settle(runner, STOP, idFor)).toMatchObject({ status: 'CONFIRMED', eventSeq: 1 });
    expect(await events(STOP)).toHaveLength(1);
  });

  it('has exactly one event for every change over an investigation\'s life, each with who, when, from and to', async () => {
    await runner.write(saveFinding(LIFE));
    const at = (n: number) => `2026-12-03 02:0${n}:00`;
    const steps = [
      await changeOwner(runner, { findingId: LIFE, owner: 'acc-2', actorAccountId: 'acc-2', at: at(0) }, idFor),
      await changeStatus(runner, confirm(LIFE, { at: at(1) }), idFor),
      await changeStatus(runner, confirm(LIFE, { at: at(1) }), idFor), // the same click again
      await changeStatus(runner, confirm(LIFE, { to: 'CLOSED', reason: 'Follow-ups done.', at: at(2) }), idFor),
      await changeStatus(runner, confirm(LIFE, { to: 'DISMISSED', at: at(3) }), idFor), // not from CLOSED
      await changeStatus(runner, confirm(LIFE, { to: 'OPEN', reason: '  ', at: at(3) }), idFor), // no reason
      await changeStatus(runner, confirm(LIFE, { to: 'OPEN', reason: 'New data.', actorAccountId: 'acc-3', at: at(4) }), idFor),
      await changeStatus(runner, confirm(LIFE, { to: 'DISMISSED', reason: 'Seasonal.', actorAccountId: 'acc-3', at: at(5) }), idFor),
      await changeOwner(runner, { findingId: LIFE, owner: null, actorAccountId: 'acc-3', at: at(6) }, idFor),
    ];
    expect(steps.map((r) => (r.ok ? 'ok' : r.why))).toEqual(['ok', 'ok', 'NOT_ALLOWED', 'ok', 'NOT_ALLOWED', 'INVALID', 'ok', 'ok', 'ok']);
    const made = steps.filter((r) => r.ok).length;
    const now = await finding(LIFE);
    expect(now).toMatchObject({ status: 'DISMISSED', ownerAccountId: null, statusChangedBy: 'acc-3', statusChangedAt: at(5), eventSeq: made, createdBy: 'acc-1' });
    const log = (await events(LIFE)).reverse();
    expect(log.map((e) => [e.seq, e.kind, e.from, e.to, e.actorAccountId, e.reason, e.createdAt])).toEqual([
      [0, 'OWNER', null, 'acc-2', 'acc-2', null, at(0)],
      [1, 'STATUS', 'OPEN', 'CONFIRMED', 'acc-2', 'The cap change explains it.', at(1)],
      [2, 'STATUS', 'CONFIRMED', 'CLOSED', 'acc-2', 'Follow-ups done.', at(2)],
      [3, 'STATUS', 'CLOSED', 'OPEN', 'acc-3', 'New data.', at(4)],
      [4, 'STATUS', 'OPEN', 'DISMISSED', 'acc-3', 'Seasonal.', at(5)],
      [5, 'OWNER', 'acc-2', null, 'acc-3', null, at(6)],
    ]);
    // Each event's "from" is the event before it of its kind's "to": the log replays to the row.
    const replay = log.reduce((s, e) => (e.kind === 'STATUS' ? (expect(e.from).toBe(s), e.to!) : s), 'OPEN');
    expect(replay).toBe(now.status);
    const activity = activityOf(now, [], log);
    expect(activity.map((a) => a.kind)).toEqual(['OPENED', 'OWNER', 'STATUS', 'STATUS', 'STATUS', 'STATUS', 'OWNER']);
    // Across every investigation here: as many status and owner events as changes counted on the rows.
    const count = async (query: string) => Number((await db.rows<{ n: number | string }>(query))[0]!.n);
    const total = await count("SELECT COUNT(*) AS n FROM decision_event WHERE kind IN ('STATUS', 'OWNER')");
    expect(total).toBe(await count('SELECT SUM(event_seq) AS n FROM risk_finding'));
    expect(await count('SELECT COUNT(DISTINCT finding_id, seq) AS n FROM decision_event WHERE seq IS NOT NULL')).toBe(total);
  });

  it('writes a follow-up\'s event once, built from its row, and keeps the status event\'s evidence', async () => {
    const f = await finding(LIFE);
    await runner.write(insertActionStatement({ actionId: ACTION, findingId: LIFE, draft: 'POLICY_LIMIT', title: 'Review the cap', description: 'Decide.', proposedBy: 'acc-1', proposedAt: '2026-12-03 03:00:00' }));
    const row = async () => parseAction((await runner.read<ActionRow>(actionQuery(ACTION)))[0]!);
    const proposed = followUpEvent(await row(), 'PROPOSED', f, idFor)!;
    await runner.write(insertEventStatement(proposed));
    await runner.write(insertEventStatement({ ...proposed, actorAccountId: 'acc-7', createdAt: '2026-12-03 03:30:00' }));
    expect(await runner.write(approveActionStatement(ACTION, 'Review the cap', 'Decide.', 'acc-2', '2026-12-03 03:10:00'))).toBe(1);
    const approved = followUpEvent(await row(), 'APPROVED', f, idFor)!;
    await Promise.all([runner.write(insertEventStatement(approved)), runnerOn(other).write(insertEventStatement(approved))]);
    const log = (await events(LIFE)).filter((e) => e.kind === 'FOLLOW_UP');
    expect(log.map((e) => [e.to, e.from, e.actorAccountId, e.createdAt, e.actionId, e.seq])).toEqual([
      ['APPROVED', 'PROPOSED', 'acc-2', '2026-12-03 03:10:00', ACTION, null],
      ['PROPOSED', null, 'acc-1', '2026-12-03 03:00:00', ACTION, null],
    ]);
    // A follow-up's event takes no number: the investigation's count of changes is as it was.
    expect((await finding(LIFE)).eventSeq).toBe(f.eventSeq);
    // A status change now records the follow-up as it stands.
    const reopened = await changeStatus(runner, confirm(LIFE, { to: 'OPEN', reason: 'Look again.', at: '2026-12-03 04:00:00' }), idFor);
    expect(reopened).toMatchObject({ ok: true, event: { evidence: { followUps: [{ actionId: ACTION, status: 'APPROVED', jiraKey: null }] } } });
    const activity = activityOf((await finding(LIFE)), [await row()], await events(LIFE));
    expect(activity.slice(-3).map((a) => [a.kind, a.to, a.logged])).toEqual([['FOLLOW_UP', 'PROPOSED', true], ['FOLLOW_UP', 'APPROVED', true], ['STATUS', 'OPEN', true]]);
  });

  it('reads an investigation\'s events on its index', async () => {
    const s = eventsForFindingQuery(LIFE);
    const plan = await db.rows<Record<string, unknown>>(`EXPLAIN ${s.query}`, s.params as never[]);
    expect(JSON.stringify(plan)).toContain('idx_event_finding');
  });

  it("reads the newest events across the log on created_at's index, and merges each investigation's activity", async () => {
    const s = recentEventsQuery();
    const plan = await db.rows<Record<string, unknown>>(`EXPLAIN ${s.query}`, s.params as never[]);
    expect(JSON.stringify(plan)).toContain('idx_event_created');
    // In the index's order, so no sort over the whole log.
    expect(JSON.stringify(plan)).not.toContain('TopN');
    const { events: recent, more } = parseRecentEvents(await runner.read<EventRow>(s));
    expect(more).toBe(false);
    expect(recent.every((e, i) => i === 0 || e.createdAt <= recent[i - 1]!.createdAt)).toBe(true);
    const ids = [...new Set(recent.map((e) => e.findingId))];
    const actions = (await runner.read<ActionRow>(actionsForFindingsQuery(ids))).map(parseAction);
    expect(actions.map((a) => a.actionId)).toContain(ACTION);
    const findings = await Promise.all(ids.map(finding));
    const history = historyOf(findings, actions, recent);
    // LIFE's lines are its Activity, newest first.
    const life = history.filter((h) => h.findingId === LIFE);
    expect(life).toEqual(activityOf(await finding(LIFE), actions, await events(LIFE)).reverse().map((line) => ({ ...line, findingId: LIFE })));
  });
});
