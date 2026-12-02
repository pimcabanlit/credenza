// The Credenza agent's read actions (docs/build-plan.md, Phase 4 task 1; docs/architecture.md, "The
// agent"). Each one calls the function the global page calls, so the page and the agent cannot
// disagree: the curves (readCurves), the drill-down and saving its finding (saveFindingFrom), and the
// policies and exception tickets behind a finding (runExplain, searching as the person asking). Every
// figure in an answer is the engine's or a query's, written as the page writes it; the agent writes the
// explanation around them and quotes nothing else (REVIEW.md rule 2).
//
// Inputs come from the model, so each is checked here before it reaches SQL or the engine (src/rovo/
// inputs.ts, REVIEW.md rule 8); the existing functions check them again. Jira and Confluence text comes
// back only as quoted text. No action here writes to Jira or Confluence: explain-cdr-change saves the
// finding to Credenza's own table, once, as "Start investigation" does, and find-policy-context adds the
// page ids and issue keys found to the finding, as the page's Explain does.

import { HEADLINE_MOB, readLatestSeedRun, settle, type SqlRunner } from '@credenza/core';
import type { Atlassian } from '../atlassian/client';
import type { GraphRequest } from '../atlassian/graph';
import { comparisonWords, segmentWords } from '../frontend/findings-text';
import { standingItem, standingWords } from './standing';
import { drillAnswer, percent, points, segmentText, share } from '../frontend/investigation-text';
import { readCurves } from '../investigation/curves';
import { issueHref, pageHref, runExplain } from '../investigation/explain';
import { findingView, saveFindingFrom, uuidFor } from '../investigation/findings';
import type { Access } from '../shared/access';
import type { FollowUpProject } from '../shared/follow-ups';
import type { CurvesView, DrillDownView, ExplainView, FindingView } from '../shared/investigation';
import { cohortList, cohortOf, findingIdOf, monthsOnBookOf, yearBefore, type Inputs } from './inputs';
import { findingUrl, FINDINGS_WHERE, siteLink, type LinkBase } from './links';
import { count, figure, plain, quote, type ActionLink, type Figure, type Outcome, type Quoted } from './respond';

export interface AgentDeps {
  runner: SqlRunner;
  /** Jira and Confluence as the person asking. */
  atl: Atlassian;
  confluenceInstalled: () => boolean;
  hasScopes: (scopes: readonly string[]) => boolean;
  /** Teamwork Graph as the person asking, and the site's cloud id from the function's context (find-related-work). */
  graph: GraphRequest;
  cloudId: string | null;
  /** The site's address and the global page's path, for links; read once per call, when a link is needed. */
  linkBase: () => Promise<LinkBase>;
  /** The follow-up project a Jira admin saved, and whether the person asking is a Jira admin (src/rovo/follow-ups.ts). */
  followUpProject: () => Promise<FollowUpProject | null>;
  isAdmin: () => Promise<boolean>;
  /** Whether the person asking may use Credenza at all (D4, src/access/access.ts), checked before every action. */
  access: () => Promise<Access>;
  /** The current time, for a finding's created_at, a follow-up's proposed_at and a step's created_at. */
  clock: () => Date;
  /** A new random id, for a step (`agent_step.step_id`). */
  newId: () => string;
  /** Milliseconds, for log lines' timings. */
  now: () => number;
  log: (line: string) => void;
}

export const NO_BOOK =
  'No synthetic book is loaded on this site yet, so Credenza has no figures to give. A Jira admin loads it in Jira settings > Apps > Credenza admin.';

/** The years and quarters a refusal lists, so the agent can ask again with one that exists. */
function cohortsText(view: Extract<CurvesView, { state: 'READY' }>): string {
  const quarters = view.quarters.length > 0 ? `, and quarters from ${view.quarters[0]} to ${view.quarters.at(-1)}` : '';
  return `The book has the years ${view.years.join(', ')}${quarters}.`;
}

/** "3, 6 and 9". */
const listWords = (parts: readonly string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

export const refusal = (summary: string): Outcome => ({ outcome: 'REFUSED', response: plain(summary) });

// get-cohort-curves

/** Each cohort's CDR at each month on book it has reached (or one month), with the loans observed. */
export async function getCohortCurves(deps: AgentDeps, inputs: Inputs): Promise<Outcome> {
  const view = await readCurves(deps.runner);
  if (view.state !== 'READY') return { outcome: 'NO_BOOK', response: plain(NO_BOOK) };
  const picked = cohortList(inputs.cohorts);
  if (picked && !Array.isArray(picked)) return refusal(picked.reason);
  const month = monthsOnBookOf(inputs.monthsOnBook);
  if (month !== null && typeof month !== 'number') return refusal(month.reason);

  const cohorts = picked ?? (view.defaults ? [view.defaults.baseline, view.defaults.target] : view.years.slice(-2));
  const missing = cohorts.filter((c) => !view.curves.some((curve) => curve.group === c));
  if (missing.length > 0) return refusal(`The book has no ${missing.join(' or ')} cohort. ${cohortsText(view)}`);

  const figures: Figure[] = [];
  const items = cohorts.map((group) => {
    const curve = view.curves.find((c) => c.group === group)!;
    const pts = curve.points.filter((p) => month === null || p.monthsOnBook === month);
    for (const p of pts) {
      figures.push(figure(`CDR at ${p.monthsOnBook} months`, percent(p.cdr), group, 'cohort_default_agg'));
      figures.push(figure(`Loans observed for ${p.monthsOnBook} months`, count(p.loans), group, 'cohort_default_agg'));
    }
    return { cohort: group, points: pts.map((p) => ({ monthsOnBook: p.monthsOnBook, cdr: percent(p.cdr), loansObserved: count(p.loans) })) };
  });

  const at = month ?? view.headlineMonthsOnBook;
  // A cohort short of the month asked says which months it has reached, so an offer of one comes from here.
  const reached = cohorts.map((group) => {
    const points = view.curves.find((c) => c.group === group)!.points;
    const p = points.find((x) => x.monthsOnBook === at);
    if (p) return `${group} ${percent(p.cdr)}`;
    const months = points.map((x) => x.monthsOnBook);
    return months.length > 0 ? `${group} not yet observed (it has reached ${listWords(months.map(String))} months on book)` : `${group} not yet observed`;
  });
  if (month === null) for (const group of cohorts) if (!items.find((i) => i.cohort === group)!.points.length) reached.push(`${group} has no month observed yet`);
  const summary =
    `CDR at ${at} months on book: ${reached.join(', ')} (cohort_default_agg, data to ${view.asOfPeriod}).` +
    (picked ? '' : ` These are the cohorts the page opens on: the latest observed for ${view.headlineMonthsOnBook} months and the one before it.`);
  const next = ['explain-cdr-change with a target and a baseline cohort, for the segment driving a rise'];
  return { outcome: 'READY', response: { summary, figures, items, links: [], quoted: [], next } };
}

// explain-cdr-change

/** The drill-down's headline and steps as figures, each as the page shows it. */
function drillFigures(view: Extract<DrillDownView, { headline: unknown }>): Figure[] {
  const h = view.headline;
  const out = [
    figure(`CDR at ${h.monthsOnBook} months`, percent(h.baselineCdr), h.baseline, 'cohort_default_agg'),
    figure(`CDR at ${h.monthsOnBook} months`, percent(h.targetCdr), h.target, 'cohort_default_agg'),
    figure('Change in CDR', `${points(h.targetCdr - h.baselineCdr)} points`, `${h.target} against ${h.baseline}`, 'cohort_default_agg'),
  ];
  if (view.outcome !== 'FOUND') return out;
  view.steps.forEach((s, i) => {
    const about = `Step ${i + 1}, ${segmentText(s.dimension, s.segment)}`;
    const src = `drill-down step ${i + 1}`;
    out.push(
      figure(`CDR at ${h.monthsOnBook} months`, percent(s.baselineCdr), `${about}, ${h.baseline}`, src),
      figure(`CDR at ${h.monthsOnBook} months`, percent(s.targetCdr), `${about}, ${h.target}`, src),
      figure('Share of the book', share(s.baselineWeight), `${about}, ${h.baseline}`, src),
      figure('Share of the book', share(s.targetWeight), `${about}, ${h.target}`, src),
      figure(i === 0 ? 'Share of the rise explained' : `Share of the rise left after step ${i} explained`, share(s.shareOfChange), about, src),
      figure('Rate effect (loans defaulting faster)', `${points(s.rateEffect)} points`, about, src),
      figure('Mix effect (more of the book in the segment)', `${points(s.mixEffect)} points`, about, src),
      figure('Lift', s.lift.toFixed(2), about, src),
      figure('z-score', s.zScore.toFixed(1), about, src),
    );
  });
  return out;
}

/**
 * Saves nothing when the drill-down has no segment to save; says why in the page's words. With no rise or
 * no segment, it also says which other months on book both cohorts have reached, so an offer of one comes from here.
 */
async function noFinding(deps: AgentDeps, view: DrillDownView, pair: { target: string; baseline: string }, monthsOnBook: number): Promise<Outcome> {
  const text = drillAnswer(view) ?? 'Nothing to explain.';
  if (view.outcome === 'NO_RISE' || view.outcome === 'SPREAD') {
    const curves = await readCurves(deps.runner);
    const reached = (group: string) =>
      curves.state === 'READY' ? (curves.curves.find((c) => c.group === group)?.points ?? []).map((p) => p.monthsOnBook) : [];
    const baselineMonths = reached(pair.baseline);
    const others = reached(pair.target).filter((m) => m !== monthsOnBook && baselineMonths.includes(m));
    const months = others.length > 0 ? ` Other months on book both cohorts have reached: ${listWords(others.map(String))}.` : '';
    return { outcome: view.outcome, response: { summary: `${text} No finding was saved.${months}`, figures: drillFigures(view), items: [], links: [], quoted: [], next: [] } };
  }
  return { outcome: view.outcome, response: plain(`${text} No finding was saved.`) };
}

/**
 * The drill-down for two cohorts at one month on book. When it ends on a segment, the finding is saved
 * (once: asked again, the first is kept) and its id and link come back with the figures.
 */
export async function explainCdrChange(deps: AgentDeps, inputs: Inputs, accountId: string | null = null): Promise<Outcome> {
  const run = await readLatestSeedRun(deps.runner);
  if (!run || run.status !== 'DONE') return { outcome: 'NO_BOOK', response: plain(NO_BOOK) };
  const target = cohortOf(inputs.target);
  const baseline = cohortOf(inputs.baseline);
  for (const c of [target, baseline]) if (c !== null && typeof c !== 'string') return refusal(c.reason);
  const month = monthsOnBookOf(inputs.monthsOnBook);
  if (month !== null && typeof month !== 'number') return refusal(month.reason);

  let pair: { target: string; baseline: string };
  if (typeof target === 'string' && typeof baseline === 'string') pair = { target, baseline };
  else if (typeof target === 'string') pair = { target, baseline: yearBefore(target) };
  else if (target === null && baseline === null) {
    const curves = await readCurves(deps.runner);
    if (curves.state !== 'READY') return { outcome: 'NO_BOOK', response: plain(NO_BOOK) };
    if (!curves.defaults) return refusal(`The book has no two cohorts observed for ${curves.headlineMonthsOnBook} months yet. ${cohortsText(curves)}`);
    pair = { target: curves.defaults.target, baseline: curves.defaults.baseline };
  } else return refusal('Give the target cohort with the baseline, the target alone for the same period a year before, or neither for the latest cohort against the one before it.');

  const monthsOnBook = month ?? HEADLINE_MOB;
  const { result, view } = await saveFindingFrom({ ...pair, monthsOnBook }, deps, accountId);
  if (view.outcome === 'INVALID') {
    const curves = await readCurves(deps.runner);
    return refusal(curves.state === 'READY' ? `${view.reason} ${cohortsText(curves)}` : view.reason);
  }
  if (view.outcome !== 'FOUND' || result.outcome !== 'SAVED') return noFinding(deps, view, pair, monthsOnBook);

  // A finding saved before may have been confirmed or dismissed since; one saved now is open.
  const status = (result.alreadySaved ? (await readFindingView(deps.runner, result.findingId))?.status : undefined) ?? 'OPEN';
  const h = view.headline;
  const path = view.steps.map((s) => segmentText(s.dimension, s.segment)).join(' > ');
  const last = view.steps.at(-1)!;
  const url = findingUrl(await deps.linkBase(), result.findingId);
  const links: ActionLink[] = url ? [{ title: 'The finding in Credenza', url }] : [];
  const figures = drillFigures(view);
  figures.push(figure('Change in CDR', `${points(last.targetCdr - last.baselineCdr)} points`, `The segment, ${h.target} against ${h.baseline}`, `risk_finding ${result.findingId}`));
  const summary =
    `${h.target}'s CDR at ${h.monthsOnBook} months is ${percent(h.targetCdr)} against ${percent(h.baselineCdr)} for ${h.baseline} (${points(h.targetCdr - h.baselineCdr)} points). ` +
    `The drill-down narrows the rise in ${view.steps.length} ${view.steps.length === 1 ? 'step' : 'steps'} to ${path}, where the CDR is ${percent(last.targetCdr)} against ${percent(last.baselineCdr)}. ` +
    `${result.alreadySaved ? 'This finding was saved before' : 'Saved as a finding'} (${result.findingId})${url ? '' : `: find it in ${FINDINGS_WHERE}`}. ` +
    standingWords(status);
  const items = view.steps.map((s, i) => ({
    step: i + 1,
    segment: segmentText(s.dimension, s.segment),
    [`${h.baseline} CDR`]: percent(s.baselineCdr),
    [`${h.target} CDR`]: percent(s.targetCdr),
    explains: share(s.shareOfChange),
    lift: s.lift.toFixed(2),
    zScore: s.zScore.toFixed(1),
  }));
  return {
    outcome: result.alreadySaved ? 'FOUND_SAVED_BEFORE' : 'FOUND_SAVED',
    findingId: result.findingId,
    response: { summary, figures, items: [{ findingId: result.findingId, segment: path, ...standingItem(status) }, ...items], links, quoted: [], next: [`find-policy-context with findingId ${result.findingId}, for the policies and exception tickets behind it`] },
  };
}

// find-policy-context

/**
 * A finding as the page reads it: through core's `settle`, so a decision whose event was written but whose
 * row had not followed yet is finished first, and the agent is never told an investigation is open after a
 * person confirmed it.
 */
export async function readFindingView(runner: SqlRunner, findingId: string): Promise<FindingView | null> {
  const finding = await settle(runner, findingId, uuidFor);
  return finding ? findingView(finding) : null;
}

/** The most tickets an answer lists; the rest are counted. */
export const MAX_TICKETS_LISTED = 10;

/** A finding's policies and exception tickets: the loans by policy from SQL, then the searches as the person asking. */
export async function findPolicyContext(deps: AgentDeps, inputs: Inputs): Promise<Outcome> {
  const findingId = findingIdOf(inputs.findingId);
  if (typeof findingId !== 'string') return refusal(findingId.reason);
  const f = await readFindingView(deps.runner, findingId);
  if (!f) return refusal('There is no finding with that id on this site. explain-cdr-change saves one and returns its id.');
  const view: ExplainView = await runExplain({ findingId }, deps);
  switch (view.outcome) {
    case 'NO_SETUP':
    case 'NOT_FOUND':
      return refusal('There is no finding with that id on this site. explain-cdr-change saves one and returns its id.');
    case 'NO_BOOK':
      return { outcome: 'NO_BOOK', findingId, response: plain(`${NO_BOOK} The finding is saved, but its loans can't be read until the book is loaded.`) };
    case 'NOT_EXPLAINED':
      return { outcome: 'NOT_EXPLAINED', findingId, response: plain("This finding has no month on book, so its loans can't be told apart.") };
    case 'READY':
      break;
  }

  const base = await deps.linkBase();
  const segment = segmentWords(f.segment);
  const figures: Figure[] = [];
  const sentences: string[] = [];
  for (const group of view.policies) {
    const total = group.versions.reduce((n, v) => n + v.loans, 0);
    for (const v of group.versions) {
      figures.push(figure('Loans booked under the policy', count(v.loans), `${group.group}, ${v.policyVersion}, in the segment`, 'loan_origination'));
      figures.push(figure('Of them, booked with an exception', count(v.exceptions), `${group.group}, ${v.policyVersion}, in the segment`, 'loan_origination'));
    }
    figures.push(figure('Loans in the segment', count(total), group.group, 'loan_origination'));
    const parts = group.versions.map((v) => `${count(v.loans)} under ${v.policyVersion} (${count(v.exceptions)} with an exception)`);
    sentences.push(`${group.group}, ${count(total)} ${total === 1 ? 'loan' : 'loans'}: ${parts.length > 0 ? parts.join(', ') : 'none observed'}.`);
  }

  const links: ActionLink[] = [];
  const findingLink = findingUrl(base, f.findingId);
  if (findingLink) links.push({ title: 'The finding in Credenza', url: findingLink });
  const quoted: Quoted[] = [];
  const items: unknown[] = [{ findingId: f.findingId, segment, comparison: comparisonWords(f), ...standingItem(f.status), policies: view.policies }];

  const pages = view.pages;
  if (pages.state === 'READY') {
    const found = pages.versions.reduce((n, v) => n + v.pages.length, 0);
    figures.push(figure('Policy pages found', count(found), 'Confluence, searched as you', 'Confluence search'));
    sentences.push(
      `Confluence: ${pages.versions.map((v) => `${count(v.pages.length)} ${v.pages.length === 1 ? 'page' : 'pages'} for ${v.policyVersion}`).join(', ') || 'no policy version to search for'}.`,
    );
    for (const v of pages.versions) {
      for (const p of v.pages) {
        const url = siteLink(base, pageHref(p.id));
        if (url) links.push({ title: `Policy page for ${v.policyVersion}`, url });
        quoted.push(quote(`Title of a Confluence page found for ${v.policyVersion}`, p.title));
      }
    }
    items.push({ policyPages: pages.versions.map((v) => ({ policyVersion: v.policyVersion, searchedFor: v.searchedFor, pageIds: v.pages.map((p) => p.id) })) });
  } else {
    sentences.push(`Confluence: ${blockedWords(pages, 'the policy pages')}`);
  }

  // Past decisions (Phase 5, task 4): context, never a cause. Titles are the site's text, so quoted only.
  const decisions = view.decisions;
  if (decisions.state === 'READY') {
    const found = decisions.versions.reduce((n, v) => n + v.pages.length, 0);
    figures.push(figure('Past decisions found', count(found), 'Confluence, searched as you', 'Confluence search'));
    sentences.push(
      found > 0
        ? `Past decisions: ${decisions.versions.map((v) => `${count(v.pages.length)} for ${v.policyVersion}`).join(', ')}. A past decision is context: name its page by title and link it. You are not given its text, so never say what it decided or that it led to the rise.`
        : 'Past decisions: no decision page was found for these policy versions.',
    );
    for (const v of decisions.versions) {
      for (const p of v.pages) {
        const url = siteLink(base, pageHref(p.id));
        if (url) links.push({ title: `Past decision for ${v.policyVersion}`, url });
        quoted.push(quote(`Title of a decision page found for ${v.policyVersion}`, p.title));
      }
    }
    items.push({ pastDecisions: decisions.versions.map((v) => ({ policyVersion: v.policyVersion, searchedFor: v.searchedFor, pageIds: v.pages.map((p) => p.id) })) });
  }

  const tickets = view.tickets;
  if (tickets.state === 'READY') {
    figures.push(figure('Exception numbers on the loans', `${count(tickets.refs.length)}${tickets.more ? ' or more' : ''}`, `${f.target}, in the segment`, 'loan_origination'));
    figures.push(figure('Exception tickets found', count(tickets.tickets.length), 'Jira, searched as you', 'Jira search'));
    sentences.push(`Jira: ${count(tickets.tickets.length)} exception ${tickets.tickets.length === 1 ? 'ticket' : 'tickets'} found for the ${count(tickets.refs.length)}${tickets.more ? ' or more' : ''} exception numbers on ${f.target}'s loans in the segment.`);
    for (const t of tickets.tickets.slice(0, MAX_TICKETS_LISTED)) {
      const url = siteLink(base, issueHref(t.key));
      if (url) links.push({ title: `Exception ticket ${t.key}`, url });
      quoted.push(quote(`Summary of Jira issue ${t.key}${t.status ? ` (status: ${t.status.slice(0, 40)})` : ''}`, t.summary));
    }
    items.push({ exceptionTickets: tickets.tickets.map((t) => t.key), listed: Math.min(tickets.tickets.length, MAX_TICKETS_LISTED) });
  } else {
    sentences.push(`Jira: ${blockedWords(tickets, 'the exception tickets')}`);
  }

  const summary = `The finding: ${segment}, ${comparisonWords(f)}. Loans in the segment by policy version: ${sentences.join(' ')}${findingLink ? '' : ` Find the finding in ${FINDINGS_WHERE}.`} ${standingWords(f.status)}`;
  return { outcome: 'READY', findingId, response: { summary, figures, items, links, quoted, next: [] } };
}

/** Why a search shows nothing, in one sentence. */
function blockedWords(part: { state: 'NOT_CONNECTED' } | { state: 'SCOPES_PENDING' } | { state: 'FAILED'; message: string }, what: string): string {
  switch (part.state) {
    case 'NOT_CONNECTED':
      return `Credenza isn't installed in Confluence on this site, so it can't search for ${what}.`;
    case 'SCOPES_PENDING':
      return `Credenza's latest version needs permissions a site admin hasn't granted yet, so it can't search for ${what}.`;
    case 'FAILED':
      return part.message;
  }
}
