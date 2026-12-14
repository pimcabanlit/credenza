/**
 * Follow-ups (`finding_action`): a proposed follow-up for a finding, approved or rejected by a person;
 * only an approved one becomes a Jira issue. Statements with bound parameters, as in `findings.ts`.
 *
 * Forge SQL has no transactions, so each status changes with one conditional UPDATE from the status
 * it must be in (`WHERE action_id = ? AND status = ?`): the caller reads the changed-row count, and
 * when it is 0 another click got there first. An action's id is made by the app from `actionKey`
 * (SHA-256, as a finding's), so the same draft proposed twice is one row.
 */
import { DRAFT_KINDS, MAX_DESCRIPTION, MAX_TITLE, type DraftKind } from '../actions/drafts';
import type { FindingAction, FindingActionStatus } from '../types';
import { isFindingId } from './findings';
import { limitClause, type Statement } from './queries';

export const ACTION_STATUSES: readonly FindingActionStatus[] = ['PROPOSED', 'APPROVED', 'REJECTED', 'CREATED'];

/** The most follow-ups a finding lists; one row past it is read so the page can say there are more. */
export const MAX_ACTIONS = 20;

/** An action id: a UUID, lower case, as the app makes them. */
export const isActionId = isFindingId;

const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,30}-\d{1,10}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

export const isDraftKind = (value: unknown): value is DraftKind => (DRAFT_KINDS as readonly unknown[]).includes(value);

/** What makes an action the one it is: its finding and its draft. */
export function actionKey(findingId: string, draft: DraftKind): string {
  if (!isFindingId(findingId)) throw new Error('Invalid finding id');
  if (!isDraftKind(draft)) throw new Error(`Unknown draft "${String(draft)}"`);
  return JSON.stringify(['finding_action', findingId, draft]);
}

/**
 * A title and description as a person typed them, tidied: control characters dropped, a title on one
 * line, a description's blank lines kept as paragraph breaks, both trimmed. A string says what is wrong.
 */
export function checkFollowUpText(title: unknown, description: unknown): { title: string; description: string } | string {
  if (typeof title !== 'string' || typeof description !== 'string') return 'A follow-up needs a title and a description.';
  // eslint-disable-next-line no-control-regex
  const controls = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
  const t = title.replace(controls, '').replace(/\s+/g, ' ').trim();
  const d = description
    .replace(/\r\n?/g, '\n')
    .replace(controls, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (t === '') return 'Give the follow-up a title.';
  if (t.length > MAX_TITLE) return `Keep the title to ${MAX_TITLE} characters.`;
  if (d === '') return 'Give the follow-up a description.';
  if (d.length > MAX_DESCRIPTION) return `Keep the description to ${MAX_DESCRIPTION.toLocaleString('en-US')} characters.`;
  return { title: t, description: d };
}

const COLUMNS = [
  'action_id',
  'finding_id',
  'title',
  'description',
  'draft',
  'owner_account_id',
  'status',
  'jira_key',
  'proposed_by',
  'proposed_at',
  'approved_by',
  'approved_at',
  'due_date',
] as const;

function account(id: string): string {
  if (!ACCOUNT_ID.test(id)) throw new Error('Invalid account id');
  return id;
}

function when(at: string): string {
  if (!DATETIME.test(at)) throw new Error(`Invalid time "${at}"`);
  return at;
}

function text(title: string, description: string): { title: string; description: string } {
  const checked = checkFollowUpText(title, description);
  if (typeof checked === 'string') throw new Error(checked);
  return checked;
}

export interface NewAction {
  actionId: string;
  findingId: string;
  draft: DraftKind;
  title: string;
  description: string;
  proposedBy: string;
  /** UTC, `YYYY-MM-DD HH:MM:SS`. */
  proposedAt: string;
}

/**
 * Proposes a follow-up once. Proposing the same draft again (the same id) changes nothing, whatever
 * its text or status now: `ON DUPLICATE KEY UPDATE` of the key to itself, as a finding's save.
 */
export function insertActionStatement(a: NewAction): Statement {
  if (!isActionId(a.actionId) || !isFindingId(a.findingId)) throw new Error('Invalid action or finding id');
  if (!isDraftKind(a.draft)) throw new Error(`Unknown draft "${String(a.draft)}"`);
  const { title, description } = text(a.title, a.description);
  return {
    query: `INSERT INTO finding_action (action_id, finding_id, title, description, draft, status, proposed_by, proposed_at)
VALUES (?, ?, ?, ?, ?, 'PROPOSED', ?, ?)
ON DUPLICATE KEY UPDATE action_id = action_id`,
    params: [a.actionId, a.findingId, title, description, a.draft, account(a.proposedBy), when(a.proposedAt)],
  };
}

/** One action by its id. */
export function actionQuery(actionId: string): Statement {
  if (!isActionId(actionId)) throw new Error('Invalid action id');
  return { query: `SELECT ${COLUMNS.join(', ')} FROM finding_action WHERE action_id = ? ${limitClause(1)}`, params: [actionId] };
}

/** A finding's follow-ups, in the order they were proposed, one row past the cap. */
export function actionsForFindingQuery(findingId: string): Statement {
  if (!isFindingId(findingId)) throw new Error('Invalid finding id');
  return {
    query: `SELECT ${COLUMNS.join(', ')} FROM finding_action WHERE finding_id = ? ORDER BY proposed_at, action_id ${limitClause(MAX_ACTIONS)}`,
    params: [findingId],
  };
}

/** The most finding ids one `actionsForFindingsQuery` takes. */
export const MAX_FINDINGS_FOR_ACTIONS = 100;

/** The follow-ups of these findings (each checked, duplicates dropped): at most each one's cap in all, and one row past it so the caller can tell there are more. */
export function actionsForFindingsQuery(findingIds: readonly string[]): Statement {
  const ids = [...new Set(findingIds)];
  if (ids.length === 0 || ids.length > MAX_FINDINGS_FOR_ACTIONS || !ids.every(isFindingId)) throw new Error('Invalid list of finding ids');
  return {
    query: `SELECT ${COLUMNS.join(', ')} FROM finding_action WHERE finding_id IN (${ids.map(() => '?').join(', ')}) ORDER BY finding_id, proposed_at, action_id ${limitClause(ids.length * MAX_ACTIONS)}`,
    params: ids,
  };
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** The earliest and latest due dates taken: wide enough for a backdated one, narrow enough to catch a typo. */
export const DUE_DATE_RANGE = { first: '2020-01-01', last: '2100-12-31' } as const;

/**
 * A due date as the page sent it: absent or empty for none, otherwise a real calendar day, `YYYY-MM-DD`,
 * within `DUE_DATE_RANGE`. A date already past is taken (a follow-up can be recorded late). A string in
 * `error` says what is wrong.
 */
export function checkDueDate(value: unknown): { dueDate: string | null } | { error: string } {
  if (value === undefined || value === null || value === '') return { dueDate: null };
  const m = typeof value === 'string' ? DATE.exec(value) : null;
  const day = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
  if (!m || !day || day.toISOString().slice(0, 10) !== value) return { error: 'The due date is not a date Credenza can read. Pick it again from the calendar.' };
  if (value < DUE_DATE_RANGE.first || value > DUE_DATE_RANGE.last) return { error: 'Pick a due date between 2020 and 2100.' };
  return { dueDate: value };
}

/** An assignee as the page sent it: absent or empty for none, otherwise an Atlassian account id. */
export function checkAssignee(value: unknown): { assignee: string | null } | { error: string } {
  if (value === undefined || value === null || value === '') return { assignee: null };
  return typeof value === 'string' && ACCOUNT_ID.test(value) ? { assignee: value } : { error: 'Credenza could not read the assignee. Pick them again.' };
}

/** Who the follow-up's work goes to, and when it is due, as approved. */
export interface Assignment {
  ownerAccountId: string | null;
  /** `YYYY-MM-DD`. */
  dueDate: string | null;
}

/**
 * PROPOSED to APPROVED, with the text as approved, who will do the work and when it is due, by whom and
 * when. Changes no row unless it was PROPOSED, so of two approvals at once one is kept with its own values.
 */
export function approveActionStatement(actionId: string, title: string, description: string, approvedBy: string, approvedAt: string, assignment: Assignment = { ownerAccountId: null, dueDate: null }): Statement {
  if (!isActionId(actionId)) throw new Error('Invalid action id');
  const t = text(title, description);
  const owner = checkAssignee(assignment.ownerAccountId);
  const due = checkDueDate(assignment.dueDate);
  if ('error' in owner) throw new Error('Invalid assignee');
  if ('error' in due) throw new Error(`Invalid due date "${String(assignment.dueDate)}"`);
  return {
    query: "UPDATE finding_action SET status = 'APPROVED', title = ?, description = ?, approved_by = ?, approved_at = ?, owner_account_id = ?, due_date = ? WHERE action_id = ? AND status = 'PROPOSED'",
    params: [t.title, t.description, account(approvedBy), when(approvedAt), owner.assignee, due.dueDate, actionId],
  };
}

/** PROPOSED to REJECTED, by whom and when. Changes no row unless it was PROPOSED. */
export function rejectActionStatement(actionId: string, rejectedBy: string, rejectedAt: string): Statement {
  if (!isActionId(actionId)) throw new Error('Invalid action id');
  return {
    query: "UPDATE finding_action SET status = 'REJECTED', approved_by = ?, approved_at = ? WHERE action_id = ? AND status = 'PROPOSED'",
    params: [account(rejectedBy), when(rejectedAt), actionId],
  };
}

/** APPROVED to CREATED, with the issue's key. Changes no row unless it was APPROVED. */
export function createdActionStatement(actionId: string, jiraKey: string): Statement {
  if (!isActionId(actionId)) throw new Error('Invalid action id');
  if (!ISSUE_KEY.test(jiraKey)) throw new Error(`Not an issue key: "${jiraKey}"`);
  return {
    query: "UPDATE finding_action SET status = 'CREATED', jira_key = ? WHERE action_id = ? AND status = 'APPROVED'",
    params: [jiraKey, actionId],
  };
}

/**
 * Claims an APPROVED action for one search-and-create: changes the row only when no create started after
 * `staleBefore` (a minute before `at`), so of two creates at once one goes ahead, and a retry waits for
 * Jira's search to catch up with an issue made by a call whose answer was lost.
 */
export function claimCreateStatement(actionId: string, at: string, staleBefore: string): Statement {
  if (!isActionId(actionId)) throw new Error('Invalid action id');
  return {
    query: "UPDATE finding_action SET create_started_at = ? WHERE action_id = ? AND status = 'APPROVED' AND (create_started_at IS NULL OR create_started_at < ?)",
    params: [when(at), actionId, when(staleBefore)],
  };
}

/** The widest key `finding_action.jira_key` holds (VARCHAR(32)). */
export const MAX_ISSUE_KEY = 32;

/** An issue key as Credenza stores one: a project key, a dash and a number, at most `MAX_ISSUE_KEY` characters. */
export const isIssueKey = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_ISSUE_KEY && ISSUE_KEY.test(value);

/**
 * The follow-up whose Jira issue has this key, for the issue's Credenza panel: only one Credenza CREATED, whose
 * key `createdActionStatement` wrote, never a page or an issue property. One row past one is read, so two are
 * seen and refused. `jira_key` has no index, so the whole table is scanned, as Remediation reads it: a few rows
 * an investigation (at most `MAX_ACTIONS`), small beside the book's tables.
 */
export function actionByJiraKeyQuery(jiraKey: string): Statement {
  if (!isIssueKey(jiraKey)) throw new Error(`Not an issue key: "${String(jiraKey)}"`);
  return { query: `SELECT ${COLUMNS.join(', ')} FROM finding_action WHERE jira_key = ? AND status = 'CREATED' ${limitClause(1)}`, params: [jiraKey] };
}

/** `actionByJiraKeyQuery`'s rows: the one follow-up created as that issue, or null when none or more than one is. */
export function parseActionByJiraKey(rows: readonly ActionRow[], jiraKey: string): FindingAction | null {
  if (rows.length !== 1) return null;
  const action = parseAction(rows[0]!);
  return action.status === 'CREATED' && action.jiraKey === jiraKey ? action : null;
}

/** The most follow-ups Remediation lists across investigations; one row past it is read so the page can say there are more. */
export const MAX_REMEDIATION = 100;

/** Every investigation's follow-ups, newest proposed first, one row past the cap. */
export function remediationQuery(): Statement {
  return { query: `SELECT ${COLUMNS.join(', ')} FROM finding_action ORDER BY proposed_at DESC, action_id ${limitClause(MAX_REMEDIATION)}`, params: [] };
}

/** `remediationQuery`'s rows: at most the cap, newest proposed first, and whether there were more. */
export function parseRemediationList(rows: readonly ActionRow[]): { actions: FindingAction[]; more: boolean } {
  return { actions: rows.slice(0, MAX_REMEDIATION).map(parseAction), more: rows.length > MAX_REMEDIATION };
}

/** A row of `finding_action`, as Forge SQL returns it (DATETIME as text). */
export interface ActionRow {
  action_id: string;
  finding_id: string;
  title: string;
  description: string;
  draft: string | null;
  owner_account_id: string | null;
  status: string;
  jira_key: string | null;
  proposed_by: string | null;
  proposed_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  /** Absent on a row read before v013. */
  due_date?: string | null;
}

const time = (v: string | null) => (v === null ? null : String(v).replace('T', ' ').slice(0, 19));
const orNull = (v: unknown) => (v === null || v === undefined ? null : String(v));

/** A stored row, checked: a status the table doesn't allow is refused, not guessed at. */
export function parseAction(row: ActionRow): FindingAction {
  const status = String(row.status) as FindingActionStatus;
  if (!ACTION_STATUSES.includes(status)) throw new Error(`Unknown status "${row.status}"`);
  const jiraKey = orNull(row.jira_key);
  if (jiraKey !== null && !ISSUE_KEY.test(jiraKey)) throw new Error(`Not an issue key: "${jiraKey}"`);
  return {
    actionId: String(row.action_id),
    findingId: String(row.finding_id),
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    draft: orNull(row.draft),
    ownerAccountId: orNull(row.owner_account_id),
    status,
    jiraKey,
    proposedBy: orNull(row.proposed_by),
    proposedAt: time(row.proposed_at),
    approvedBy: orNull(row.approved_by),
    approvedAt: time(row.approved_at),
    dueDate: row.due_date === null || row.due_date === undefined ? null : String(row.due_date).slice(0, 10),
  };
}

const draftRank = (a: FindingAction) => (isDraftKind(a.draft) ? DRAFT_KINDS.indexOf(a.draft) : DRAFT_KINDS.length);

/**
 * `actionsForFindingQuery`'s rows: at most the cap, and whether there were more. Drafts proposed together
 * share a second, so within one they keep the order they were drafted in.
 */
export function parseActionList(rows: readonly ActionRow[]): { actions: FindingAction[]; more: boolean } {
  const actions = rows
    .slice(0, MAX_ACTIONS)
    .map(parseAction)
    .sort((a, b) => (a.proposedAt ?? '').localeCompare(b.proposedAt ?? '') || draftRank(a) - draftRank(b) || (a.actionId < b.actionId ? -1 : 1));
  return { actions, more: rows.length > MAX_ACTIONS };
}
