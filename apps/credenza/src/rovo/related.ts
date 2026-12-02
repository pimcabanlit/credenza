// The Credenza agent's find-related-work action (Phase 4, task 4; docs/architecture.md, "Related work"):
// what Teamwork Graph links to a finding's policy pages, exception tickets and follow-up issues, read as
// the person asking through the function the finding page's Related work section calls (runRelated). It
// writes nothing. Page titles, issue summaries and people's names are the site's: they come back only as
// quoted text and links, never in the summary, which code writes from counts.

import { comparisonWords, segmentWords } from '../frontend/findings-text';
import { relatedNotReady } from '../frontend/related-text';
import { runRelated } from '../investigation/related';
import { readFindingView, refusal, type AgentDeps } from './actions';
import { findingIdOf, type Inputs } from './inputs';
import { findingUrl, FINDINGS_WHERE, siteLink } from './links';
import { count, figure, plain, quote, type ActionLink, type Figure, type Outcome, type Quoted } from './respond';

const NO_FINDING = 'There is no finding with that id on this site. explain-cdr-change saves one and returns its id.';

/** The most items of each kind an answer lists; the rest are counted. */
export const MAX_RELATED_LISTED = 10;

const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;

export async function findRelatedWork(deps: AgentDeps, inputs: Inputs): Promise<Outcome> {
  const findingId = findingIdOf(inputs.findingId);
  if (typeof findingId !== 'string') return refusal(findingId.reason);
  const f = await readFindingView(deps.runner, findingId);
  if (!f) return refusal(NO_FINDING);
  const view = await runRelated({ findingId }, deps);
  if (view.outcome === 'NOT_FOUND' || view.outcome === 'NO_SETUP') return refusal(NO_FINDING);
  if (view.outcome !== 'READY') return { outcome: view.outcome, findingId, response: plain(relatedNotReady(view) ?? '') };

  const base = await deps.linkBase();
  const links: ActionLink[] = [];
  const quoted: Quoted[] = [];
  const findingLink = findingUrl(base, findingId, 'related');
  if (findingLink) links.push({ title: 'The finding in Credenza (Related work section)', url: findingLink });

  for (const i of view.issues.slice(0, MAX_RELATED_LISTED)) {
    const url = siteLink(base, i.href);
    if (url) links.push({ title: `Jira issue ${i.key}`, url });
    quoted.push(quote(`Summary of Jira issue ${i.key}, linked from ${i.from.join(', ')}`, i.summary));
  }
  for (const p of view.pages.slice(0, MAX_RELATED_LISTED)) {
    const url = siteLink(base, p.href);
    if (url) links.push({ title: 'A Confluence page linked from the policy or decision pages', url });
    // The policy pages it is linked from are named by their titles, which are site text: only counted here.
    quoted.push(quote(`Title of a Confluence page linked from ${plural(p.from.length, 'policy or decision page', 'policy or decision pages')}`, p.title));
  }
  for (const person of view.people.slice(0, MAX_RELATED_LISTED)) {
    // The roles name the policy pages by title, so they stay in the quoted text with the name.
    quoted.push(quote('A person Teamwork Graph names as an owner or contributor of the policy or decision pages, with their roles', `${person.name}: ${person.roles.join('; ')}`));
  }

  const figures: Figure[] = [
    figure('Work items linked to the tickets and follow-ups', count(view.issues.length), 'Teamwork Graph, as you can see it', 'Teamwork Graph'),
    figure('Pages linked from the policy and decision pages', count(view.pages.length), 'Teamwork Graph, as you can see it', 'Teamwork Graph'),
    figure('Owners and contributors of the policy and decision pages', count(view.people.length), 'Teamwork Graph, as you can see it', 'Teamwork Graph'),
  ];
  const asked = [
    view.started.pages.length > 0 ? plural(view.started.pages.length, 'policy or decision page', 'policy and decision pages') : null,
    view.started.issues.length > 0 ? plural(view.started.issues.length, 'ticket or follow-up issue', 'tickets and follow-up issues') : null,
  ].filter((x): x is string => x !== null);
  const found =
    view.issues.length + view.pages.length + view.people.length === 0
      ? 'It links nothing to them yet.'
      : `It links ${plural(view.issues.length, 'work item', 'work items')} to the tickets and follow-ups, ${plural(view.pages.length, 'page', 'pages')} to the policy and decision pages, and names ${plural(view.people.length, 'person', 'people')} as their owners or contributors (in the quoted text).`;
  const partial = view.partial ? ' Teamwork Graph answered only part of the request, so some items may be missing.' : '';
  const where = findingLink ? '' : ` Find the finding in ${FINDINGS_WHERE}, on its Related work section.`;
  const summary = `Teamwork Graph, read as you, for the finding ${segmentWords(f.segment)}, ${comparisonWords(f)}: asked about ${asked.join(' and ')}. ${found}${partial}${where}`;
  const items = [
    {
      findingId,
      startedFrom: { policyPages: view.started.pages.length, issueKeys: view.started.issues },
      issues: view.issues.slice(0, MAX_RELATED_LISTED).map((i) => ({ key: i.key, linkedFrom: i.from })),
      pageIds: view.pages.slice(0, MAX_RELATED_LISTED).map((p) => p.id),
      listed: MAX_RELATED_LISTED,
    },
  ];
  return { outcome: 'READY', findingId, response: { summary, figures, items, links, quoted, next: [] } };
}
