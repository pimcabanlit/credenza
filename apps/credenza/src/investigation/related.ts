// A finding's related work from Teamwork Graph (Phase 4, task 4; docs/architecture.md, "Related work"),
// read as the person looking, for the finding page's Related work tab and the agent's find-related-work.
//
// Where the graph starts: the policy pages and exception tickets Explain stored on the finding (Explain
// runs first when it has stored none), and the follow-up issues created from it. Issue ids come from Jira
// as the person, so an issue they can't see is never a starting point. Then one request of curated
// queries (src/atlassian/graph.ts): what each page links to, its owners and contributors, and what each
// issue is linked to. Nothing is stored: the graph is asked again each time, so each person sees what the
// graph lets them see now.
//
// What comes back is the site's text: shown as text and links, never followed, never stored, and never a
// figure (REVIEW.md rule 8). The log line has counts, the graph's error types and the time, never a name
// or a title. Every failure ends in one of the view's plain outcomes; Forge's consent error is passed on.

import { actionsForFindingQuery, findingQuery, isFindingId, parseActionList, parseFinding, type ActionRow, type Finding, type FindingRow } from '@credenza/core';
import { asUserClient, confluenceInstalled, hasScopes, rethrowAuth } from '../atlassian/client';
import { asUserGraph, GRAPH_SCOPES, isCloudId, parseRelated, relatedWorkQuery, type GraphRequest, type ParsedRelated } from '../atlassian/graph';
import { issuesByKey, type IssueId } from '../atlassian/jira';
import { forgeSql } from '../db/forge-sql';
import { isSetupReady } from '../setup/service';
import type { RelatedIssue, RelatedPage, RelatedPerson, RelatedWorkView } from '../shared/investigation';
import { issueHref, pageHref, runExplain, type ExplainDeps } from './explain';

/** The most policy pages, exception tickets and follow-up issues the graph starts from. */
/** Policy pages and decision pages together (Phase 5, task 4 added the decisions). */
export const MAX_START_PAGES = 8;
export const MAX_START_TICKETS = 15;
export const MAX_START_FOLLOW_UPS = 5;
/** The most of each the view lists. */
export const MAX_RELATED = 25;

export interface RelatedDeps extends ExplainDeps {
  graph: GraphRequest;
  /** The site's cloud id, from Forge's context; checked before it goes into an id. */
  cloudId: unknown;
}

/** The finding's follow-up issues: the keys of its CREATED follow-ups, oldest first. */
async function followUpKeys(deps: RelatedDeps, findingId: string): Promise<string[]> {
  const { actions } = parseActionList(await deps.runner.read<ActionRow>(actionsForFindingQuery(findingId)));
  return actions.flatMap((a) => (a.jiraKey ? [a.jiraKey] : []));
}

async function readFinding(deps: RelatedDeps, findingId: string): Promise<Finding | null> {
  const [row] = await deps.runner.read<FindingRow>(findingQuery(findingId));
  return row ? parseFinding(row) : null;
}

function add(list: string[], value: string): void {
  if (!list.includes(value)) list.push(value);
}

/** The graph's answer as the view lists it: repeats merged, each item with where it was found from. Pure. */
export function relatedLists(parsed: ParsedRelated, pageIds: readonly string[], issues: readonly IssueId[]): Pick<Extract<RelatedWorkView, { outcome: 'READY' }>, 'started' | 'pages' | 'issues' | 'people'> {
  const titleOf = (id: string) => parsed.pages.get(id)?.title ?? 'a page with no title';
  const pages = new Map<string, RelatedPage>();
  const people = new Map<string, { accountId: string; name: string; byPage: Map<string, Set<'Owner' | 'Contributor'>> }>();
  // The finding's own pages and issues are where the graph is asked from, so they are never listed as related to it.
  const ownKeys = new Set(issues.map((i) => i.key));
  for (const id of pageIds) {
    const p = parsed.pages.get(id);
    if (!p) continue;
    for (const link of p.links) {
      if (pageIds.includes(link.id)) continue;
      const row = pages.get(link.id) ?? { id: link.id, title: link.title, href: pageHref(link.id), from: [] };
      add(row.from, titleOf(id));
      pages.set(link.id, row);
    }
    for (const [role, list] of [
      ['Owner', p.owners],
      ['Contributor', p.contributors],
    ] as const) {
      for (const person of list) {
        const row = people.get(person.accountId) ?? { ...person, byPage: new Map() };
        const roles = row.byPage.get(id) ?? new Set();
        roles.add(role);
        row.byPage.set(id, roles);
        people.set(person.accountId, row);
      }
    }
  }
  const linked = new Map<string, RelatedIssue>();
  for (const { key } of issues) {
    for (const item of parsed.issues.get(key) ?? []) {
      if (ownKeys.has(item.key)) continue;
      const row = linked.get(item.key) ?? { key: item.key, summary: item.summary, href: issueHref(item.key), from: [] };
      add(row.from, key);
      linked.set(item.key, row);
    }
  }
  const roleWords = (roles: Set<'Owner' | 'Contributor'>, title: string) =>
    roles.has('Owner') && roles.has('Contributor') ? `Owner and contributor of ${title}` : roles.has('Owner') ? `Owner of ${title}` : `Contributor to ${title}`;
  const personRows: RelatedPerson[] = [...people.values()].map((p) => ({
    accountId: p.accountId,
    name: p.name,
    roles: [...p.byPage.entries()].map(([id, roles]) => roleWords(roles, titleOf(id))),
  }));
  // Owners first, then by name, so the person to ask about a policy comes first.
  const owns = (p: RelatedPerson) => (p.roles.some((r) => r.startsWith('Owner')) ? 0 : 1);
  personRows.sort((a, b) => owns(a) - owns(b) || a.name.localeCompare(b.name));
  return {
    started: { pages: pageIds.map(titleOf), issues: issues.map((i) => i.key) },
    pages: [...pages.values()].slice(0, MAX_RELATED),
    issues: [...linked.values()].sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true })).slice(0, MAX_RELATED),
    people: personRows.slice(0, MAX_RELATED),
  };
}

export async function runRelated(payload: unknown, deps: RelatedDeps): Promise<RelatedWorkView> {
  const started = deps.now();
  const findingId = payload && typeof payload === 'object' ? (payload as Record<string, unknown>).findingId : undefined;
  if (!isFindingId(findingId)) return { outcome: 'NOT_FOUND' };
  let f = await readFinding(deps, findingId);
  if (!f) return { outcome: 'NOT_FOUND' };
  if (!deps.hasScopes(GRAPH_SCOPES)) return { outcome: 'SCOPES_PENDING' };

  // Explain stores the pages and tickets it finds; until someone has run it, run it here first.
  if (f.confluencePageIds.length === 0 && f.jiraIssueKeys.length === 0) {
    const explained = await runExplain({ findingId }, deps);
    if (explained.outcome === 'READY') f = (await readFinding(deps, findingId)) ?? f;
  }
  const pageIds = f.confluencePageIds.slice(0, MAX_START_PAGES);
  const followUps = (await followUpKeys(deps, findingId)).slice(0, MAX_START_FOLLOW_UPS);
  const keys = [...new Set([...f.jiraIssueKeys.slice(0, MAX_START_TICKETS), ...followUps])];
  if (pageIds.length === 0 && keys.length === 0) return { outcome: 'NOTHING_TO_START' };

  if (!isCloudId(deps.cloudId)) {
    deps.log(`Finding ${findingId}: no cloud id in the context`);
    return { outcome: 'UNAVAILABLE' };
  }
  let issues: IssueId[] = [];
  try {
    issues = await issuesByKey(deps.atl, keys);
  } catch (error) {
    rethrowAuth(error);
    // The pages can still be asked about; the issues are left out.
    deps.log(`Finding ${findingId}: could not read the issues' ids: ${String(error)}`);
  }
  if (pageIds.length === 0 && issues.length === 0) return { outcome: 'NOTHING_TO_START' };

  let parsed: ParsedRelated;
  try {
    const { query, variables } = relatedWorkQuery(deps.cloudId, pageIds, issues);
    parsed = parseRelated(await deps.graph(query, variables), pageIds, issues);
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Finding ${findingId}: Teamwork Graph failed: ${error instanceof Error ? error.message : String(error)}`);
    return { outcome: 'UNAVAILABLE' };
  }
  const errors = parsed.errorTypes.length > 0 ? `, errors ${[...new Set(parsed.errorTypes)].join(', ')} (${parsed.errorNotes.join('; ')})` : '';
  const timing = `in ${Math.round(deps.now() - started)} ms`;
  if (parsed.failed === parsed.asked) {
    deps.log(`Finding ${findingId}: Teamwork Graph answered none of ${parsed.asked} queries${errors}, ${timing}`);
    return { outcome: 'UNAVAILABLE' };
  }
  const lists = relatedLists(parsed, pageIds, issues);
  deps.log(
    `Finding ${findingId}: from ${pageIds.length} pages and ${issues.length} of ${keys.length} issues, ${lists.pages.length} pages, ${lists.issues.length} issues and ${lists.people.length} people; ${parsed.failed} of ${parsed.asked} queries unanswered${errors}, ${timing}`,
  );
  return { outcome: 'READY', ...lists, partial: parsed.failed > 0 };
}

/** What the resolver calls, as the viewer, with the site's cloud id from the resolver's context. */
export async function getRelatedWork(payload: unknown, cloudId: unknown): Promise<RelatedWorkView> {
  if (!(await isSetupReady())) return { outcome: 'NO_SETUP' };
  return runRelated(payload, {
    runner: forgeSql,
    atl: asUserClient(),
    graph: asUserGraph,
    cloudId,
    confluenceInstalled,
    hasScopes,
    log: (line) => console.log(`[credenza-related] ${line}`),
    now: () => performance.now(),
  });
}
