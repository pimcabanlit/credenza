// The Credenza agent's get-decision-history action (docs/build-plan.md, Phase 6 task 6; docs/architecture.md,
// "The agent"): who decided what and when, across investigations or for one, as the Decision history section
// reads it (readDecisionHistory). It adds and changes no decision: the log is append-only, and the only write
// a read can make is Activity's own, finishing a status change that stopped between its event and its row.
//
// People are "you" when it was the person asking, otherwise "a person": the app has no scope to read people's
// names, so the agent points to Decision history, where the page shows them. A reason and a follow-up's title
// are a person's text: they come back as quoted text, never in the summary.

import { readDecisionHistory } from '../investigation/history';
import { routePath } from '../frontend/routing';
import type { HistoryLine } from '../shared/decisions';
import { refusal, type AgentDeps } from './actions';
import { findingIdOf, type Inputs } from './inputs';
import type { LinkBase } from './links';
import { count, quote, type ActionLink, type Outcome, type Quoted } from './respond';

/** The most decisions one answer lists, newest first; the page lists the rest. */
export const MAX_HISTORY_ITEMS = 40;

const NO_FINDING = 'There is no finding with that id on this site. explain-cdr-change saves one and returns its id.';
const WHERE = 'Jira > Apps > Credenza > Decision history';

const historyUrl = (base: LinkBase, findingId: string | null) =>
  base.site && base.page ? `${base.site}${base.page}${routePath(findingId ? { section: 'history', findingId } : 'history')}` : null;

/** What changed, in a few words, as code says it. */
function change(line: HistoryLine): string {
  switch (line.kind) {
    case 'OPENED':
      return 'opened the investigation';
    case 'STATUS':
      return `changed the status from ${line.from} to ${line.to}`;
    case 'OWNER':
      return line.to === null ? 'left it with no owner' : 'changed the owner';
    case 'FOLLOW_UP':
      return line.to === 'CREATED' ? `created the follow-up's Jira issue${line.followUp?.jiraKey ? ` ${line.followUp.jiraKey}` : ''}` : `moved a follow-up to ${line.to}`;
  }
}

/** A person without a name or an account id: the person asking is "you". */
const person = (id: string | null, accountId: string, none: string) => (id === null ? none : id === accountId ? 'you' : 'a person');
const who = (line: HistoryLine, accountId: string) => person(line.actorAccountId, accountId, 'unknown');

/** One investigation's decisions, or every one's, newest first. Decides nothing. */
export async function getDecisionHistory(deps: AgentDeps, inputs: Inputs, accountId: string): Promise<Outcome> {
  const asked = inputs.findingId === undefined || inputs.findingId === null || (typeof inputs.findingId === 'string' && inputs.findingId.trim() === '') ? null : findingIdOf(inputs.findingId);
  if (asked !== null && typeof asked !== 'string') return refusal(asked.reason);
  const view = await readDecisionHistory(asked ? { findingId: asked } : {}, { runner: deps.runner, log: deps.log });
  if (view.outcome !== 'READY') return refusal(view.outcome === 'NOT_FOUND' ? NO_FINDING : 'Credenza is still setting up its tables.');

  const lines = view.lines.slice(0, MAX_HISTORY_ITEMS);
  const base = await deps.linkBase();
  const tally = (kind: HistoryLine['kind']) => view.lines.filter((l) => l.kind === kind).length;
  const investigations = new Set(view.lines.map((l) => l.findingId)).size;
  const scope = asked ? `For ${view.lines[0]?.investigation ?? view.investigations.find((i) => i.findingId === asked)?.name ?? 'this investigation'}` : `Across ${count(investigations)} ${investigations === 1 ? 'investigation' : 'investigations'}`;
  const parts = [
    `${count(tally('STATUS'))} status ${tally('STATUS') === 1 ? 'change' : 'changes'}`,
    `${count(tally('OWNER'))} owner ${tally('OWNER') === 1 ? 'change' : 'changes'}`,
    `${count(tally('FOLLOW_UP'))} follow-up ${tally('FOLLOW_UP') === 1 ? 'change' : 'changes'}`,
    `${count(tally('OPENED'))} ${tally('OPENED') === 1 ? 'investigation' : 'investigations'} opened`,
  ];
  const shown = view.lines.length > lines.length ? ` The newest ${count(lines.length)} are listed; Decision history has the rest.` : '';
  const cut = view.cutoff ? ` Only decisions since ${view.cutoff} UTC were read.` : view.more ? ' Only the newest changes were read.' : '';
  const summary =
    view.lines.length === 0
      ? `${scope}: nothing has been decided yet. The decision log is only ever added to.`
      : `${scope}: ${parts.join(', ')}, newest first.${shown}${cut} The decision log is only ever added to; people other than you are named on the Decision history page.`;

  const quoted: Quoted[] = [];
  const items = lines.map((l) => {
    if (l.reason) quoted.push(quote(`Reason written for ${l.investigation}, ${l.from} to ${l.to}, ${l.at} UTC`, l.reason));
    if (l.followUp?.title) quoted.push(quote(`Title of the follow-up in ${l.investigation} (${l.to})`, l.followUp.title));
    return {
      at: `${l.at} UTC`,
      findingId: l.findingId,
      investigation: l.investigation,
      by: who(l, accountId),
      what: change(l),
      kind: l.kind,
      // An owner change's from and to are people: said as "you" or "a person", never as account ids.
      from: l.kind === 'OWNER' ? person(l.from, accountId, 'nobody') : l.from,
      to: l.kind === 'OWNER' ? person(l.to, accountId, 'nobody') : l.to,
      ...(l.followUp ? { followUp: { actionId: l.followUp.actionId, jiraKey: l.followUp.jiraKey } } : {}),
      hasReason: l.reason !== null,
    };
  });
  const links: ActionLink[] = [];
  const url = historyUrl(base, asked);
  if (url) links.push({ title: asked ? "The investigation's Decision history in Credenza, with each person's name" : "Decision history in Credenza, with each person's name", url });
  return {
    outcome: 'READY',
    ...(asked ? { findingId: asked } : {}),
    response: { summary: url ? summary : `${summary} Find it in ${WHERE}.`, figures: [], items, links, quoted, next: [] },
  };
}
