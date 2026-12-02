// The decision log's statements and rules (src/sql/decisions.ts): which status changes are allowed, the
// reason and the evidence checked, each event's id, the one INSERT, the row following its event, a change
// made once on a small in-memory runner, a follow-up's event built from its row, and the activity merged
// from the log and the rows. The same statements run on TiDB in test/integration/decisions.test.ts.
// The last test reads every source file of core and the app: nothing updates or deletes a decision_event row.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  activityOf,
  changeOwner,
  changeStatus,
  checkEvidence,
  checkReason,
  eventKey,
  eventQuery,
  eventsForFindingQuery,
  EVENT_KINDS,
  followEventStatement,
  followUpEvent,
  followUpEventKey,
  historyCutoff,
  historyOf,
  insertEventStatement,
  MAX_EVENTS,
  MAX_REASON,
  MAX_RECENT_EVENTS,
  NO_EVIDENCE,
  parseEvent,
  parseEventList,
  parseRecentEvents,
  recentEventsQuery,
  settle,
  STATUS_CHANGES,
  type DecisionEvent,
  type EventRow,
} from '../src/sql/decisions';
import { actionsForFindingsQuery, MAX_ACTIONS } from '../src/sql/actions';
import { INVESTIGATION_STATUSES, parseFinding, type Finding, type FindingRow } from '../src/sql/findings';
import type { Statement } from '../src/sql/queries';
import { DATA_TABLES } from '../src/sql/schema';
import type { SqlRunner } from '../src/sql/seed';
import type { FindingAction } from '../src/types';
import { eventRowOf, FINDING_ID, findingRowOf, idFor, saveFinding } from './support/decisions';

const ACTION_ID = '0b7f61c2-1d0a-8c3e-9f2a-4e5d6c7b8a90';
const STEP_ID = '00000000-0000-4000-8000-000000000007';

const statusEvent = (over: Partial<DecisionEvent> = {}): DecisionEvent => ({
  eventId: idFor(eventKey(FINDING_ID, 0)),
  findingId: FINDING_ID,
  actionId: null,
  kind: 'STATUS',
  seq: 0,
  from: 'OPEN',
  to: 'CONFIRMED',
  actorAccountId: 'acc-2',
  reason: 'The UL-v3 cap change explains the rise.',
  evidence: { pages: ['131073'], issues: ['LEO-12'], followUps: [{ actionId: ACTION_ID, status: 'CREATED', jiraKey: 'LEO-395' }], explanationStepId: STEP_ID },
  createdAt: '2026-12-03 02:00:00',
  ...over,
});

const action = (over: Partial<FindingAction> = {}): FindingAction => ({
  actionId: ACTION_ID,
  findingId: FINDING_ID,
  title: 'Review the cap',
  description: 'Decide.',
  draft: 'POLICY_LIMIT',
  ownerAccountId: null,
  status: 'PROPOSED',
  jiraKey: null,
  proposedBy: 'acc-1',
  proposedAt: '2026-12-02 01:18:00',
  approvedBy: null,
  approvedAt: null,
  dueDate: null,
  ...over,
});

/** The statements `decisions.ts` runs, on rows in memory. `stopAfterEvent` fails the row's UPDATE once. */
function memory(options: { stopAfterEvent?: boolean } = {}) {
  const findings = new Map<string, FindingRow>();
  const events = new Map<string, EventRow>();
  const log: string[] = [];
  let stop = options.stopAfterEvent ?? false;
  const runner: SqlRunner = {
    write: async (s: Statement) => {
      const p = s.params as unknown[];
      log.push(s.query.split(/\s+/).slice(0, 3).join(' '));
      if (s.query.startsWith('INSERT INTO risk_finding')) {
        const row = findingRowOf(s);
        if (!findings.has(row.finding_id)) findings.set(row.finding_id, row);
        return 1;
      }
      if (s.query.startsWith('INSERT INTO decision_event')) {
        const row = eventRowOf(s);
        if (events.has(row.event_id)) return 0;
        events.set(row.event_id, row);
        return 1;
      }
      if (s.query.startsWith('UPDATE risk_finding SET status = ?')) {
        if (stop) {
          stop = false;
          throw new Error('The app stopped');
        }
        const [status, by, at, next, id, seq] = p as unknown as [string, string, string, number, string, number];
        const row = findings.get(id);
        if (!row || row.event_seq !== seq) return 0;
        Object.assign(row, { status, status_changed_by: by, status_changed_at: at, event_seq: next });
        return 1;
      }
      if (s.query.startsWith('UPDATE risk_finding SET owner_account_id = ?')) {
        const [owner, next, id, seq] = p as unknown as [string | null, number, string, number];
        const row = findings.get(id);
        if (!row || row.event_seq !== seq) return 0;
        Object.assign(row, { owner_account_id: owner, event_seq: next });
        return 1;
      }
      throw new Error(`Unexpected write: ${s.query}`);
    },
    read: async <T>(s: Statement) => {
      const [id] = s.params as string[];
      if (s.query.includes('FROM risk_finding')) return [findings.get(id!)].filter(Boolean).map((r) => ({ ...r })) as T[];
      if (s.query.includes('FROM decision_event WHERE event_id')) return [events.get(id!)].filter(Boolean) as T[];
      if (s.query.includes('FROM finding_action') || s.query.includes('FROM agent_step')) return [];
      throw new Error(`Unexpected read: ${s.query}`);
    },
  };
  return { runner, findings, events, log };
}

describe('an investigation\'s status', () => {
  it('moves only where the rules allow, and every status is covered', () => {
    expect(Object.keys(STATUS_CHANGES).sort()).toEqual([...INVESTIGATION_STATUSES].sort());
    expect(STATUS_CHANGES).toEqual({ OPEN: ['CONFIRMED', 'DISMISSED'], CONFIRMED: ['CLOSED', 'OPEN'], DISMISSED: ['OPEN'], CLOSED: ['OPEN'] });
    for (const [from, tos] of Object.entries(STATUS_CHANGES)) expect(tos).not.toContain(from);
  });

  it('needs a reason, tidied as a follow-up\'s text is', () => {
    expect(checkReason('  The cap\u0000 change \r\n\r\n\r\n\r\n explains   it. ')).toBe('The cap change\n\nexplains it.');
    expect(checkReason('')).toEqual({ error: 'Write a reason for this decision.' });
    expect(checkReason(' \n\t ')).toEqual({ error: 'Write a reason for this decision.' });
    expect(checkReason(undefined)).toEqual({ error: 'Write a reason for this decision.' });
    expect(checkReason('x'.repeat(MAX_REASON))).toHaveLength(MAX_REASON);
    expect(checkReason('x'.repeat(MAX_REASON + 1))).toEqual({ error: 'Keep the reason to 2,000 characters.' });
  });
});

describe('a decision event', () => {
  it('has an id made from its investigation and number, or from its follow-up and the status reached', () => {
    expect(eventKey(FINDING_ID, 0)).toBe(`["decision_event","${FINDING_ID}",0]`);
    expect(eventKey(FINDING_ID, 1)).not.toBe(eventKey(FINDING_ID, 0));
    expect(followUpEventKey(ACTION_ID, 'APPROVED')).toBe(`["decision_event","${ACTION_ID}","APPROVED"]`);
    expect(() => eventKey('nope', 0)).toThrow(/finding id/);
    expect(() => eventKey(FINDING_ID, -1)).toThrow(/number/);
    expect(() => eventKey(FINDING_ID, 0.5)).toThrow(/number/);
    expect(() => followUpEventKey(ACTION_ID, 'DONE' as never)).toThrow(/status/);
    expect(() => followUpEventKey('nope', 'APPROVED')).toThrow(/action id/);
  });

  it('is written by one INSERT that keeps a row already there, with every value bound', () => {
    const s = insertEventStatement(statusEvent());
    expect(s.query).toBe(`INSERT INTO decision_event (event_id, finding_id, action_id, kind, seq, from_value, to_value, actor_account_id, reason, evidence_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON DUPLICATE KEY UPDATE event_id = event_id`);
    expect(s.params).toEqual([
      idFor(eventKey(FINDING_ID, 0)),
      FINDING_ID,
      null,
      'STATUS',
      0,
      'OPEN',
      'CONFIRMED',
      'acc-2',
      'The UL-v3 cap change explains the rise.',
      `{"pages":["131073"],"issues":["LEO-12"],"followUps":[{"actionId":"${ACTION_ID}","status":"CREATED","jiraKey":"LEO-395"}],"explanationStepId":"${STEP_ID}"}`,
      '2026-12-03 02:00:00',
    ]);
  });

  it('is refused when it does not hold what its kind promises', () => {
    const bad = (over: Partial<DecisionEvent>) => () => insertEventStatement(statusEvent(over));
    expect(bad({ eventId: 'x' })).toThrow(/event id/);
    expect(bad({ findingId: 'x' })).toThrow(/finding id/);
    expect(bad({ kind: 'OTHER' as never })).toThrow(/kind/);
    expect(bad({ actorAccountId: 'a b' })).toThrow(/account/);
    expect(bad({ createdAt: '2026-12-03T02:00:00Z' })).toThrow(/time/);
    expect(bad({ to: 'CLOSED' })).toThrow(/Not a status change: OPEN to CLOSED/);
    expect(bad({ from: 'OPEN', to: 'OPEN' })).toThrow(/Not a status change/);
    expect(bad({ reason: null })).toThrow(/reason/);
    expect(bad({ reason: '  untidy ' })).toThrow(/reason/);
    expect(bad({ seq: null })).toThrow(/number/);
    expect(bad({ actionId: ACTION_ID })).toThrow(/follow-up/);
    expect(bad({ evidence: { ...NO_EVIDENCE, pages: ['<script>'] } })).toThrow(/pages/);
    expect(bad({ kind: 'OWNER', reason: null, from: null, to: null })).toThrow(/another owner/);
    expect(bad({ kind: 'OWNER', reason: 'why', from: null, to: 'acc-3' })).toThrow(/reason/);
    expect(bad({ kind: 'OWNER', reason: null, from: null, to: 'not an account' })).toThrow(/owner/);
    expect(bad({ kind: 'FOLLOW_UP', reason: null, seq: null, actionId: null })).toThrow(/follow-up/);
    expect(bad({ kind: 'FOLLOW_UP', reason: null, seq: null, actionId: ACTION_ID, from: 'PROPOSED', to: 'DONE' })).toThrow(/status/);
    expect(insertEventStatement(statusEvent({ kind: 'OWNER', reason: null, from: null, to: 'acc-3', evidence: NO_EVIDENCE })).params[3]).toBe('OWNER');
  });

  it('holds only evidence of the shape the tables hold', () => {
    expect(checkEvidence({})).toEqual(NO_EVIDENCE);
    expect(checkEvidence(statusEvent().evidence)).toEqual(statusEvent().evidence);
    expect(() => checkEvidence(null)).toThrow(/object/);
    expect(() => checkEvidence([])).toThrow(/object/);
    expect(() => checkEvidence({ issues: ['leo-1'] })).toThrow(/issues/);
    expect(() => checkEvidence({ pages: Array.from({ length: 26 }, (_, i) => String(i)) })).toThrow(/pages/);
    expect(() => checkEvidence({ followUps: [{ actionId: 'x', status: 'CREATED' }] })).toThrow(/follow-up/);
    expect(() => checkEvidence({ followUps: [{ actionId: ACTION_ID, status: 'DONE' }] })).toThrow(/follow-up/);
    expect(() => checkEvidence({ followUps: [{ actionId: ACTION_ID, status: 'CREATED', jiraKey: 'x' }] })).toThrow(/issue/);
    expect(() => checkEvidence({ explanationStepId: 'x' })).toThrow(/explanation/);
  });

  it('is read by id and newest first for an investigation, one row past the cap, and checked', () => {
    expect(eventQuery(idFor('a'))).toEqual({ query: expect.stringMatching(/FROM decision_event WHERE event_id = \? LIMIT 2$/), params: [idFor('a')] });
    expect(eventsForFindingQuery(FINDING_ID)).toEqual({
      query: expect.stringMatching(new RegExp(`FROM decision_event WHERE finding_id = \\? ORDER BY created_at DESC, event_id LIMIT ${MAX_EVENTS + 1}$`)),
      params: [FINDING_ID],
    });
    expect(() => eventQuery('x')).toThrow(/event id/);
    expect(() => eventsForFindingQuery('x')).toThrow(/finding id/);
    const e = statusEvent();
    const row: EventRow = { ...eventRowOf(insertEventStatement(e)), seq: '0', created_at: '2026-12-03T02:00:00.000Z' };
    expect(parseEvent(row)).toEqual(e);
    expect(() => parseEvent({ ...row, kind: 'OTHER' })).toThrow(/kind/);
    expect(() => parseEvent({ ...row, evidence_json: '{"pages":[1]}' })).toThrow(/pages/);
    expect(() => parseEvent({ ...row, evidence_json: 'not json' })).toThrow();
    // The caps are for new events: a stored one with more than today's caps is still read.
    const big = JSON.stringify({ pages: Array.from({ length: 60 }, (_, i) => String(i)), followUps: Array.from({ length: 30 }, () => ({ actionId: ACTION_ID, status: 'CREATED', jiraKey: null })) });
    expect(parseEvent({ ...row, evidence_json: big }).evidence.pages).toHaveLength(60);
    expect(() => followEventStatement(parseEvent({ ...row, evidence_json: big }))).not.toThrow();
    expect(() => insertEventStatement(parseEvent({ ...row, evidence_json: big }))).toThrow(/Invalid evidence/);
    const many = Array.from({ length: MAX_EVENTS + 1 }, () => row);
    expect(parseEventList(many)).toMatchObject({ more: true });
    expect(parseEventList(many).events).toHaveLength(MAX_EVENTS);
    expect(EVENT_KINDS).toEqual(['STATUS', 'OWNER', 'FOLLOW_UP']);
  });

  it('is followed by its row only while the row is at its number', () => {
    expect(followEventStatement(statusEvent({ seq: 3, eventId: idFor(eventKey(FINDING_ID, 3)) }))).toEqual({
      query: 'UPDATE risk_finding SET status = ?, status_changed_by = ?, status_changed_at = ?, event_seq = ? WHERE finding_id = ? AND event_seq = ?',
      params: ['CONFIRMED', 'acc-2', '2026-12-03 02:00:00', 4, FINDING_ID, 3],
    });
    expect(followEventStatement(statusEvent({ kind: 'OWNER', reason: null, from: 'acc-1', to: null, evidence: NO_EVIDENCE }))).toEqual({
      query: 'UPDATE risk_finding SET owner_account_id = ?, event_seq = ? WHERE finding_id = ? AND event_seq = ?',
      params: [null, 1, FINDING_ID, 0],
    });
    expect(() => followEventStatement(statusEvent({ kind: 'FOLLOW_UP', reason: null, seq: null, actionId: ACTION_ID, from: null, to: 'PROPOSED' }))).toThrow(/no investigation/);
  });
});

describe('changing an investigation', () => {
  const confirm = { findingId: FINDING_ID, to: 'CONFIRMED' as const, reason: ' The cap change explains it. ', actorAccountId: 'acc-2', at: '2026-12-03 02:00:00' };

  it('writes the event first, then the row, with the reason tidied and who and when', async () => {
    const db = memory();
    await db.runner.write(saveFinding());
    const result = await changeStatus(db.runner, confirm, idFor);
    expect(result).toMatchObject({ ok: true, finding: { status: 'CONFIRMED', statusChangedBy: 'acc-2', statusChangedAt: '2026-12-03 02:00:00', eventSeq: 1, createdBy: 'acc-1' }, event: { seq: 0, from: 'OPEN', to: 'CONFIRMED', reason: 'The cap change explains it.', evidence: NO_EVIDENCE } });
    expect(db.log.slice(1)).toEqual(['INSERT INTO decision_event', 'UPDATE risk_finding SET']);
    expect(db.events.size).toBe(1);
  });

  it('refuses what is not there, has no reason or is not allowed, and writes nothing', async () => {
    const db = memory();
    await db.runner.write(saveFinding());
    expect(await changeStatus(db.runner, { ...confirm, findingId: 'x' }, idFor)).toEqual({ ok: false, why: 'NOT_FOUND' });
    expect(await changeStatus(db.runner, { ...confirm, findingId: idFor('other') }, idFor)).toEqual({ ok: false, why: 'NOT_FOUND' });
    expect(await changeStatus(db.runner, { ...confirm, reason: '  ' }, idFor)).toMatchObject({ ok: false, why: 'INVALID', message: 'Write a reason for this decision.' });
    expect(await changeStatus(db.runner, { ...confirm, to: 'CLOSED' }, idFor)).toMatchObject({ ok: false, why: 'NOT_ALLOWED', finding: { status: 'OPEN' } });
    expect(await changeStatus(db.runner, { ...confirm, to: 'OPEN' }, idFor)).toMatchObject({ ok: false, why: 'NOT_ALLOWED' });
    expect(await changeStatus(db.runner, { ...confirm, to: 'DONE' as never }, idFor)).toMatchObject({ ok: false, why: 'NOT_ALLOWED' });
    expect(await changeOwner(db.runner, { findingId: FINDING_ID, owner: 'a b', actorAccountId: 'acc-2', at: confirm.at }, idFor)).toMatchObject({ ok: false, why: 'INVALID' });
    expect(await changeOwner(db.runner, { findingId: FINDING_ID, owner: null, actorAccountId: 'acc-2', at: confirm.at }, idFor)).toMatchObject({ ok: false, why: 'NOT_ALLOWED' });
    expect(db.events.size).toBe(0);
    expect(db.log).toHaveLength(1);
  });

  it('tells the second of two people that someone else changed it first, and the same click twice that it is done', async () => {
    const db = memory();
    await db.runner.write(saveFinding());
    // Both read the investigation at number 0; the first's change lands just before the second's event is written.
    let first: unknown;
    const racing: SqlRunner = {
      read: db.runner.read,
      write: async (st: Statement) => {
        if (st.query.startsWith('INSERT INTO decision_event') && first === undefined) first = await changeStatus(db.runner, confirm, idFor);
        return db.runner.write(st);
      },
    };
    const second = await changeStatus(racing, { ...confirm, to: 'DISMISSED', reason: 'Noise.', actorAccountId: 'acc-3' }, idFor);
    expect(first).toMatchObject({ ok: true });
    expect(second).toMatchObject({ ok: false, why: 'CONFLICT', finding: { status: 'CONFIRMED', statusChangedBy: 'acc-2', eventSeq: 1 } });
    expect(db.events.size).toBe(1);
    expect([...db.events.values()][0]).toMatchObject({ to_value: 'CONFIRMED', actor_account_id: 'acc-2' });
    // The same click twice (the same person, reason and second) is one event, and both are told it is done.
    const again = memory();
    await again.runner.write(saveFinding());
    let one: unknown;
    const twice: SqlRunner = {
      read: again.runner.read,
      write: async (st: Statement) => {
        if (st.query.startsWith('INSERT INTO decision_event') && one === undefined) one = await changeStatus(again.runner, confirm, idFor);
        return again.runner.write(st);
      },
    };
    expect(await changeStatus(twice, confirm, idFor)).toMatchObject({ ok: true, finding: { status: 'CONFIRMED', eventSeq: 1 } });
    expect(again.events.size).toBe(1);
  });

  it('finishes a change that stopped between its event and its row, on the next read', async () => {
    const db = memory({ stopAfterEvent: true });
    await db.runner.write(saveFinding());
    await expect(changeStatus(db.runner, confirm, idFor)).rejects.toThrow('The app stopped');
    expect(db.events.size).toBe(1);
    expect(db.findings.get(FINDING_ID)).toMatchObject({ status: 'OPEN', event_seq: 0 });
    expect(await settle(db.runner, FINDING_ID, idFor)).toMatchObject({ status: 'CONFIRMED', statusChangedBy: 'acc-2', eventSeq: 1 });
    // Settled again, nothing more is written; the next change takes the next number.
    const writes = db.log.length;
    await settle(db.runner, FINDING_ID, idFor);
    expect(db.log).toHaveLength(writes);
    expect(await settle(db.runner, idFor('none'), idFor)).toBeNull();
    expect(await changeStatus(db.runner, { ...confirm, to: 'CLOSED', reason: 'Done.' }, idFor)).toMatchObject({ ok: true, event: { seq: 1, from: 'CONFIRMED', to: 'CLOSED' } });
    expect(db.events.size).toBe(2);
  });

  it('logs an owner change the same way, in the same sequence', async () => {
    const db = memory();
    await db.runner.write(saveFinding());
    expect(await changeOwner(db.runner, { findingId: FINDING_ID, owner: 'acc-2', actorAccountId: 'acc-2', at: '2026-12-03 01:00:00' }, idFor)).toMatchObject({
      ok: true,
      finding: { ownerAccountId: 'acc-2', status: 'OPEN', statusChangedBy: null, eventSeq: 1 },
      event: { kind: 'OWNER', seq: 0, from: null, to: 'acc-2', reason: null },
    });
    expect(await changeOwner(db.runner, { findingId: FINDING_ID, owner: 'acc-2', actorAccountId: 'acc-2', at: '2026-12-03 01:01:00' }, idFor)).toMatchObject({ ok: false, why: 'NOT_ALLOWED' });
    expect(await changeStatus(db.runner, confirm, idFor)).toMatchObject({ ok: true, event: { seq: 1 }, finding: { ownerAccountId: 'acc-2', eventSeq: 2 } });
    expect(await changeOwner(db.runner, { findingId: FINDING_ID, owner: null, actorAccountId: 'acc-3', at: '2026-12-03 03:00:00' }, idFor)).toMatchObject({ ok: true, event: { seq: 2, from: 'acc-2', to: null }, finding: { ownerAccountId: null, status: 'CONFIRMED' } });
  });
});

describe('a follow-up\'s event', () => {
  const finding = { findingId: FINDING_ID, confluencePageIds: ['131073'], jiraIssueKeys: ['LEO-12'] };

  it('is built from the row: who proposed, approved or rejected it and when', () => {
    expect(followUpEvent(action(), 'PROPOSED', finding, idFor)).toEqual({
      eventId: idFor(followUpEventKey(ACTION_ID, 'PROPOSED')),
      findingId: FINDING_ID,
      actionId: ACTION_ID,
      kind: 'FOLLOW_UP',
      seq: null,
      from: null,
      to: 'PROPOSED',
      actorAccountId: 'acc-1',
      reason: null,
      evidence: { pages: ['131073'], issues: ['LEO-12'], followUps: [{ actionId: ACTION_ID, status: 'PROPOSED', jiraKey: null }], explanationStepId: null },
      createdAt: '2026-12-02 01:18:00',
    });
    const approved = action({ status: 'APPROVED', approvedBy: 'acc-2', approvedAt: '2026-12-02 01:20:00' });
    expect(followUpEvent(approved, 'APPROVED', finding, idFor)).toMatchObject({ from: 'PROPOSED', to: 'APPROVED', actorAccountId: 'acc-2', createdAt: '2026-12-02 01:20:00' });
    const rejected = action({ status: 'REJECTED', approvedBy: 'acc-3', approvedAt: '2026-12-02 01:21:00' });
    expect(followUpEvent(rejected, 'REJECTED', finding, idFor)).toMatchObject({ from: 'PROPOSED', to: 'REJECTED', actorAccountId: 'acc-3' });
    const created = action({ status: 'CREATED', jiraKey: 'LEO-395', approvedBy: 'acc-2', approvedAt: '2026-12-02 01:20:00' });
    expect(followUpEvent(created, 'CREATED', finding, idFor, { actorAccountId: 'acc-2', at: '2026-12-02 01:20:05' })).toMatchObject({
      from: 'APPROVED',
      to: 'CREATED',
      createdAt: '2026-12-02 01:20:05',
      evidence: { followUps: [{ status: 'CREATED', jiraKey: 'LEO-395' }] },
    });
    // An approval's event can still be written once the issue exists (a retry after a failed write).
    expect(followUpEvent(created, 'APPROVED', finding, idFor)).toMatchObject({ to: 'APPROVED', actorAccountId: 'acc-2' });
    for (const e of [followUpEvent(action(), 'PROPOSED', finding, idFor)!, followUpEvent(created, 'CREATED', finding, idFor, { actorAccountId: 'acc-2', at: '2026-12-02 01:20:05' })!]) {
      expect(() => insertEventStatement(e)).not.toThrow();
    }
  });

  it('is not made for a status the row has not reached, or when the row does not say who', () => {
    expect(followUpEvent(action(), 'APPROVED', finding, idFor)).toBeNull();
    expect(followUpEvent(action({ status: 'REJECTED', approvedBy: 'acc-3', approvedAt: '2026-12-02 01:21:00' }), 'APPROVED', finding, idFor)).toBeNull();
    expect(followUpEvent(action({ status: 'CREATED', jiraKey: 'LEO-395' }), 'CREATED', finding, idFor)).toBeNull();
    expect(followUpEvent(action({ proposedBy: null }), 'PROPOSED', finding, idFor)).toBeNull();
    expect(() => followUpEvent(action({ findingId: idFor('other') }), 'PROPOSED', finding, idFor)).toThrow(/another finding/);
  });
});

describe('an investigation\'s activity', () => {
  const finding = (over: Partial<FindingRow> = {}): Finding => {
    return parseFinding({ ...findingRowOf(saveFinding()), ...over });
  };

  it('starts with when it was opened, then each event, oldest first', () => {
    const f = finding();
    const owner = statusEvent({ kind: 'OWNER', reason: null, from: null, to: 'acc-2', evidence: NO_EVIDENCE, createdAt: '2026-12-03 02:00:00' });
    const confirmed = statusEvent({ seq: 1, eventId: idFor(eventKey(FINDING_ID, 1)), createdAt: '2026-12-03 02:00:00' });
    const proposed = followUpEvent(action(), 'PROPOSED', f, idFor)!;
    // Newest first, as the query returns them; two in the same second keep their numbers' order.
    const activity = activityOf(f, [action()], [confirmed, owner, proposed, statusEvent({ findingId: idFor('other') })]);
    expect(activity.map((a) => [a.at, a.kind, a.from, a.to, a.actorAccountId, a.logged])).toEqual([
      ['2026-12-01 02:00:00', 'OPENED', null, 'OPEN', 'acc-1', false],
      ['2026-12-02 01:18:00', 'FOLLOW_UP', null, 'PROPOSED', 'acc-1', true],
      ['2026-12-03 02:00:00', 'OWNER', null, 'acc-2', 'acc-2', true],
      ['2026-12-03 02:00:00', 'STATUS', 'OPEN', 'CONFIRMED', 'acc-2', true],
    ]);
    expect(activity[3]).toMatchObject({ reason: 'The UL-v3 cap change explains the rise.', evidence: confirmed.evidence, actionId: null });
    expect(activity[1]).toMatchObject({ actionId: ACTION_ID });
    expect(activity[0]).not.toHaveProperty('order');
  });

  it('keeps status and owner changes in the order of their numbers when two clocks disagree', () => {
    const f = finding();
    const e = (seq: number, from: string, to: string, at: string) => statusEvent({ seq, eventId: idFor(eventKey(FINDING_ID, seq)), from, to, createdAt: at });
    // The reopening (2) was stamped a second before the closing (1) it followed.
    const events = [e(0, 'OPEN', 'CONFIRMED', '2026-12-03 02:00:00'), e(1, 'CONFIRMED', 'CLOSED', '2026-12-03 02:05:01'), e(2, 'CLOSED', 'OPEN', '2026-12-03 02:05:00')];
    const later = action({ proposedAt: '2026-12-03 02:05:00' });
    const activity = activityOf(f, [later], [...events].reverse());
    expect(activity.map((a) => [a.kind, a.to, a.at])).toEqual([
      ['OPENED', 'OPEN', '2026-12-01 02:00:00'],
      ['STATUS', 'CONFIRMED', '2026-12-03 02:00:00'],
      ['FOLLOW_UP', 'PROPOSED', '2026-12-03 02:05:00'],
      ['STATUS', 'CLOSED', '2026-12-03 02:05:01'],
      ['STATUS', 'OPEN', '2026-12-03 02:05:00'],
    ]);
  });

  it('leaves out a row\'s line from before the oldest event read, when the log has more than were read', () => {
    const f = finding();
    const old = action({ status: 'REJECTED', approvedBy: 'acc-2', approvedAt: '2026-12-02 01:21:00' });
    const recent = statusEvent({ createdAt: '2026-12-03 02:00:00' });
    expect(activityOf(f, [old], [recent]).map((a) => a.to)).toEqual(['OPEN', 'PROPOSED', 'REJECTED', 'CONFIRMED']);
    // Its events may be among those not read: the page says there are more.
    expect(activityOf(f, [old], [recent], true).map((a) => a.to)).toEqual(['OPEN', 'CONFIRMED']);
  });

  it('reads a follow-up decided before the log existed from its own row, and never twice', () => {
    const f = finding({ created_by: null });
    const created = action({ status: 'CREATED', jiraKey: 'LEO-395', approvedBy: 'acc-2', approvedAt: '2026-12-02 01:20:00' });
    const rejected = action({ actionId: idFor('b'), status: 'REJECTED', approvedBy: 'acc-2', approvedAt: '2026-12-02 01:21:00' });
    const fromRows = activityOf(f, [created, rejected], []);
    expect(fromRows.map((a) => [a.at, a.to, a.actorAccountId, a.logged, a.actionId === ACTION_ID])).toEqual([
      ['2026-12-01 02:00:00', 'OPEN', null, false, false],
      ['2026-12-02 01:18:00', 'PROPOSED', 'acc-1', false, true],
      ['2026-12-02 01:18:00', 'PROPOSED', 'acc-1', false, false],
      ['2026-12-02 01:20:00', 'APPROVED', 'acc-2', false, true],
      ['2026-12-02 01:20:00', 'CREATED', 'acc-2', false, true],
      ['2026-12-02 01:21:00', 'REJECTED', 'acc-2', false, false],
    ]);
    expect(fromRows.every((a) => a.evidence === null)).toBe(true);
    // With the approval logged, only that line comes from the log; the rest still from the row.
    const approval = followUpEvent(created, 'APPROVED', f, idFor)!;
    const mixed = activityOf(f, [created], [approval]);
    expect(mixed.filter((a) => a.to === 'APPROVED')).toHaveLength(1);
    expect(mixed.map((a) => [a.to, a.logged])).toEqual([['OPEN', false], ['PROPOSED', false], ['APPROVED', true], ['CREATED', false]]);
    // A follow-up of another finding is not this one's activity.
    expect(activityOf(f, [action({ findingId: idFor('other') })], [])).toHaveLength(1);
  });
});

describe('Decision history', () => {
  const finding = (over: Partial<FindingRow> = {}): Finding => parseFinding({ ...findingRowOf(saveFinding()), ...over });
  const OTHER = idFor('other finding');

  it('reads the newest events across the log on the created_at index, one past the cap', () => {
    const q = recentEventsQuery();
    expect(q.query).toMatch(/FROM decision_event USE INDEX \(idx_event_created\) ORDER BY created_at DESC LIMIT 301$/);
    expect(q.params).toEqual([]);
    expect(q.query).not.toMatch(/WHERE/);
    const row = eventRowOf(insertEventStatement(statusEvent()));
    expect(parseRecentEvents(Array.from({ length: MAX_RECENT_EVENTS + 1 }, () => row))).toMatchObject({ more: true });
    expect(parseRecentEvents([row]).events).toEqual([statusEvent()]);
  });

  it('reads the follow-ups of many investigations with bound ids, and refuses a bad list', () => {
    const q = actionsForFindingsQuery([FINDING_ID, OTHER, FINDING_ID]);
    expect(q.params).toEqual([FINDING_ID, OTHER]);
    expect(q.query).toMatch(/WHERE finding_id IN \(\?, \?\) ORDER BY finding_id, proposed_at, action_id LIMIT 41$/);
    expect(2 * MAX_ACTIONS).toBe(40);
    expect(() => actionsForFindingsQuery([])).toThrow();
    expect(() => actionsForFindingsQuery(["x' OR 1=1"])).toThrow();
    expect(() => actionsForFindingsQuery(Array.from({ length: 101 }, (_, i) => idFor(`f${i}`)))).toThrow();
  });

  it('is each investigation\'s activity, newest first, interleaved by time without reordering any one', () => {
    const a = finding();
    const b = finding({ finding_id: OTHER, created_at: '2026-12-02 03:00:00' });
    const e = (seq: number, from: string, to: string, at: string) => statusEvent({ seq, eventId: idFor(eventKey(FINDING_ID, seq)), from, to, createdAt: at });
    // The reopening (2) was stamped a second before the closing (1) it followed: Activity keeps 1 before 2.
    const events = [e(0, 'OPEN', 'CONFIRMED', '2026-12-03 02:00:00'), e(1, 'CONFIRMED', 'CLOSED', '2026-12-03 02:05:01'), e(2, 'CLOSED', 'OPEN', '2026-12-03 02:05:00')];
    const bOwner = statusEvent({ findingId: OTHER, eventId: idFor(eventKey(OTHER, 0)), kind: 'OWNER', reason: null, from: null, to: 'acc-3', evidence: NO_EVIDENCE, createdAt: '2026-12-03 02:04:00' });
    const history = historyOf([b, a], [action()], [bOwner, ...events]);
    expect(history.map((h) => [h.findingId === FINDING_ID ? 'a' : 'b', h.kind, h.to])).toEqual([
      ['a', 'STATUS', 'OPEN'],
      ['a', 'STATUS', 'CLOSED'],
      ['b', 'OWNER', 'acc-3'],
      ['a', 'STATUS', 'CONFIRMED'],
      ['b', 'OPENED', 'OPEN'],
      ['a', 'FOLLOW_UP', 'PROPOSED'],
      ['a', 'OPENED', 'OPEN'],
    ]);
    // One investigation's lines are exactly its Activity, reversed.
    const own = history.filter((h) => h.findingId === FINDING_ID);
    expect(own).toEqual(activityOf(a, [action()], events).reverse().map((line) => ({ ...line, findingId: FINDING_ID })));
  });

  it('shows nothing before the cutoff, and no line read from a row at it', () => {
    const f = finding();
    const old = action({ status: 'REJECTED', approvedBy: 'acc-2', approvedAt: '2026-12-03 02:00:00' });
    const confirmed = statusEvent({ createdAt: '2026-12-03 02:00:00' });
    expect(historyOf([f], [old], [confirmed]).map((h) => h.to)).toEqual(['CONFIRMED', 'REJECTED', 'PROPOSED', 'OPEN']);
    expect(historyOf([f], [old], [confirmed], '2026-12-03 02:00:00').map((h) => h.to)).toEqual(['CONFIRMED']);
    expect(historyOf([finding({ created_at: '2026-12-03 02:00:00' })], [], [], '2026-12-03 02:00:00').map((h) => h.kind)).toEqual(['OPENED']);
  });

  it('cuts at the oldest event read when the log holds more, and at the oldest investigation read when there are more', () => {
    const f = finding();
    const events = [statusEvent({ createdAt: '2026-12-03 02:00:00' }), statusEvent({ createdAt: '2026-12-02 05:00:00' })];
    expect(historyCutoff(events, false, [f], false)).toBeNull();
    expect(historyCutoff(events, true, [f], false)).toBe('2026-12-02 05:00:00');
    expect(historyCutoff(events, false, [f], true)).toBe('2026-12-01 02:00:00');
    // Both: the later of the two, so neither leaves a gap.
    expect(historyCutoff(events, true, [f], true)).toBe('2026-12-02 05:00:00');
    expect(historyCutoff([], true, [], true)).toBeNull();
  });
});

describe('the decision log is append-only', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.(ts|tsx|txt|yml)$/.test(e.name) ? [join(dir, e.name)] : []));
  const files = [...sources(join(root, 'packages/core/src')), ...sources(join(root, 'apps/credenza/src')), join(root, 'apps/credenza/manifest.yml')];
  const text = new Map(files.map((f) => [f.slice(root.length), readFileSync(f, 'utf8')]));

  it('has one statement that writes decision_event, an INSERT, in decisions.ts', () => {
    expect(files.length).toBeGreaterThan(100);
    const writers = [...text].filter(([, t]) => /INSERT\s+INTO\s+decision_event/i.test(t)).map(([f]) => f);
    expect(writers).toEqual(['packages/core/src/sql/decisions.ts']);
    expect(text.get('packages/core/src/sql/decisions.ts')!.match(/INSERT\s+INTO\s+decision_event/gi)).toHaveLength(1);
  });

  it('has no statement that updates, deletes, replaces or empties it', () => {
    const changing = /\b(UPDATE|DELETE\s+FROM|REPLACE\s+INTO|TRUNCATE(\s+TABLE)?|DROP\s+TABLE(\s+IF\s+EXISTS)?|ALTER\s+TABLE|RENAME\s+TABLE)\s+`?decision_event\b/i;
    for (const [file, t] of text) expect(changing.test(t), file).toBe(false);
    // Its insert keeps a row already there: the duplicate-key clause sets the key to itself and nothing else.
    expect(insertEventStatement(statusEvent()).query).toMatch(/ON DUPLICATE KEY UPDATE event_id = event_id$/);
  });

  it('is not among the tables a statement names from a variable', () => {
    // The only statements whose table is not written out are the seed's, over DATA_TABLES.
    const dynamic = [...text].filter(([, t]) => /\b(UPDATE|DELETE\s+FROM|REPLACE\s+INTO|TRUNCATE(\s+TABLE)?|DROP\s+TABLE)\s+\$\{/i.test(t)).map(([f]) => f);
    expect(dynamic).toEqual(['packages/core/src/sql/seed.ts']);
    expect(DATA_TABLES).not.toContain('decision_event' as never);
  });
});
