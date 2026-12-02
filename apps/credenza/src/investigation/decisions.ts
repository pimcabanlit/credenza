// An investigation's status, owner and activity (docs/build-plan.md, Phase 5 task 1; docs/data-model.md,
// `risk_finding` and `decision_event`). Core's `changeStatus` and `changeOwner` do the writing: the event
// first, with an id made from the investigation and the change's number, then the row follows it, so of
// two changes at once one is made and a status never changes without its reason on record.
//
// Who may change it: someone who can create issues in the follow-up project, the same check as approving
// a follow-up, asked of Jira as the viewer each time. Who is changing it is the platform's account, never
// the payload's. The reason is a person's text: tidied and capped in core, bound as a SQL parameter, shown
// as text. The evidence an event holds is read here from Credenza's own tables, never taken from the request.
//
// The global page's resolvers call the changes from the Summary's dialog (Phase 5, task 3).

import {
  actionsForFindingQuery,
  activityOf,
  changeOwner,
  changeStatus,
  eventsForFindingQuery,
  isFindingId,
  parseActionList,
  parseEventList,
  settle,
  sqlDateTime,
  STATUS_CHANGES,
  type ActionRow,
  type ActivityEntry,
  type ChangeResult,
  type EventRow,
  type Finding,
  type FindingAction,
  type SqlRunner,
} from '@credenza/core';
import { asUserClient, failureText, hasScopes, rethrowAuth, type Atlassian } from '../atlassian/client';
import { forgeSql } from '../db/forge-sql';
import { kvsFollowUpProjectStore } from '../follow-ups/store';
import { isSetupReady } from '../setup/service';
import type { ActivityLine, ActivityView, DecisionResult, InvestigationState } from '../shared/decisions';
import type { FollowUpProject } from '../shared/follow-ups';
import { uuidFor } from './findings';
import { approverCheck } from './follow-ups';

export interface DecisionDeps {
  runner: SqlRunner;
  atl: Atlassian;
  readProject: () => Promise<FollowUpProject | null>;
  hasScopes: (scopes: readonly string[]) => boolean;
  now: () => Date;
  log: (line: string) => void;
}

const NO_SUCH = 'There is no such investigation. Reload the page to see the investigations as they are.';
const NO_ACCOUNT = 'Credenza could not tell who you are. Reload the page and try again.';
const CONFLICT = 'Someone else changed this investigation first. It is shown as it is now.';

const STATUS_WORDS: Record<Finding['status'], string> = { OPEN: 'open', CONFIRMED: 'confirmed', DISMISSED: 'dismissed', CLOSED: 'closed' };

export const investigationState = (f: Finding): InvestigationState => ({
  findingId: f.findingId,
  status: f.status,
  next: [...STATUS_CHANGES[f.status]],
  ownerAccountId: f.ownerAccountId,
  statusChangedBy: f.statusChangedBy,
  statusChangedAt: f.statusChangedAt,
  openedBy: f.createdBy,
  openedAt: f.createdAt,
});

const field = (payload: unknown, name: string): unknown => (payload && typeof payload === 'object' ? (payload as Record<string, unknown>)[name] : undefined);

/** Whether the viewer may decide an investigation, asked of Jira as them; a string says why not. */
async function mayDecide(deps: DecisionDeps): Promise<string | null> {
  try {
    const check = await approverCheck(deps, 'change an investigation');
    return typeof check === 'string' ? check.replace(/^Approving needs/, 'Changing an investigation needs') : null;
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Could not check the follow-up project: ${String(error)}`);
    return failureText('check the follow-up project', error);
  }
}

function resultOf(result: ChangeResult, notAllowed: (f: Finding) => string): DecisionResult {
  if (result.ok) return { ok: true, message: null, investigation: investigationState(result.finding) };
  if (result.why === 'NOT_FOUND') return { ok: false, message: NO_SUCH, investigation: null };
  const message = result.why === 'INVALID' ? result.message : result.why === 'CONFLICT' ? CONFLICT : notAllowed(result.finding);
  return { ok: false, message, investigation: investigationState(result.finding) };
}

/** Changes the status: `{ findingId, to, reason }` from the page, everything else from the server. */
export async function runChangeStatus(payload: unknown, accountId: string | null, deps: DecisionDeps): Promise<DecisionResult> {
  const findingId = field(payload, 'findingId');
  if (!isFindingId(findingId)) return { ok: false, message: NO_SUCH, investigation: null };
  const finding = await settle(deps.runner, findingId, uuidFor);
  if (!finding) return { ok: false, message: NO_SUCH, investigation: null };
  const state = investigationState(finding);
  if (!accountId) return { ok: false, message: NO_ACCOUNT, investigation: state };
  const refused = await mayDecide(deps);
  if (refused) return { ok: false, message: refused, investigation: state };
  const to = field(payload, 'to');
  const result = await changeStatus(deps.runner, { findingId, to: to as Finding['status'], reason: field(payload, 'reason'), actorAccountId: accountId, at: sqlDateTime(deps.now()) }, uuidFor);
  deps.log(`Investigation ${findingId}: ${result.ok ? `${result.event.from} to ${result.event.to}, event ${result.event.seq}` : `status not changed (${result.why})`}`);
  return resultOf(result, (f) => `This investigation is ${STATUS_WORDS[f.status]}, so it can't be changed that way. It is shown as it is now.`);
}

/**
 * Takes or gives up the investigation: `{ findingId, take }`. The owner becomes the person themself, or
 * nobody when its owner gives it up, so no account is taken from the page.
 */
export async function runChangeOwner(payload: unknown, accountId: string | null, deps: DecisionDeps): Promise<DecisionResult> {
  const findingId = field(payload, 'findingId');
  if (!isFindingId(findingId)) return { ok: false, message: NO_SUCH, investigation: null };
  const finding = await settle(deps.runner, findingId, uuidFor);
  if (!finding) return { ok: false, message: NO_SUCH, investigation: null };
  const state = investigationState(finding);
  if (!accountId) return { ok: false, message: NO_ACCOUNT, investigation: state };
  const take = field(payload, 'take');
  if (typeof take !== 'boolean') return { ok: false, message: 'Credenza could not read that request. Reload the page and try again.', investigation: state };
  // Giving it up is for the person who owns it; taking it from someone else is allowed, and logged from them.
  if (!take && finding.ownerAccountId !== accountId) return { ok: false, message: finding.ownerAccountId === null ? 'This investigation has no owner.' : "You don't own this investigation, so you can't give it up. You can take it instead.", investigation: state };
  const refused = await mayDecide(deps);
  if (refused) return { ok: false, message: refused, investigation: state };
  const result = await changeOwner(deps.runner, { findingId, owner: take ? accountId : null, actorAccountId: accountId, at: sqlDateTime(deps.now()) }, uuidFor);
  deps.log(`Investigation ${findingId}: ${result.ok ? `owner changed, event ${result.event.seq}` : `owner not changed (${result.why})`}`);
  return resultOf(result, () => (take ? 'You already own this investigation.' : 'This investigation has no owner.'));
}

/** The investigation and its activity, oldest first: the log, and what the rows say where the log has no event. */
export async function readActivity(payload: unknown, deps: Pick<DecisionDeps, 'runner'>): Promise<ActivityView> {
  const findingId = field(payload, 'findingId');
  if (!isFindingId(findingId)) return { outcome: 'NOT_FOUND' };
  // A change that stopped between its event and its row is finished here, before it is shown.
  const finding = await settle(deps.runner, findingId, uuidFor);
  if (!finding) return { outcome: 'NOT_FOUND' };
  const { actions } = parseActionList(await deps.runner.read<ActionRow>(actionsForFindingQuery(findingId)));
  const { events, more } = parseEventList(await deps.runner.read<EventRow>(eventsForFindingQuery(findingId)));
  const byId = new Map(actions.map((a) => [a.actionId, a]));
  return {
    outcome: 'READY',
    investigation: investigationState(finding),
    more,
    lines: activityOf(finding, actions, events, more).map((e) => activityLine(e, byId)),
  };
}

/** A line as the pages show it, with its follow-up's title and issue as they are now. */
export function activityLine(e: ActivityEntry, actionsById: ReadonlyMap<string, FindingAction>): ActivityLine {
  const a = e.actionId === null ? undefined : actionsById.get(e.actionId);
  return {
    at: e.at,
    kind: e.kind,
    actorAccountId: e.actorAccountId,
    from: e.from,
    to: e.to,
    reason: e.reason,
    followUp: e.actionId === null ? null : { actionId: e.actionId, title: a?.title ?? '', jiraKey: a?.jiraKey ?? null },
    evidence: e.evidence,
    logged: e.logged,
  };
}

const deps = (): DecisionDeps => ({
  runner: forgeSql,
  atl: asUserClient(),
  readProject: kvsFollowUpProjectStore.read,
  hasScopes,
  now: () => new Date(),
  log: (line) => console.log(`[credenza-decisions] ${line}`),
});

const NO_SETUP: DecisionResult = { ok: false, message: 'Credenza is still setting up its tables. Try again once setup is complete.', investigation: null };

/** What the resolvers call, as the viewer. */
export async function getActivity(payload: unknown): Promise<ActivityView> {
  return (await isSetupReady()) ? readActivity(payload, { runner: forgeSql }) : { outcome: 'NO_SETUP' };
}
export async function changeInvestigationStatus(payload: unknown, accountId: string | null): Promise<DecisionResult> {
  return (await isSetupReady()) ? runChangeStatus(payload, accountId, deps()) : NO_SETUP;
}
export async function changeInvestigationOwner(payload: unknown, accountId: string | null): Promise<DecisionResult> {
  return (await isSetupReady()) ? runChangeOwner(payload, accountId, deps()) : NO_SETUP;
}
