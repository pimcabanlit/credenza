// The Credenza agent's follow-up actions (docs/build-plan.md, Phase 4 task 2; docs/architecture.md, "The
// agent"). get-follow-ups reads a finding's Follow-ups section as the page does (readFollowUps): the drafts
// code wrote and not yet proposed, and those proposed with their status. propose-follow-ups saves some of
// those drafts, word for word, as PROPOSED through the page's own runPropose, with the person asking (from
// the function's context) as the proposer.
//
// The agent writes no follow-up text: it names kinds, and the title and description are the ones code
// drafted. Nothing here approves, rejects or creates anything in Jira: a person who can create issues in
// the follow-up project does that on the finding's page, where runApprove checks them with Jira. The
// manifest gives propose-follow-ups the CREATE verb, so Rovo asks the person before it runs.
//
// A proposed follow-up's title can have been edited by a person on the page, so it comes back as quoted
// text, never in the summary; while it is still word for word as Credenza drafts it, it is in the items too.

import type { DraftKind } from '@credenza/core';
import { comparisonWords, segmentWords } from '../frontend/findings-text';
import { standingItem, standingWords } from './standing';
import { issueHref } from '../investigation/explain';
import { readFollowUps, runPropose, SCOPES_PENDING, type FollowUpsDeps } from '../investigation/follow-ups';
import type { ApproveState, FollowUpsView } from '../shared/follow-ups';
import type { FindingView } from '../shared/investigation';
import { readFindingView, refusal, type AgentDeps } from './actions';
import { draftKindsOf, findingIdOf, type Inputs } from './inputs';
import { findingUrl, FINDINGS_WHERE, siteLink, type LinkBase } from './links';
import { count, quote, type ActionLink, type Outcome, type Quoted } from './respond';

type Ready = Extract<FollowUpsView, { outcome: 'READY' }>;

const NO_FINDING = 'There is no finding with that id on this site. explain-cdr-change saves one and returns its id.';

/** The page's deps for follow-ups, over the agent's. */
const followUpsDeps = (deps: AgentDeps): FollowUpsDeps => ({
  runner: deps.runner,
  atl: deps.atl,
  readProject: deps.followUpProject,
  isAdmin: deps.isAdmin,
  hasScopes: deps.hasScopes,
  now: deps.clock,
  log: deps.log,
});

/** The finding and its Follow-ups section, or why not. */
async function read(deps: AgentDeps, findingId: string): Promise<{ finding: FindingView; view: Ready } | Outcome> {
  const finding = await readFindingView(deps.runner, findingId);
  if (!finding) return refusal(NO_FINDING);
  const view = await readFollowUps({ findingId }, followUpsDeps(deps));
  if (view.outcome !== 'READY') return refusal(NO_FINDING);
  return { finding, view };
}

/** Who approves, in one sentence: where approved follow-ups go, or why none can be approved yet. */
function approveWords(view: Ready): string {
  const where = view.project ? `${view.project.projectName} (${view.project.projectKey})` : null;
  const state: ApproveState = view.approve;
  switch (state.state) {
    case 'NO_PROJECT':
      return 'None can be approved yet: a Jira admin first picks the follow-up project in Credenza admin.';
    case 'SCOPES_PENDING':
      return SCOPES_PENDING;
    case 'NO_PERMISSION':
      return `You can't create issues in ${where}, so someone who can approves or rejects them on the finding's page.`;
    case 'FAILED':
      return `A person who can create issues in ${where} approves or rejects each one on the finding's page. ${state.message}`;
    case 'READY':
      return `A person who can create issues in ${where} approves or rejects each one on the finding's page; only an approved one becomes a ${view.project?.issueTypeName ?? 'Jira'} issue there, created as them.`;
  }
}

const kindList = (kinds: readonly string[]) => kinds.join(', ');

/** The finding's link, and each created issue's, as Credenza names them. */
function linksFor(base: LinkBase, findingId: string, view: Ready): ActionLink[] {
  const links: ActionLink[] = [];
  const page = findingUrl(base, findingId, 'follow-ups');
  if (page) links.push({ title: 'The finding in Credenza, where its Follow-ups section approves them', url: page });
  for (const a of view.actions) {
    const url = a.jiraKey ? siteLink(base, issueHref(a.jiraKey)) : null;
    if (url) links.push({ title: `Follow-up issue ${a.jiraKey}`, url });
  }
  return links;
}

/**
 * The proposed follow-ups: their status in items, their titles (a person may have edited them) quoted. A title
 * still word for word as Credenza drafts it from the book is code's text, so it is in items too, as the drafts are.
 */
function proposedParts(view: Ready): { items: unknown[]; quoted: Quoted[]; words: string } {
  const items = view.actions.map((a) => ({
    actionId: a.actionId,
    kind: a.draft,
    status: a.status,
    jiraKey: a.jiraKey,
    ...(a.asDrafted ? { draftedTitle: a.title } : {}),
    proposedAt: a.proposedAt,
    decidedAt: a.decidedAt,
  }));
  const quoted = view.actions.map((a) => quote(`Title of the ${a.draft ?? 'follow-up'} follow-up (${a.status}${a.jiraKey ? `, ${a.jiraKey}` : ''})`, a.title));
  const byStatus = (['PROPOSED', 'APPROVED', 'CREATED', 'REJECTED'] as const)
    .map((s) => [s, view.actions.filter((a) => a.status === s)] as const)
    .filter(([, list]) => list.length > 0)
    .map(([s, list]) => `${count(list.length)} ${s}${s === 'CREATED' ? ` (${list.map((a) => a.jiraKey).filter(Boolean).join(', ')})` : ''}`);
  const words = view.actions.length > 0 ? `Proposed: ${byStatus.join(', ')}${view.more ? ', and more' : ''}.` : 'None proposed yet.';
  return { items, quoted, words };
}

const draftItems = (view: Ready) => view.drafts.map((d) => ({ kind: d.draft, title: d.title, description: d.description }));

// get-follow-ups

/** A finding's follow-ups as its Follow-ups section shows them. Writes nothing. */
export async function getFollowUps(deps: AgentDeps, inputs: Inputs): Promise<Outcome> {
  const findingId = findingIdOf(inputs.findingId);
  if (typeof findingId !== 'string') return refusal(findingId.reason);
  const got = await read(deps, findingId);
  if ('outcome' in got) return got;
  const { finding, view } = got;
  const base = await deps.linkBase();
  const proposed = proposedParts(view);
  const drafts =
    view.draftsBlocked ??
    (view.drafts.length > 0
      ? `Drafted by Credenza and not yet proposed: ${count(view.drafts.length)} (${kindList(view.drafts.map((d) => d.draft))}).`
      : 'Every follow-up Credenza drafted for it is proposed.');
  const where = findingUrl(base, findingId) ? '' : ` Find the finding in ${FINDINGS_WHERE}.`;
  const summary = `The finding: ${segmentWords(finding.segment)}, ${comparisonWords(finding)}. ${drafts} ${proposed.words} ${approveWords(view)}${where} ${standingWords(finding.status)}`;
  const next =
    view.drafts.length > 0
      ? [`propose-follow-ups with findingId ${findingId} and the kinds the user picks (or none for all ${count(view.drafts.length)}), only once the user asks to propose them`]
      : [];
  return {
    outcome: 'READY',
    findingId,
    response: { summary, figures: [], items: [{ findingId, ...standingItem(finding.status), drafts: draftItems(view) }, ...proposed.items], links: linksFor(base, findingId, view), quoted: proposed.quoted, next },
  };
}

// propose-follow-ups

/**
 * Saves the named drafts (or every one not yet proposed) as PROPOSED, word for word as code drafted them,
 * proposed by the person asking. A kind already proposed is left as it is and said so; a kind Credenza
 * didn't draft for this finding refuses the whole call. Nothing is created in Jira.
 */
export async function proposeFollowUps(deps: AgentDeps, inputs: Inputs, accountId: string): Promise<Outcome> {
  const findingId = findingIdOf(inputs.findingId);
  if (typeof findingId !== 'string') return refusal(findingId.reason);
  const kinds = draftKindsOf(inputs.kinds);
  if (kinds !== null && !Array.isArray(kinds)) return refusal(kinds.reason);
  const got = await read(deps, findingId);
  if ('outcome' in got) return got;
  const { finding, view } = got;
  if (view.draftsBlocked) return refusal(view.draftsBlocked);

  const proposedKinds = new Set(view.actions.map((a) => a.draft));
  const drafted = [...view.drafts.map((d) => d.draft), ...view.actions.flatMap((a) => (a.draft ? [a.draft] : []))];
  const wanted: DraftKind[] = kinds ?? view.drafts.map((d) => d.draft as DraftKind);
  const unknown = wanted.filter((k) => !drafted.includes(k));
  if (unknown.length > 0) return refusal(`Credenza drafted no ${kindList(unknown)} follow-up for this finding. Its follow-ups: ${kindList(drafted)}.`);
  const already = wanted.filter((k) => proposedKinds.has(k));
  const chosen = view.drafts.filter((d) => wanted.includes(d.draft as DraftKind));
  const base = await deps.linkBase();
  if (chosen.length === 0) {
    const summary = already.length > 0 ? `Already proposed, so nothing changed: ${kindList(already)}. ${approveWords(view)}` : `Every follow-up Credenza drafted for this finding is already proposed. ${approveWords(view)}`;
    return { outcome: 'NOTHING', findingId, response: { summary, figures: [], items: proposedParts(view).items, links: linksFor(base, findingId, view), quoted: proposedParts(view).quoted, next: [] } };
  }

  const result = await runPropose({ findingId, drafts: chosen.map(({ draft, title, description }) => ({ draft, title, description })) }, accountId, followUpsDeps(deps));
  if (!result.ok || result.view.outcome !== 'READY') return refusal(result.message ?? 'Credenza could not propose them. Ask again for the follow-ups as they are now.');
  const after = result.view;
  const made = after.actions.filter((a) => chosen.some((d) => d.draft === a.draft));
  const titles = chosen.map((d) => `"${d.title}"`).join('; ');
  const summary =
    `Proposed ${count(chosen.length)} ${chosen.length === 1 ? 'follow-up' : 'follow-ups'} for ${segmentWords(finding.segment)}, as Credenza drafted ${chosen.length === 1 ? 'it' : 'them'}: ${titles}. ` +
    `${chosen.length === 1 ? 'It waits' : 'They wait'} on the finding's page as PROPOSED. Nothing is created in Jira until a person approves ${chosen.length === 1 ? 'it' : 'one'} there. ` +
    `${already.length > 0 ? `Already proposed before, left as they were: ${kindList(already)}. ` : ''}${approveWords(after)}` +
    (findingUrl(base, findingId) ? '' : ` Find the finding in ${FINDINGS_WHERE}.`);
  return {
    outcome: 'PROPOSED',
    findingId,
    response: {
      summary,
      figures: [],
      items: made.map((a) => ({ actionId: a.actionId, kind: a.draft, status: a.status, title: chosen.find((d) => d.draft === a.draft)!.title })),
      links: linksFor(base, findingId, after),
      quoted: [],
      next: [],
    },
  };
}
