// A finding's follow-ups (docs/build-plan.md, Phase 3 task 7; docs/architecture.md, "Act"). Code
// drafts them from the finding, its loans by policy and the generator's POLICIES (core's
// `followUpDrafts`); anyone who can open Credenza edits and proposes them; someone who can create
// issues in the follow-up project approves or rejects each one. Only an approved one becomes a Jira
// issue, created as that person, with the `credenza-action` property so a retry finds it instead of
// making a second.
//
// Forge SQL has no transactions, so approving runs in steps, each safe on its own: the status moves
// PROPOSED to APPROVED with one conditional UPDATE (the losing click changes nothing), then the issue is
// found by its property or created, then the status moves APPROVED to CREATED with its key. A failure
// after the first step leaves it APPROVED, and "Create the issue" runs the last two again. Each search-and-
// create first claims the action for a minute, so two never run at once and a retry finds an issue whose
// answer was lost once Jira's search has caught up.
//
// Titles and descriptions are a person's text: tidied and capped (core's `checkFollowUpText`), bound
// as SQL parameters, sent to Jira as ADF text, shown as text. The project, issue type, statuses and the
// account come from Jira, the database and the platform, never from the request.

import {
  actionKey,
  actionQuery,
  actionsForFindingQuery,
  approveActionStatement,
  checkAssignee,
  checkDueDate,
  checkFollowUpText,
  claimCreateStatement,
  createdActionStatement,
  findingQuery,
  followUpDrafts,
  followUpEvent,
  insertEventStatement,
  insertActionStatement,
  isActionId,
  isDraftKind,
  isFindingId,
  parseAction,
  parseActionList,
  parseFinding,
  parsePolicyMix,
  policyMixQuery,
  readLatestSeedRun,
  rejectActionStatement,
  sqlDateTime,
  type ActionRow,
  type Finding,
  type FindingAction,
  type FindingRow,
  type FollowUpDraft,
  type PolicyMixRow,
  type SqlRunner,
} from '@credenza/core';
import { isJiraAdmin } from '../atlassian/admin';
import { asUserClient, failureText, hasScopes, JIRA_WRITE_SCOPES, rethrowAuth, type Atlassian } from '../atlassian/client';
import { canCreateIssues, createFields, createFollowUpIssue as createIssue, issueForAction, projectByKey, refusedFields, type CreateFields } from '../atlassian/jira';
import { forgeSql } from '../db/forge-sql';
import { kvsFollowUpProjectStore } from '../follow-ups/store';
import { comparisonWords, segmentWords } from '../frontend/findings-text';
import { isSetupReady } from '../setup/service';
import type { ApproveState, CreateFieldsView, FollowUpProject, FollowUpsResult, FollowUpsView, FollowUpView } from '../shared/follow-ups';
import { issueHref } from './explain';
import { findingView, groupName, uuidFor } from './findings';

export interface FollowUpsDeps {
  runner: SqlRunner;
  atl: Atlassian;
  /** The follow-up project a Jira admin saved (src/follow-ups/). */
  readProject: () => Promise<FollowUpProject | null>;
  /** Whether the viewer is a Jira admin: only to offer the way to Credenza admin. */
  isAdmin: () => Promise<boolean>;
  hasScopes: (scopes: readonly string[]) => boolean;
  now: () => Date;
  log: (line: string) => void;
}

/** The most drafts one proposal takes: one of each kind. */
const MAX_DRAFTS = 4;

/** An action's id: its finding and draft hashed, so a draft proposed twice is one row. */
export const actionIdFor = (findingId: string, draft: FollowUpDraft['draft']) => uuidFor(actionKey(findingId, draft));

export const NO_PROJECT = 'Approving needs a follow-up project. A Jira admin picks it in Credenza admin.';
export const SCOPES_PENDING =
  "Credenza's latest version needs new Jira permissions on this site. A site admin allows them by upgrading the app (forge install --upgrade), then this works.";
const NO_ACCOUNT = 'Credenza could not tell who you are. Reload the page and try again.';
const NO_SUCH = 'There is no such follow-up. Reload the page to see the follow-ups as they are.';

const DECIDED: Record<FindingAction['status'], string> = {
  PROPOSED: 'This follow-up is waiting for a decision.',
  APPROVED: 'This follow-up was already approved.',
  REJECTED: 'This follow-up was already rejected.',
  CREATED: 'This follow-up was already approved and its issue created.',
};

async function readFinding(runner: SqlRunner, findingId: string): Promise<Finding | null> {
  const [row] = await runner.read<FindingRow>(findingQuery(findingId));
  return row ? parseFinding(row) : null;
}

async function readAction(runner: SqlRunner, actionId: string): Promise<FindingAction | null> {
  const [row] = await runner.read<ActionRow>(actionQuery(actionId));
  return row ? parseAction(row) : null;
}

/**
 * Adds a follow-up's change to the decision log (docs/data-model.md, `decision_event`), right after the
 * statement that made it: the event is built from the row as it is now, and its id from the follow-up and
 * the status reached, so a second click or a retry adds nothing. A failure is logged and never undoes the
 * change: the Activity list then reads it from the row.
 */
async function logEvent(deps: FollowUpsDeps, f: Finding, actionId: string, to: FindingAction['status'], created?: { actorAccountId: string; at: string }): Promise<void> {
  try {
    const action = await readAction(deps.runner, actionId);
    const event = action ? followUpEvent(action, to, f, uuidFor, created) : null;
    if (event) await deps.runner.write(insertEventStatement(event));
    else deps.log(`Follow-up ${actionId}: no ${to} event, the row does not say who or when`);
  } catch (error) {
    deps.log(`Follow-up ${actionId}: its ${to} event was not written: ${String(error)}`);
  }
}

/** The drafts for a finding from the book loaded now, or why there are none. */
async function draftsFor(runner: SqlRunner, f: Finding): Promise<FollowUpDraft[] | string> {
  const run = await readLatestSeedRun(runner);
  if (!run || run.status !== 'DONE') return 'Load the synthetic book to draft follow-ups: they are written from the loans behind the finding.';
  if (f.monthsOnBook === null) return "This finding has no month on book, so its loans can't be told apart and no follow-up can be drafted.";
  const mix = parsePolicyMix(await runner.read<PolicyMixRow>(policyMixQuery(f.targetCohorts, f.segment, f.monthsOnBook)));
  const drafts = followUpDrafts({
    segment: f.segment,
    metric: f.metric,
    monthsOnBook: f.monthsOnBook,
    baseline: f.baseline,
    current: f.current,
    target: groupName(f.targetCohorts),
    baselineGroup: groupName(f.baselineCohorts),
    targetPolicies: mix,
    exceptionTickets: f.jiraIssueKeys,
  });
  return drafts.length > 0 ? drafts : 'The book loaded now has no loans in this segment, so no follow-up can be drafted.';
}

const actionView = (a: FindingAction, drafts: readonly FollowUpDraft[]): FollowUpView => ({
  actionId: a.actionId,
  title: a.title,
  description: a.description,
  draft: a.draft,
  status: a.status,
  jiraKey: a.jiraKey,
  href: a.jiraKey ? issueHref(a.jiraKey) : null,
  proposedBy: a.proposedBy,
  proposedAt: a.proposedAt,
  decidedBy: a.approvedBy,
  decidedAt: a.approvedAt,
  asDrafted: drafts.some((d) => d.draft === a.draft && d.title === a.title),
  assignee: a.ownerAccountId,
  dueDate: a.dueDate,
});

/** Which fields the follow-up project's create screen takes, asked of Jira as the viewer; null when it couldn't be asked. */
async function fieldsFor(deps: Pick<FollowUpsDeps, 'atl' | 'log'>, project: FollowUpProject): Promise<CreateFieldsView> {
  try {
    return await createFields(deps.atl, project.projectId, project.issueTypeId);
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Could not read the create screen: ${String(error)}`);
    return null;
  }
}

/** Whether the viewer may approve and reject: asked of Jira only when something waits for it. */
async function approveState(deps: FollowUpsDeps, project: FollowUpProject | null, waiting: boolean): Promise<ApproveState> {
  if (!project) return { state: 'NO_PROJECT', isAdmin: await deps.isAdmin() };
  if (!deps.hasScopes(JIRA_WRITE_SCOPES)) return { state: 'SCOPES_PENDING' };
  if (!waiting) return { state: 'READY' };
  try {
    return (await canCreateIssues(deps.atl, project.projectId)) ? { state: 'READY', fields: await fieldsFor(deps, project) } : { state: 'NO_PERMISSION' };
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Could not check the Create issues permission: ${String(error)}`);
    return { state: 'FAILED', message: failureText('check whether you can create issues in the follow-up project', error) };
  }
}

/** The tab as it is now, for a finding. */
async function viewFor(deps: FollowUpsDeps, f: Finding): Promise<FollowUpsView> {
  const { actions, more } = parseActionList(await deps.runner.read<ActionRow>(actionsForFindingQuery(f.findingId)));
  const drafts = await draftsFor(deps.runner, f);
  const proposed = new Set(actions.map((a) => a.draft));
  const project = await deps.readProject();
  const waiting = actions.some((a) => a.status === 'PROPOSED' || a.status === 'APPROVED');
  return {
    outcome: 'READY',
    project: project ? { projectKey: project.projectKey, projectName: project.projectName, issueTypeName: project.issueTypeName } : null,
    approve: await approveState(deps, project, waiting),
    drafts: typeof drafts === 'string' ? [] : drafts.filter((d) => !proposed.has(d.draft)),
    draftsBlocked: typeof drafts === 'string' ? drafts : null,
    actions: actions.map((a) => actionView(a, typeof drafts === 'string' ? [] : drafts)),
    more,
  };
}

const findingIdOf = (payload: unknown) => (payload && typeof payload === 'object' ? (payload as Record<string, unknown>).findingId : undefined);
const actionIdOf = (payload: unknown) => (payload && typeof payload === 'object' ? (payload as Record<string, unknown>).actionId : undefined);

export async function readFollowUps(payload: unknown, deps: FollowUpsDeps): Promise<FollowUpsView> {
  const findingId = findingIdOf(payload);
  if (!isFindingId(findingId)) return { outcome: 'NOT_FOUND' };
  const f = await readFinding(deps.runner, findingId);
  return f ? viewFor(deps, f) : { outcome: 'NOT_FOUND' };
}

async function answer(deps: FollowUpsDeps, f: Finding, ok: boolean, message: string | null): Promise<FollowUpsResult> {
  return { ok, message, view: await viewFor(deps, f) };
}

/** Saves the drafts kept, as edited, as PROPOSED. Only kinds code drafts for this finding now are taken. */
export async function runPropose(payload: unknown, accountId: string | null, deps: FollowUpsDeps): Promise<FollowUpsResult> {
  const findingId = findingIdOf(payload);
  if (!isFindingId(findingId)) return { ok: false, message: 'There is no such finding.', view: { outcome: 'NOT_FOUND' } };
  const f = await readFinding(deps.runner, findingId);
  if (!f) return { ok: false, message: 'There is no such finding.', view: { outcome: 'NOT_FOUND' } };
  if (!accountId) return answer(deps, f, false, NO_ACCOUNT);
  const sent = (payload as { drafts?: unknown }).drafts;
  if (!Array.isArray(sent) || sent.length === 0) return answer(deps, f, false, 'Keep at least one follow-up to propose.');
  if (sent.length > MAX_DRAFTS) return answer(deps, f, false, 'Credenza drafts at most four follow-ups for a finding.');
  const drafts = await draftsFor(deps.runner, f);
  if (typeof drafts === 'string') return answer(deps, f, false, drafts);
  const kinds = new Set(drafts.map((d) => d.draft));
  const { actions } = parseActionList(await deps.runner.read<ActionRow>(actionsForFindingQuery(f.findingId)));
  const proposed = new Set(actions.map((a) => a.draft));
  const checked: Array<{ draft: FollowUpDraft['draft']; title: string; description: string }> = [];
  for (const item of sent as unknown[]) {
    const { draft, title, description } = (item ?? {}) as { draft?: unknown; title?: unknown; description?: unknown };
    if (!isDraftKind(draft) || !kinds.has(draft) || checked.some((c) => c.draft === draft)) return answer(deps, f, false, 'One of the follow-ups is not one Credenza drafted for this finding. Reload the page and try again.');
    if (proposed.has(draft)) return answer(deps, f, false, 'One of the follow-ups was already proposed. Reload the page to see it.');
    const text = checkFollowUpText(title, description);
    if (typeof text === 'string') return answer(deps, f, false, text);
    checked.push({ draft, ...text });
  }
  const proposedAt = sqlDateTime(deps.now());
  for (const c of checked) {
    const actionId = actionIdFor(f.findingId, c.draft);
    await deps.runner.write(insertActionStatement({ actionId, findingId: f.findingId, ...c, proposedBy: accountId, proposedAt }));
    await logEvent(deps, f, actionId, 'PROPOSED');
  }
  deps.log(`Finding ${f.findingId}: proposed ${checked.map((c) => c.draft).join(', ')}`);
  return answer(deps, f, true, null);
}

/**
 * The follow-up project, read again from Jira as the viewer, when they may approve and reject; otherwise why not.
 * The same check says who may change an investigation's status or owner (src/investigation/decisions.ts).
 */
export async function approverCheck(deps: Pick<FollowUpsDeps, 'readProject' | 'hasScopes' | 'atl'>, what = 'approve or reject follow-ups'): Promise<{ project: FollowUpProject } | string> {
  const saved = await deps.readProject();
  if (!saved) return NO_PROJECT;
  if (!deps.hasScopes(JIRA_WRITE_SCOPES)) return SCOPES_PENDING;
  const project = await projectByKey(deps.atl, saved.projectKey);
  if (!project || project.id !== saved.projectId) return `Jira could not find the follow-up project ${saved.projectName} (${saved.projectKey}), or you can't see it. A Jira admin can pick it again in Credenza admin.`;
  if (!project.issueTypes.some((t) => t.id === saved.issueTypeId)) return `${project.name} no longer has the issue type ${saved.issueTypeName}. A Jira admin can pick another in Credenza admin.`;
  if (!(await canCreateIssues(deps.atl, project.id))) return `You can't create issues in ${project.name}, so you can't ${what}. A Jira admin can give you the Create issues permission there.`;
  return { project: saved };
}

/**
 * What the issue left out of what was approved, in plain words: a field Jira doesn't let the approver set
 * when creating (not on the create screen, or no permission to set it), or one Jira refused with its words.
 */
export function leftOutWords(
  project: Pick<FollowUpProject, 'projectName' | 'issueTypeName'>,
  missing: { assignee: boolean; dueDate: boolean },
  refused: { assignee: string | null; dueDate: string | null } | null,
): string | null {
  const lacks = [missing.assignee ? 'an assignee' : null, missing.dueDate ? 'a due date' : null].filter((x): x is string => x !== null);
  const parts: string[] = [];
  if (lacks.length > 0) {
    parts.push(
      `Jira doesn't let you set ${lacks.join(' or ')} when creating a ${project.issueTypeName} in ${project.projectName} (the create screen has no field for it, or you lack the permission), so the issue was made without ${lacks.length === 2 ? 'them' : 'it'}. Credenza keeps what you picked, and Remediation shows it.`,
    );
  }
  if (refused?.assignee) parts.push(`Jira would not assign the issue (${refused.assignee}), so it was made unassigned. Assign it in Jira.`);
  if (refused?.dueDate) parts.push(`Jira would not take the due date (${refused.dueDate}), so it was made without one. Credenza keeps the date.`);
  return parts.length > 0 ? parts.join(' ') : null;
}

/**
 * The issue for an APPROVED action: the one made before if Jira finds it, otherwise a new one, with the
 * assignee and due date approved where the create screen takes them; then CREATED. If Jira refuses the
 * assignee, nothing was made, so it is made once more without one. Says what the issue left out, or null.
 */
async function createFor(deps: FollowUpsDeps, a: FindingAction, f: Finding, project: FollowUpProject, accountId: string): Promise<string | null> {
  const found = await issueForAction(deps.atl, a.actionId, project.projectId);
  const view = findingView(f);
  let note: string | null = null;
  let key = found;
  if (!key) {
    const wanted = a.ownerAccountId !== null || a.dueDate !== null;
    // When the screen can't be read, both are sent and Jira says what it refuses.
    const fields: CreateFields = (wanted ? await fieldsFor(deps, project) : null) ?? { assignee: true, dueDate: true };
    const issue = {
      projectId: project.projectId,
      issueTypeId: project.issueTypeId,
      summary: a.title,
      description: `${a.description}\n\nFrom a Credenza finding: ${segmentWords(view.segment)}; ${comparisonWords(view)}.`,
      actionId: a.actionId,
      findingId: f.findingId,
      assignee: fields.assignee ? a.ownerAccountId : null,
      dueDate: fields.dueDate ? a.dueDate : null,
    };
    let refused: { assignee: string | null; dueDate: string | null } | null = null;
    try {
      key = await createIssue(deps.atl, issue);
    } catch (error) {
      // A 400 that names the assignee or the due date created nothing: made once more without the field(s) named.
      const named = refusedFields(error);
      // Only a field that was sent counts as refused: Jira can name one it was never given.
      refused = named && { assignee: issue.assignee ? named.assignee : null, dueDate: issue.dueDate ? named.dueDate : null };
      if (!refused || (!refused.assignee && !refused.dueDate)) throw error;
      deps.log(`Follow-up ${a.actionId}: Jira refused ${[refused.assignee ? 'the assignee' : '', refused.dueDate ? 'the due date' : ''].filter(Boolean).join(' and ')}, made again without`);
      key = await createIssue(deps.atl, { ...issue, assignee: refused.assignee ? null : issue.assignee, dueDate: refused.dueDate ? null : issue.dueDate });
    }
    note = leftOutWords(project, { assignee: a.ownerAccountId !== null && !fields.assignee, dueDate: a.dueDate !== null && !fields.dueDate }, refused);
  }
  const changed = await deps.runner.write(createdActionStatement(a.actionId, key));
  // Only the create holding the claim gets here, so the row is still APPROVED; anything else is logged.
  deps.log(changed === 1 ? `Follow-up ${a.actionId}: issue ${key} ${found ? 'found' : 'created'}` : `Follow-up ${a.actionId}: issue ${key} ${found ? 'found' : 'created'}, but another was stored first`);
  if (changed === 1) await logEvent(deps, f, a.actionId, 'CREATED', { actorAccountId: accountId, at: sqlDateTime(deps.now()) });
  return note;
}

type Step = 'approve' | 'reject' | 'create';

/**
 * Jira's search can lag a create by seconds, so an issue made by a call whose answer was lost may not be
 * found at once. A search-and-create claims the action first (`claimCreateStatement`), and another can
 * claim it only this long after: of two at once one goes ahead, and a retry waits for the search.
 */
export const RETRY_AFTER_MS = 60_000;
const TOO_SOON = 'Jira may still be making this issue. Try "Create the issue" again in a minute, so it is not made twice.';

/** Approve, reject, or create the issue again: the action and its finding read, the viewer checked, then the step. */
async function decide(step: Step, payload: unknown, accountId: string | null, deps: FollowUpsDeps): Promise<FollowUpsResult> {
  const actionId = actionIdOf(payload);
  if (!isActionId(actionId)) return { ok: false, message: NO_SUCH, view: { outcome: 'NOT_FOUND' } };
  const action = await readAction(deps.runner, actionId);
  const f = action ? await readFinding(deps.runner, action.findingId) : null;
  if (!action || !f) return { ok: false, message: NO_SUCH, view: { outcome: 'NOT_FOUND' } };
  if (!accountId) return answer(deps, f, false, NO_ACCOUNT);
  const expected = step === 'create' ? 'APPROVED' : 'PROPOSED';
  if (action.status !== expected) return answer(deps, f, false, DECIDED[action.status]);

  let text: { title: string; description: string } | null = null;
  let assignment = { ownerAccountId: null as string | null, dueDate: null as string | null };
  if (step === 'approve') {
    const { title, description, assignee, dueDate } = payload as { title?: unknown; description?: unknown; assignee?: unknown; dueDate?: unknown };
    const checked = checkFollowUpText(title, description);
    if (typeof checked === 'string') return answer(deps, f, false, checked);
    const owner = checkAssignee(assignee);
    if ('error' in owner) return answer(deps, f, false, owner.error);
    const due = checkDueDate(dueDate);
    if ('error' in due) return answer(deps, f, false, due.error);
    text = checked;
    assignment = { ownerAccountId: owner.assignee, dueDate: due.dueDate };
  }

  let project: FollowUpProject;
  try {
    const check = await approverCheck(deps);
    if (typeof check === 'string') return answer(deps, f, false, check);
    project = check.project;
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Could not check the follow-up project: ${String(error)}`);
    return answer(deps, f, false, failureText('check the follow-up project', error));
  }

  const at = sqlDateTime(deps.now());
  if (step === 'reject') {
    const changed = await deps.runner.write(rejectActionStatement(actionId, accountId, at));
    deps.log(`Follow-up ${actionId}: ${changed === 1 ? 'rejected' : 'already decided'}`);
    if (changed === 1) await logEvent(deps, f, actionId, 'REJECTED');
    return answer(deps, f, changed === 1, changed === 1 ? null : 'Someone else decided this follow-up first.');
  }
  if (step === 'approve' && text) {
    const changed = await deps.runner.write(approveActionStatement(actionId, text.title, text.description, accountId, at, assignment));
    if (changed !== 1) return answer(deps, f, false, 'Someone else decided this follow-up first.');
    deps.log(`Follow-up ${actionId}: approved`);
    await logEvent(deps, f, actionId, 'APPROVED');
  }
  const approved = await readAction(deps.runner, actionId);
  if (!approved || approved.status !== 'APPROVED') return answer(deps, f, approved?.status === 'CREATED', null);
  const now = deps.now();
  const claimed = await deps.runner.write(claimCreateStatement(actionId, sqlDateTime(now), sqlDateTime(new Date(now.getTime() - RETRY_AFTER_MS))));
  if (claimed !== 1) return answer(deps, f, false, TOO_SOON);
  try {
    return answer(deps, f, true, await createFor(deps, approved, f, project, accountId));
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Follow-up ${actionId}: the issue was not created: ${String(error)}`);
    return answer(deps, f, false, `${step === 'approve' ? 'Approved. ' : ''}${failureText('create the issue', error)} Use "Create the issue" to try again in a minute.`);
  }
}

export const runApprove = (payload: unknown, accountId: string | null, deps: FollowUpsDeps) => decide('approve', payload, accountId, deps);
export const runReject = (payload: unknown, accountId: string | null, deps: FollowUpsDeps) => decide('reject', payload, accountId, deps);
export const runCreateIssue = (payload: unknown, accountId: string | null, deps: FollowUpsDeps) => decide('create', payload, accountId, deps);

const deps = (): FollowUpsDeps => ({
  runner: forgeSql,
  atl: asUserClient(),
  readProject: kvsFollowUpProjectStore.read,
  isAdmin: () => isJiraAdmin(),
  hasScopes,
  now: () => new Date(),
  log: (line) => console.log(`[credenza-follow-ups] ${line}`),
});

const NO_SETUP: FollowUpsResult = { ok: false, message: 'Credenza is still setting up its tables. Try again once setup is complete.', view: { outcome: 'NO_SETUP' } };

/** What the resolvers call, as the viewer. Before setup is complete there is no table to read or write. */
export async function getFollowUps(payload: unknown): Promise<FollowUpsView> {
  return (await isSetupReady()) ? readFollowUps(payload, deps()) : { outcome: 'NO_SETUP' };
}
export async function proposeFollowUps(payload: unknown, accountId: string | null): Promise<FollowUpsResult> {
  return (await isSetupReady()) ? runPropose(payload, accountId, deps()) : NO_SETUP;
}
export async function approveFollowUp(payload: unknown, accountId: string | null): Promise<FollowUpsResult> {
  return (await isSetupReady()) ? runApprove(payload, accountId, deps()) : NO_SETUP;
}
export async function rejectFollowUp(payload: unknown, accountId: string | null): Promise<FollowUpsResult> {
  return (await isSetupReady()) ? runReject(payload, accountId, deps()) : NO_SETUP;
}
export async function createFollowUpIssue(payload: unknown, accountId: string | null): Promise<FollowUpsResult> {
  return (await isSetupReady()) ? runCreateIssue(payload, accountId, deps()) : NO_SETUP;
}
