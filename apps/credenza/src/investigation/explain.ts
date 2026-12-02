// Explain a finding (Phase 3, task 5; docs/architecture.md, "Explain"). Four parts, each on its own:
// the policy versions the segment's loans were booked under and how many carry an exception (SQL, every
// figure from the book); the Confluence pages for those versions and the past decisions about them (Phase 5, task 4:
// decision records, told from the policy pages by their titles); and the Jira tickets labelled with the
// segment's exception numbers. The searches run as the viewer, so each person sees only what Jira and
// Confluence let them see. A part that can't run says why in one line, and the rest still shows.
//
// What the searches return is the site's own text: titles, summaries and statuses are shown as text and
// never reach SQL, the engine or a figure (REVIEW.md rule 8). Only the ids and keys found are stored on the
// finding, added to what it holds, so Phase 4's agent and Teamwork Graph can read them.

import {
  exceptionRefsQuery,
  decisionPageTitle,
  findingQuery,
  isDecisionTitle,
  isFindingId,
  mergedLinks,
  parseExceptionRefs,
  parseFinding,
  parsePolicyMix,
  policyMixQuery,
  policyPageTitle,
  readLatestSeedRun,
  updateFindingLinksStatement,
  type Finding,
  type FindingRow,
  type PolicyMixRow,
  type SqlRunner,
} from '@credenza/core';
import { asUserClient, confluenceInstalled, failureText, hasScopes, rethrowAuth, type Atlassian } from '../atlassian/client';
import { pagesForVersion, POLICY_VERSION } from '../atlassian/confluence';
import { ticketsLabelled } from '../atlassian/jira';
import { forgeSql } from '../db/forge-sql';
import { isSetupReady } from '../setup/service';
import type { ExplainView, PolicyLoans, PolicyPagesPart, TicketsPart } from '../shared/investigation';
import { groupName } from './findings';

/** The scopes each search needs; until an upgrade grants them, the part says so instead of failing. */
export const EXPLAIN_CONFLUENCE_SCOPES = ['search:confluence'] as const;
export const EXPLAIN_JIRA_SCOPES = ['read:jira-work'] as const;

/** The most policy versions searched for in Confluence, one search each. */
export const MAX_VERSIONS_SEARCHED = 5;

export const pageHref = (id: string) => `/wiki/pages/viewpage.action?pageId=${encodeURIComponent(id)}`;
export const issueHref = (key: string) => `/browse/${encodeURIComponent(key)}`;

export interface ExplainDeps {
  runner: SqlRunner;
  atl: Atlassian;
  confluenceInstalled: () => boolean;
  hasScopes: (scopes: readonly string[]) => boolean;
  log: (line: string) => void;
  /** Milliseconds, for the log line. */
  now: () => number;
}

/** What the page shows as searched for, so "nothing found" says what was looked for. */
export const searchedFor = (version: string) => `Pages titled "${policyPageTitle(version)}", or with "${version}" in the title`;

async function policyLoans(runner: SqlRunner, cohorts: string[], f: Finding, monthsOnBook: number): Promise<PolicyLoans[]> {
  const mix = parsePolicyMix(await runner.read<PolicyMixRow>(policyMixQuery(cohorts, f.segment, monthsOnBook)));
  return mix.map((p) => ({ policyVersion: p.policyVersion, loans: p.loans, exceptions: p.exceptions }));
}

/** What the Past decisions section shows as searched for. */
export const searchedForDecisions = (version: string) => `Pages titled "${decisionPageTitle(version)}", or with "${version}" and "decision" in the title`;

/**
 * The policy pages and the decision records, two searches per version run together: the same reason stops
 * both, so a blocked or failed search is given to both parts.
 */
async function pagesParts(deps: ExplainDeps, versions: string[]): Promise<{ pages: PolicyPagesPart; decisions: PolicyPagesPart }> {
  const both = (part: PolicyPagesPart) => ({ pages: part, decisions: part });
  if (!deps.confluenceInstalled()) return both({ state: 'NOT_CONNECTED' });
  if (!deps.hasScopes(EXPLAIN_CONFLUENCE_SCOPES)) return both({ state: 'SCOPES_PENDING' });
  try {
    type Versions = Extract<PolicyPagesPart, { state: 'READY' }>['versions'];
    const pages: Versions = [];
    const decisions: Versions = [];
    const linked = (found: Array<{ id: string; title: string; space: string | null }>) => found.map((p) => ({ ...p, href: pageHref(p.id) }));
    for (const version of versions) {
      const found = await pagesForVersion(deps.atl, version, { policy: policyPageTitle(version), decision: decisionPageTitle(version) }, isDecisionTitle);
      pages.push({ policyVersion: version, searchedFor: searchedFor(version), pages: linked(found.policies) });
      decisions.push({ policyVersion: version, searchedFor: searchedForDecisions(version), pages: linked(found.decisions) });
    }
    return { pages: { state: 'READY', versions: pages }, decisions: { state: 'READY', versions: decisions } };
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Could not search Confluence: ${String(error)}`);
    return both({ state: 'FAILED', message: failureText('search Confluence for the policy pages and past decisions', error) });
  }
}

async function ticketsPart(deps: ExplainDeps, f: Finding, monthsOnBook: number): Promise<TicketsPart> {
  if (!deps.hasScopes(EXPLAIN_JIRA_SCOPES)) return { state: 'SCOPES_PENDING' };
  const { refs, more, old } = parseExceptionRefs(await deps.runner.read<{ exception_ref: string | null }>(exceptionRefsQuery(f.targetCohorts, f.segment, monthsOnBook)));
  try {
    const tickets = await ticketsLabelled(deps.atl, refs);
    return { state: 'READY', refs, more, old, tickets: tickets.map((t) => ({ ...t, href: issueHref(t.key) })) };
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Could not search Jira: ${String(error)}`);
    return { state: 'FAILED', message: failureText('search Jira for the exception tickets', error) };
  }
}

/** Adds the ids and keys this viewer found to the finding's links, with one UPDATE, only when they change. */
async function storeLinks(deps: ExplainDeps, f: Finding, pages: PolicyPagesPart, decisions: PolicyPagesPart, tickets: TicketsPart): Promise<void> {
  const found = {
    confluencePageIds: [pages, decisions].flatMap((part) => (part.state === 'READY' ? part.versions.flatMap((v) => v.pages.map((p) => p.id)) : [])),
    jiraIssueKeys: tickets.state === 'READY' ? tickets.tickets.map((t) => t.key) : [],
  };
  const next = mergedLinks({ confluencePageIds: f.confluencePageIds, jiraIssueKeys: f.jiraIssueKeys }, found);
  if (!next) return;
  try {
    await deps.runner.write(updateFindingLinksStatement(f.findingId, next));
  } catch (error) {
    // The page still shows what was found; the links are written again on the next look.
    deps.log(`Could not store the links of finding ${f.findingId}: ${String(error)}`);
  }
}

export async function runExplain(payload: unknown, deps: ExplainDeps): Promise<ExplainView> {
  const started = deps.now();
  const findingId = payload && typeof payload === 'object' ? (payload as Record<string, unknown>).findingId : undefined;
  if (!isFindingId(findingId)) return { outcome: 'NOT_FOUND' };
  const [row] = await deps.runner.read<FindingRow>(findingQuery(findingId));
  if (!row) return { outcome: 'NOT_FOUND' };
  const f = parseFinding(row);
  const run = await readLatestSeedRun(deps.runner);
  if (!run || run.status !== 'DONE') return { outcome: 'NO_BOOK' };
  if (f.monthsOnBook === null) return { outcome: 'NOT_EXPLAINED' };
  const mob = f.monthsOnBook;

  const policies = [
    { group: groupName(f.targetCohorts), versions: await policyLoans(deps.runner, f.targetCohorts, f, mob) },
    { group: groupName(f.baselineCohorts), versions: await policyLoans(deps.runner, f.baselineCohorts, f, mob) },
  ];
  // Every version either group was booked under, in order, read from the book: none is written into the code.
  const versions = [...new Set(policies.flatMap((p) => p.versions.map((v) => v.policyVersion)))]
    .filter((v) => POLICY_VERSION.test(v))
    .sort()
    .slice(0, MAX_VERSIONS_SEARCHED);
  const { pages, decisions } = await pagesParts(deps, versions);
  const tickets = await ticketsPart(deps, f, mob);
  await storeLinks(deps, f, pages, decisions, tickets);

  const pageCount = pages.state === 'READY' ? pages.versions.reduce((n, v) => n + v.pages.length, 0) : pages.state;
  const decisionCount = decisions.state === 'READY' ? decisions.versions.reduce((n, v) => n + v.pages.length, 0) : decisions.state;
  const ticketCount = tickets.state === 'READY' ? `${tickets.tickets.length} of ${tickets.refs.length}` : tickets.state;
  deps.log(`Finding ${f.findingId}: versions ${versions.join(', ') || 'none'}, pages ${pageCount}, past decisions ${decisionCount}, tickets ${ticketCount}, in ${Math.round(deps.now() - started)} ms`);
  return { outcome: 'READY', policies, pages, decisions, tickets };
}

/** What the resolver calls, as the viewer. Before setup is complete there is no finding to read. */
export async function explainFinding(payload: unknown): Promise<ExplainView> {
  if (!(await isSetupReady())) return { outcome: 'NO_SETUP' };
  return runExplain(payload, {
    runner: forgeSql,
    atl: asUserClient(),
    confluenceInstalled,
    hasScopes,
    log: (line) => console.log(`[credenza-explain] ${line}`),
    now: () => performance.now(),
  });
}
