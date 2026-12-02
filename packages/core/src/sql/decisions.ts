/**
 * The decision log (`decision_event`, Phase 5, task 1): one row for every change to an investigation (its
 * status, its owner) or to one of its follow-ups (proposed, approved, rejected, created), with who, when,
 * from and to, the reason, and what the investigation held at that moment. Append-only: `insertEventStatement`
 * is the only write to the table, and nothing here or in the app updates or deletes a row.
 *
 * Forge SQL has no transactions, so the order of an event and the row it describes is chosen for what a
 * stop in between leaves behind:
 *
 * - A status or owner change writes its event first. The event's id is made from the investigation and
 *   the change's number (`risk_finding.event_seq`), so of two changes at once one event lands, and the other
 *   caller reads back an event that is not theirs. The row then follows its event with one conditional
 *   UPDATE (`WHERE event_seq = ?`). If the app stops between the two, `settle` finishes the UPDATE from the
 *   event the next time the investigation is read or changed, so a status never changes without its reason
 *   on record.
 * - A follow-up keeps `actions.ts`'s conditional UPDATEs as its gate. Its event is written right after one
 *   changes the row, built from that row, with an id made from the follow-up and its new status, so a second
 *   click or a retry writes none. Follow-ups decided before this table existed have no events: `activityOf`
 *   reads them from `finding_action`'s own columns.
 *
 * No database import and no ids made here: the app passes its `SqlRunner` and the function that turns a key
 * into an id (SHA-256, as a finding's), as it does for the seed's `writeChunk`.
 */
import type { FindingAction, FindingActionStatus, InvestigationStatus } from '../types';
import { actionsForFindingQuery, ACTION_STATUSES, isActionId, MAX_ACTIONS, parseActionList, type ActionRow } from './actions';
import { latestExplanationQuery, parseExplanation, type ExplanationRow } from './agent';
import { findingQuery, INVESTIGATION_STATUSES, isFindingId, MAX_FINDING_ISSUES, MAX_FINDING_PAGES, parseFinding, type Finding, type FindingRow } from './findings';
import { limitClause, sqlNumber, type Statement } from './queries';
import type { SqlRunner } from './seed';

/** The statuses an investigation may move to from each one. Every change needs a written reason. */
export const STATUS_CHANGES: Readonly<Record<InvestigationStatus, readonly InvestigationStatus[]>> = {
  OPEN: ['CONFIRMED', 'DISMISSED'],
  CONFIRMED: ['CLOSED', 'OPEN'],
  DISMISSED: ['OPEN'],
  CLOSED: ['OPEN'],
};

export const isInvestigationStatus = (value: unknown): value is InvestigationStatus => (INVESTIGATION_STATUSES as readonly unknown[]).includes(value);

export const EVENT_KINDS = ['STATUS', 'OWNER', 'FOLLOW_UP'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** The longest reason a status change takes. */
export const MAX_REASON = 2_000;
/** The most events an investigation's activity reads; one row past it is read so the page can say there are more. */
export const MAX_EVENTS = 200;

const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const PAGE_ID = /^\d{1,20}$/;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,30}-\d{1,10}$/;

export const isAccountId = (value: unknown): value is string => typeof value === 'string' && ACCOUNT_ID.test(value);

/**
 * A reason as a person typed it, tidied: control characters dropped, blank lines kept as paragraph breaks,
 * trimmed. `{ error }` says what is wrong, in plain words.
 */
export function checkReason(reason: unknown): string | { error: string } {
  if (typeof reason !== 'string') return { error: 'Write a reason for this decision.' };
  // eslint-disable-next-line no-control-regex
  const controls = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
  const tidy = reason
    .replace(/\r\n?/g, '\n')
    .replace(controls, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (tidy === '') return { error: 'Write a reason for this decision.' };
  if (tidy.length > MAX_REASON) return { error: `Keep the reason to ${MAX_REASON.toLocaleString('en-US')} characters.` };
  return tidy;
}

/** What an investigation held when an event was written, read by the server from its own tables. */
export interface Evidence {
  /** The Confluence policy pages linked to the finding. */
  pages: string[];
  /** The Jira exception tickets linked to the finding. */
  issues: string[];
  /** Each follow-up proposed by then, with its status and its issue once created. */
  followUps: Array<{ actionId: string; status: FindingActionStatus; jiraKey: string | null }>;
  /** The newest explanation the agent saved (`agent_step.step_id`), or null. */
  explanationStepId: string | null;
}

export const NO_EVIDENCE: Evidence = { pages: [], issues: [], followUps: [], explanationStepId: null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Evidence checked field by field: an id or key that isn't the shape the tables hold is refused. The caps
 * are for what is written; a stored event is read with `capped` false, so a cap lowered later never makes
 * a row of the log unreadable.
 */
export function checkEvidence(value: unknown, capped = true): Evidence {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Evidence is not an object');
  const v = value as Record<string, unknown>;
  const list = (x: unknown, what: string, re: RegExp, cap: number): string[] => {
    if (x === undefined) return [];
    if (!Array.isArray(x) || (capped && x.length > cap) || x.some((i) => typeof i !== 'string' || !re.test(i))) throw new Error(`Invalid evidence ${what}`);
    return x as string[];
  };
  const followUps = v.followUps === undefined ? [] : v.followUps;
  if (!Array.isArray(followUps) || (capped && followUps.length > MAX_ACTIONS)) throw new Error('Invalid evidence follow-ups');
  const step = v.explanationStepId ?? null;
  if (step !== null && (typeof step !== 'string' || !UUID.test(step))) throw new Error('Invalid evidence explanation');
  return {
    pages: list(v.pages, 'pages', PAGE_ID, MAX_FINDING_PAGES),
    issues: list(v.issues, 'issues', ISSUE_KEY, MAX_FINDING_ISSUES),
    followUps: followUps.map((f: unknown) => {
      const { actionId, status, jiraKey } = (f ?? {}) as Record<string, unknown>;
      if (!isActionId(actionId) || !ACTION_STATUSES.includes(status as FindingActionStatus)) throw new Error('Invalid evidence follow-up');
      if (jiraKey !== null && jiraKey !== undefined && (typeof jiraKey !== 'string' || !ISSUE_KEY.test(jiraKey))) throw new Error('Invalid evidence issue');
      return { actionId, status: status as FindingActionStatus, jiraKey: (jiraKey as string | null | undefined) ?? null };
    }),
    explanationStepId: step,
  };
}

/** The evidence an investigation holds: its links, its follow-ups and its newest explanation. Pure. */
export function evidenceOf(finding: Pick<Finding, 'confluencePageIds' | 'jiraIssueKeys'>, actions: readonly FindingAction[], explanationStepId: string | null): Evidence {
  return {
    pages: [...finding.confluencePageIds],
    issues: [...finding.jiraIssueKeys],
    followUps: actions.map((a) => ({ actionId: a.actionId, status: a.status, jiraKey: a.jiraKey })),
    explanationStepId,
  };
}

/** One row of the log. */
export interface DecisionEvent {
  eventId: string;
  findingId: string;
  /** The follow-up it is about; null for the investigation's own status and owner. */
  actionId: string | null;
  kind: EventKind;
  /** The change's number among the investigation's status and owner changes; null for a follow-up's. */
  seq: number | null;
  /** A status, an account id, or a follow-up's status; null where there was none before (or none after). */
  from: string | null;
  to: string | null;
  actorAccountId: string;
  reason: string | null;
  evidence: Evidence;
  /** UTC, `YYYY-MM-DD HH:MM:SS`. */
  createdAt: string;
}

/** What makes a status or owner event the one it is: its investigation and its number. */
export function eventKey(findingId: string, seq: number): string {
  if (!isFindingId(findingId)) throw new Error('Invalid finding id');
  if (!Number.isInteger(seq) || seq < 0) throw new Error('Invalid event number');
  return JSON.stringify(['decision_event', findingId, seq]);
}

/** What makes a follow-up's event the one it is: the follow-up and the status it moved to, each reached once. */
export function followUpEventKey(actionId: string, to: FindingActionStatus): string {
  if (!isActionId(actionId)) throw new Error('Invalid action id');
  if (!ACTION_STATUSES.includes(to)) throw new Error(`Unknown status "${String(to)}"`);
  return JSON.stringify(['decision_event', actionId, to]);
}

const COLUMNS = ['event_id', 'finding_id', 'action_id', 'kind', 'seq', 'from_value', 'to_value', 'actor_account_id', 'reason', 'evidence_json', 'created_at'] as const;

function checked(e: DecisionEvent, capped = true): DecisionEvent {
  if (!UUID.test(e.eventId)) throw new Error('Invalid event id');
  if (!isFindingId(e.findingId)) throw new Error('Invalid finding id');
  if (!(EVENT_KINDS as readonly string[]).includes(e.kind)) throw new Error(`Unknown kind "${String(e.kind)}"`);
  if (!ACCOUNT_ID.test(e.actorAccountId)) throw new Error('Invalid account id');
  if (!DATETIME.test(e.createdAt)) throw new Error(`Invalid time "${e.createdAt}"`);
  const followUp = e.kind === 'FOLLOW_UP';
  if (followUp !== (e.actionId !== null) || (e.actionId !== null && !isActionId(e.actionId))) throw new Error("Only a follow-up's event names an action");
  if (followUp !== (e.seq === null) || (e.seq !== null && (!Number.isInteger(e.seq) || e.seq < 0))) throw new Error("Only a status or owner event has a number");
  if (e.kind === 'STATUS') {
    if (!isInvestigationStatus(e.from) || !isInvestigationStatus(e.to) || !STATUS_CHANGES[e.from].includes(e.to)) throw new Error(`Not a status change: ${String(e.from)} to ${String(e.to)}`);
    if (e.reason === null || checkReason(e.reason) !== e.reason) throw new Error('A status change needs a tidied reason');
  } else {
    if (e.reason !== null) throw new Error('Only a status change holds a reason');
    if (e.kind === 'OWNER') {
      for (const v of [e.from, e.to]) if (v !== null && !ACCOUNT_ID.test(v)) throw new Error('Invalid owner');
      if (e.from === e.to) throw new Error('An owner change needs another owner');
    } else {
      if (!ACTION_STATUSES.includes(e.to as FindingActionStatus)) throw new Error(`Unknown status "${String(e.to)}"`);
      if (e.from !== null && !ACTION_STATUSES.includes(e.from as FindingActionStatus)) throw new Error(`Unknown status "${String(e.from)}"`);
    }
  }
  checkEvidence(e.evidence, capped);
  return e;
}

/**
 * Adds one event: the only write to `decision_event`. An event with the same id (the same change, written
 * by another click or a retry) keeps the row already there, as a finding's save does.
 */
export function insertEventStatement(event: DecisionEvent): Statement {
  const e = checked(event);
  return {
    query: `INSERT INTO decision_event (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')})
ON DUPLICATE KEY UPDATE event_id = event_id`,
    params: [e.eventId, e.findingId, e.actionId, e.kind, e.seq, e.from, e.to, e.actorAccountId, e.reason, JSON.stringify(e.evidence), e.createdAt],
  };
}

/** One event by its id. */
export function eventQuery(eventId: string): Statement {
  if (!UUID.test(eventId)) throw new Error('Invalid event id');
  return { query: `SELECT ${COLUMNS.join(', ')} FROM decision_event WHERE event_id = ? ${limitClause(1)}`, params: [eventId] };
}

/** An investigation's events, newest first, one row past the cap (on `idx_event_finding`). */
export function eventsForFindingQuery(findingId: string): Statement {
  if (!isFindingId(findingId)) throw new Error('Invalid finding id');
  return {
    query: `SELECT ${COLUMNS.join(', ')} FROM decision_event WHERE finding_id = ? ORDER BY created_at DESC, event_id ${limitClause(MAX_EVENTS)}`,
    params: [findingId],
  };
}

/** A row of `decision_event`, as Forge SQL returns it (DATETIME as text). */
export interface EventRow {
  event_id: string;
  finding_id: string;
  action_id: string | null;
  kind: string;
  seq: number | string | null;
  from_value: string | null;
  to_value: string | null;
  actor_account_id: string;
  reason: string | null;
  evidence_json: string;
  created_at: string;
}

const orNull = (v: unknown) => (v === null || v === undefined ? null : String(v));

/** A stored row, checked: a kind or evidence the table doesn't promise is refused, not guessed at. */
export function parseEvent(row: EventRow): DecisionEvent {
  const kind = String(row.kind) as EventKind;
  if (!EVENT_KINDS.includes(kind)) throw new Error(`Unknown kind "${row.kind}"`);
  return {
    eventId: String(row.event_id),
    findingId: String(row.finding_id),
    actionId: orNull(row.action_id),
    kind,
    seq: row.seq === null || row.seq === undefined ? null : sqlNumber(row.seq, 'seq'),
    from: orNull(row.from_value),
    to: orNull(row.to_value),
    actorAccountId: String(row.actor_account_id),
    reason: orNull(row.reason),
    evidence: checkEvidence(JSON.parse(String(row.evidence_json)), false),
    createdAt: String(row.created_at).replace('T', ' ').slice(0, 19),
  };
}

/** `eventsForFindingQuery`'s rows: at most the cap, and whether there were more. */
export function parseEventList(rows: readonly EventRow[]): { events: DecisionEvent[]; more: boolean } {
  return { events: rows.slice(0, MAX_EVENTS).map(parseEvent), more: rows.length > MAX_EVENTS };
}

/**
 * Brings the investigation's row up to its event: the status with who and when, or the owner, and the
 * next event's number. Changes no row unless the row is still at the event's number, so running it twice,
 * or from two callers at once, changes it once.
 */
export function followEventStatement(event: DecisionEvent): Statement {
  // The event is a stored one: its evidence is not held to the caps for new events.
  const e = checked(event, false);
  if (e.seq === null) throw new Error("A follow-up's event changes no investigation");
  if (e.kind === 'STATUS') {
    return {
      query: 'UPDATE risk_finding SET status = ?, status_changed_by = ?, status_changed_at = ?, event_seq = ? WHERE finding_id = ? AND event_seq = ?',
      params: [e.to, e.actorAccountId, e.createdAt, e.seq + 1, e.findingId, e.seq],
    };
  }
  return {
    query: 'UPDATE risk_finding SET owner_account_id = ?, event_seq = ? WHERE finding_id = ? AND event_seq = ?',
    params: [e.to, e.seq + 1, e.findingId, e.seq],
  };
}

/** Turns a key (`eventKey`, `followUpEventKey`) into an id; the app hashes it with SHA-256. */
export type IdFor = (key: string) => string;

async function readFinding(runner: SqlRunner, findingId: string): Promise<Finding | null> {
  const [row] = await runner.read<FindingRow>(findingQuery(findingId));
  return row ? parseFinding(row) : null;
}

async function readEvent(runner: SqlRunner, eventId: string): Promise<DecisionEvent | null> {
  const [row] = await runner.read<EventRow>(eventQuery(eventId));
  return row ? parseEvent(row) : null;
}

/** An event can be ahead of its row only by the one change that stopped; a few more are followed in case. */
const MAX_SETTLE = 5;

/**
 * The investigation with its row brought up to its log: when an event exists at the row's next number
 * (the app stopped between writing the event and the row), the row follows it. Returns null when there
 * is no such finding. Safe to call on every read: one read by primary key when nothing is owed.
 */
export async function settle(runner: SqlRunner, findingId: string, idFor: IdFor): Promise<Finding | null> {
  let finding = await readFinding(runner, findingId);
  for (let i = 0; finding && i < MAX_SETTLE; i += 1) {
    const event = await readEvent(runner, idFor(eventKey(finding.findingId, finding.eventSeq)));
    if (!event || event.findingId !== finding.findingId || event.seq !== finding.eventSeq) break;
    await runner.write(followEventStatement(event));
    finding = await readFinding(runner, findingId);
  }
  return finding;
}

/** Why a change was not made. */
export type ChangeRefusal =
  | { ok: false; why: 'NOT_FOUND' }
  /** The reason or the owner is not valid; `message` says so in plain words. */
  | { ok: false; why: 'INVALID'; message: string; finding: Finding }
  /** The status can't move there from where it is, or the owner is already that person. */
  | { ok: false; why: 'NOT_ALLOWED'; finding: Finding }
  /** Someone else changed the investigation first; `finding` is it as it is now. */
  | { ok: false; why: 'CONFLICT'; finding: Finding };

export type ChangeResult = { ok: true; finding: Finding; event: DecisionEvent } | ChangeRefusal;

const sameEvent = (a: DecisionEvent, b: DecisionEvent) =>
  a.kind === b.kind && a.from === b.from && a.to === b.to && a.actorAccountId === b.actorAccountId && a.reason === b.reason && a.createdAt === b.createdAt;

/** Writes the event at the investigation's next number, then has the row follow it. */
async function change(runner: SqlRunner, finding: Finding, event: DecisionEvent): Promise<ChangeResult> {
  await runner.write(insertEventStatement(event));
  const stored = await readEvent(runner, event.eventId);
  if (!stored) throw new Error(`Event ${event.eventId} was not stored`);
  // Whoever's event is stored, the row follows it: `followEventStatement` changes it once.
  await runner.write(followEventStatement(stored));
  const now = await readFinding(runner, finding.findingId);
  if (!now) throw new Error(`Finding ${finding.findingId} is gone`);
  if (!sameEvent(stored, event)) return { ok: false, why: 'CONFLICT', finding: now };
  if (now.eventSeq <= finding.eventSeq) throw new Error(`Finding ${finding.findingId} did not follow its event`);
  return { ok: true, finding: now, event: stored };
}

/** The evidence the investigation holds now: its links, its follow-ups and its newest explanation. */
export async function readEvidence(runner: SqlRunner, finding: Finding): Promise<Evidence> {
  const { actions } = parseActionList(await runner.read<ActionRow>(actionsForFindingQuery(finding.findingId)));
  const [explanation] = await runner.read<ExplanationRow>(latestExplanationQuery(finding.findingId));
  return evidenceOf(finding, actions, explanation ? parseExplanation(explanation).stepId : null);
}

export interface StatusChange {
  findingId: string;
  to: InvestigationStatus;
  reason: unknown;
  /** Who is changing it, from the platform's context; the caller has checked they may. */
  actorAccountId: string;
  /** UTC, `YYYY-MM-DD HH:MM:SS`. */
  at: string;
}

/**
 * Changes an investigation's status: the reason checked, the change allowed from where it stands, the
 * evidence read at that moment, then the event and the row. Of two at once, one is made and the other
 * answers CONFLICT.
 */
export async function changeStatus(runner: SqlRunner, c: StatusChange, idFor: IdFor): Promise<ChangeResult> {
  if (!isFindingId(c.findingId)) return { ok: false, why: 'NOT_FOUND' };
  const finding = await settle(runner, c.findingId, idFor);
  if (!finding) return { ok: false, why: 'NOT_FOUND' };
  const reason = checkReason(c.reason);
  if (typeof reason !== 'string') return { ok: false, why: 'INVALID', message: reason.error, finding };
  if (!isInvestigationStatus(c.to) || !STATUS_CHANGES[finding.status].includes(c.to)) return { ok: false, why: 'NOT_ALLOWED', finding };
  return change(runner, finding, {
    eventId: idFor(eventKey(finding.findingId, finding.eventSeq)),
    findingId: finding.findingId,
    actionId: null,
    kind: 'STATUS',
    seq: finding.eventSeq,
    from: finding.status,
    to: c.to,
    actorAccountId: c.actorAccountId,
    reason,
    evidence: await readEvidence(runner, finding),
    createdAt: c.at,
  });
}

export interface OwnerChange {
  findingId: string;
  /** The new owner's account, or null to leave it with no owner. */
  owner: string | null;
  actorAccountId: string;
  at: string;
}

/** Changes an investigation's owner, logged as a status change is. */
export async function changeOwner(runner: SqlRunner, c: OwnerChange, idFor: IdFor): Promise<ChangeResult> {
  if (!isFindingId(c.findingId)) return { ok: false, why: 'NOT_FOUND' };
  const finding = await settle(runner, c.findingId, idFor);
  if (!finding) return { ok: false, why: 'NOT_FOUND' };
  if (c.owner !== null && !isAccountId(c.owner)) return { ok: false, why: 'INVALID', message: 'Pick a person to own this investigation.', finding };
  if (c.owner === finding.ownerAccountId) return { ok: false, why: 'NOT_ALLOWED', finding };
  return change(runner, finding, {
    eventId: idFor(eventKey(finding.findingId, finding.eventSeq)),
    findingId: finding.findingId,
    actionId: null,
    kind: 'OWNER',
    seq: finding.eventSeq,
    from: finding.ownerAccountId,
    to: c.owner,
    actorAccountId: c.actorAccountId,
    reason: null,
    evidence: NO_EVIDENCE,
    createdAt: c.at,
  });
}

const BEFORE: Readonly<Record<FindingActionStatus, FindingActionStatus | null>> = { PROPOSED: null, APPROVED: 'PROPOSED', REJECTED: 'PROPOSED', CREATED: 'APPROVED' };

/**
 * The event for a follow-up that has just reached `to`, built from its row: who proposed it and when, or
 * who approved or rejected it and when. The row doesn't say who created the issue, so that is passed in.
 * Null when the row is not (or not yet) in that status, or doesn't say who.
 */
export function followUpEvent(
  action: FindingAction,
  to: FindingActionStatus,
  finding: Pick<Finding, 'findingId' | 'confluencePageIds' | 'jiraIssueKeys'>,
  idFor: IdFor,
  created?: { actorAccountId: string; at: string },
): DecisionEvent | null {
  if (action.findingId !== finding.findingId) throw new Error('The follow-up belongs to another finding');
  const reached = to === 'APPROVED' ? action.status === 'APPROVED' || action.status === 'CREATED' : action.status === to;
  const who = to === 'PROPOSED' ? action.proposedBy : to === 'CREATED' ? (created?.actorAccountId ?? null) : action.approvedBy;
  const when = to === 'PROPOSED' ? action.proposedAt : to === 'CREATED' ? (created?.at ?? null) : action.approvedAt;
  if (!reached || who === null || when === null) return null;
  return {
    eventId: idFor(followUpEventKey(action.actionId, to)),
    findingId: finding.findingId,
    actionId: action.actionId,
    kind: 'FOLLOW_UP',
    seq: null,
    from: BEFORE[to],
    to,
    actorAccountId: who,
    reason: null,
    evidence: { pages: [...finding.confluencePageIds], issues: [...finding.jiraIssueKeys], followUps: [{ actionId: action.actionId, status: to, jiraKey: to === 'CREATED' ? action.jiraKey : null }], explanationStepId: null },
    createdAt: when,
  };
}

/** One line of an investigation's activity. */
export interface ActivityEntry {
  /** UTC, `YYYY-MM-DD HH:MM:SS`. */
  at: string;
  kind: 'OPENED' | EventKind;
  /** Who did it; null when the row doesn't say (a finding saved before v012). */
  actorAccountId: string | null;
  from: string | null;
  to: string | null;
  reason: string | null;
  /** What the investigation held then; null for a line read from a row instead of the log. */
  evidence: Evidence | null;
  /** The follow-up it is about, for a FOLLOW_UP line. */
  actionId: string | null;
  /** Whether the line is a row of the log. False for the opening, and for a follow-up decided before the log existed. */
  logged: boolean;
}

const RANK: Readonly<Record<string, number>> = { PROPOSED: 0, APPROVED: 1, REJECTED: 1, CREATED: 2 };

/**
 * An investigation's activity, oldest first: when it was opened, each event of the log, and, for a
 * follow-up's change the log has no event for (decided before v014, or an event whose write failed), the
 * same line read from `finding_action`'s own columns. Pure.
 *
 * Status and owner changes keep the order of their numbers, whatever second each was stamped with: two
 * calls' clocks can differ, and the number is the order they were made in. `more` says `events` is only
 * the newest of the log (`parseEventList`): a row's line from before the oldest event read is then left
 * out, because its event may be among those not read.
 */
export function activityOf(finding: Finding, actions: readonly FindingAction[], events: readonly DecisionEvent[], more = false): ActivityEntry[] {
  // `sortAt` places a line; `at` is what is shown.
  const entries: Array<ActivityEntry & { order: number; sortAt: string }> = [
    { at: finding.createdAt, sortAt: '', kind: 'OPENED', actorAccountId: finding.createdBy, from: null, to: 'OPEN', reason: null, evidence: null, actionId: null, logged: false, order: -1 },
  ];
  const own = events.filter((e) => e.findingId === finding.findingId);
  const logged = new Set<string>();
  // Numbered events in their numbers' order, each placed no earlier than the one before it.
  let latest = '';
  for (const e of own.filter((x) => x.seq !== null).sort((x, y) => x.seq! - y.seq!)) {
    latest = e.createdAt > latest ? e.createdAt : latest;
    entries.push({ at: e.createdAt, sortAt: latest, kind: e.kind, actorAccountId: e.actorAccountId, from: e.from, to: e.to, reason: e.reason, evidence: e.evidence, actionId: null, logged: true, order: 10 + e.seq! });
  }
  for (const e of own.filter((x) => x.seq === null)) {
    logged.add(`${e.actionId}:${e.to}`);
    entries.push({ at: e.createdAt, sortAt: e.createdAt, kind: e.kind, actorAccountId: e.actorAccountId, from: e.from, to: e.to, reason: e.reason, evidence: e.evidence, actionId: e.actionId, logged: true, order: RANK[e.to ?? ''] ?? 0 });
  }
  const oldestRead = more ? own.reduce((min, e) => (e.createdAt < min ? e.createdAt : min), '9999') : '';
  for (const a of actions) {
    if (a.findingId !== finding.findingId) continue;
    const fromRow = (to: FindingActionStatus, at: string | null, who: string | null) => {
      if (at === null || at < oldestRead || logged.has(`${a.actionId}:${to}`)) return;
      entries.push({ at, sortAt: at, kind: 'FOLLOW_UP', actorAccountId: who, from: BEFORE[to], to, reason: null, evidence: null, actionId: a.actionId, logged: false, order: RANK[to]! });
    };
    fromRow('PROPOSED', a.proposedAt, a.proposedBy);
    if (a.status === 'APPROVED' || a.status === 'CREATED') fromRow('APPROVED', a.approvedAt, a.approvedBy);
    if (a.status === 'REJECTED') fromRow('REJECTED', a.approvedAt, a.approvedBy);
    // The row doesn't say when the issue was created or by whom: before the log, approving created it.
    if (a.status === 'CREATED') fromRow('CREATED', a.approvedAt, a.approvedBy);
  }
  return entries
    .sort((x, y) => x.sortAt.localeCompare(y.sortAt) || x.order - y.order || (x.actionId ?? '').localeCompare(y.actionId ?? ''))
    .map((e): ActivityEntry => ({ at: e.at, kind: e.kind, actorAccountId: e.actorAccountId, from: e.from, to: e.to, reason: e.reason, evidence: e.evidence, actionId: e.actionId, logged: e.logged }));
}

/** The most events Decision history reads across every investigation; it says when the log holds more. */
export const MAX_RECENT_EVENTS = 300;

/**
 * The newest events across every investigation, one row past the cap, read in `idx_event_created`'s order so
 * that only the rows returned are read. No second sort key: one would make TiDB read every row and sort them.
 * Events in the same second come in any order, which nothing here depends on (each investigation's events are
 * put in order by their number).
 */
export function recentEventsQuery(): Statement {
  return { query: `SELECT ${COLUMNS.join(', ')} FROM decision_event USE INDEX (idx_event_created) ORDER BY created_at DESC ${limitClause(MAX_RECENT_EVENTS)}`, params: [] };
}

/** `recentEventsQuery`'s rows: at most the cap, and whether there were more. */
export function parseRecentEvents(rows: readonly EventRow[]): { events: DecisionEvent[]; more: boolean } {
  return { events: rows.slice(0, MAX_RECENT_EVENTS).map(parseEvent), more: rows.length > MAX_RECENT_EVENTS };
}

/** One line of Decision history: an activity line and the investigation it belongs to. */
export interface HistoryEntry extends ActivityEntry {
  findingId: string;
}

/**
 * Where Decision history stops when it can't read everything: at the oldest event read when the log holds
 * more, and at the oldest investigation read when there are more investigations. Null when all was read.
 */
export function historyCutoff(events: readonly DecisionEvent[], eventsMore: boolean, findings: readonly Pick<Finding, 'createdAt'>[], findingsMore: boolean): string | null {
  const oldest = (times: string[]) => times.reduce((min, t) => (t < min ? t : min), '9999');
  const cuts = [
    ...(eventsMore && events.length > 0 ? [oldest(events.map((e) => e.createdAt))] : []),
    ...(findingsMore && findings.length > 0 ? [oldest(findings.map((f) => f.createdAt))] : []),
  ];
  return cuts.length === 0 ? null : cuts.reduce((max, t) => (t > max ? t : max));
}

/**
 * Every investigation's activity merged, newest first. Each investigation's lines are `activityOf`'s, in
 * the same order as its Activity (reversed), and the investigations' lines are interleaved by time without
 * reordering any one of them. Before `cutoff` nothing is shown, since what happened then may not all have
 * been read; at the cutoff itself a line read from a follow-up's row is left out too, since its event may be
 * among those not read. Pure.
 */
export function historyOf(findings: readonly Finding[], actions: readonly FindingAction[], events: readonly DecisionEvent[], cutoff: string | null = null): HistoryEntry[] {
  // Each line is placed by a time that never goes up down its list (`placed`): a status change stamped a
  // second before the one it followed, when two calls' clocks differ, is placed with that one, as Activity
  // keeps it after.
  type Placed = { line: HistoryEntry; placed: string };
  const keep = ({ line, placed }: Placed) => cutoff === null || placed > cutoff || (placed === cutoff && (line.logged || line.kind === 'OPENED'));
  const lists = [...findings]
    .sort((a, b) => a.findingId.localeCompare(b.findingId))
    .map((f) => {
      let placed = '9999';
      return activityOf(
        f,
        actions.filter((a) => a.findingId === f.findingId),
        events.filter((e) => e.findingId === f.findingId),
      )
        .reverse()
        .map((e): Placed => {
          placed = e.at < placed ? e.at : placed;
          return { line: { ...e, findingId: f.findingId }, placed };
        })
        .filter(keep);
    })
    .filter((l) => l.length > 0);
  const merged: HistoryEntry[] = [];
  const next = lists.map(() => 0);
  for (;;) {
    let pick = -1;
    for (let i = 0; i < lists.length; i++) {
      const head = lists[i]![next[i]!];
      if (head && (pick < 0 || head.placed > lists[pick]![next[pick]!]!.placed)) pick = i;
    }
    if (pick < 0) return merged;
    merged.push(lists[pick]![next[pick]!]!.line);
    next[pick] = next[pick]! + 1;
  }
}
