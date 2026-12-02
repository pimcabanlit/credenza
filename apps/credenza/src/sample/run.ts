// The sample content's step (docs/build-plan.md, D2): the policy pages and the credit committee decision
// pages (Phase 5, task 4) in a Confluence space and one
// ticket per exception booked under the newest policy in a Jira project, made as the Jira admin who
// confirmed. The admin page calls `addSampleStep` again until it says done; each call makes the
// pages, or one batch of up to 25 tickets (`TICKETS_PER_STEP`), so no call comes near the resolver's
// time limit, and a stopped run picks up where it was. Nothing is made twice: a page is looked up by its title, and a
// ticket by its exception number, which is one of its labels.

import {
  exceptionLoansQuery,
  exceptionTicket,
  newestPolicy,
  OldExceptionRefError,
  parseExceptionLoans,
  samplePages,
  SAMPLE_LABEL,
  type ExceptionLoan,
  type ExceptionLoanRow,
  type SqlRunner,
} from '@credenza/core';
import { CONFLUENCE_SCOPES, failureText, JIRA_WRITE_SCOPES, rethrowAuth, type Atlassian } from '../atlassian/client';
import { createPage, findPage, listSpaces, SPACE_KEY, spaceByKey } from '../atlassian/confluence';
import { createTickets, labelsWith, listProjects, PROJECT_KEY, projectByKey } from '../atlassian/jira';
import { readBook } from '../seed/progress';
import { TICKETS_PER_STEP, type AddSampleResult, type SampleRecord, type SampleView } from '../shared/sample';
import type { SampleStore } from './record';

export interface SampleDeps {
  atl: Atlassian;
  isAdmin: () => Promise<boolean>;
  setupReady: () => Promise<boolean>;
  runner: SqlRunner;
  store: SampleStore;
  confluenceInstalled: () => boolean;
  hasScopes: (scopes: readonly string[]) => boolean;
  now: () => Date;
  log: (line: string) => void;
}

const SCOPES_PENDING = (product: string) =>
  `Credenza's latest version needs new ${product} permissions on this site. A site admin allows them by upgrading the app (forge install --upgrade), then this works.`;

/** Why the book can't give the tickets yet, or null when it can. */
async function bookBlocker(deps: SampleDeps): Promise<string | null> {
  if (!(await deps.setupReady())) return 'Credenza is still setting up its tables. Add the sample content once setup is complete.';
  const book = await readBook(deps.runner);
  if (book.state === 'LOADING') return 'The book is loading. Add the sample content once it has finished.';
  if (book.state !== 'DONE') return 'Load the synthetic book first: the tickets are made from its exceptions.';
  return null;
}

/** Said when the book was loaded by a version from before exception numbers were made unique. */
export const OLD_BOOK = "The book loaded now has exception numbers from an earlier version of Credenza. Load the synthetic book again, then add the sample content.";

async function readExceptions(deps: SampleDeps, version: string): Promise<ExceptionLoan[]> {
  return parseExceptionLoans(await deps.runner.read<ExceptionLoanRow>(exceptionLoansQuery(version)));
}

/** The exceptions, or OLD_BOOK for a book with the old numbers; any other error is thrown. */
async function exceptionsOrOldBook(deps: SampleDeps, version: string): Promise<ExceptionLoan[] | typeof OLD_BOOK> {
  try {
    return await readExceptions(deps, version);
  } catch (error) {
    if (!(error instanceof OldExceptionRefError)) throw error;
    deps.log(`The book has old exception numbers: ${error.message}`);
    return OLD_BOOK;
  }
}

/** What the admin page shows: what a run makes, where it can go, and what was added before. */
export async function sampleView(deps: SampleDeps): Promise<SampleView> {
  const record = await deps.store.read();
  const blocked = await bookBlocker(deps);
  const empty = { message: null, truncated: false };
  if (blocked) {
    return {
      blocked,
      confluence: { state: 'NOT_CONNECTED', ...empty, spaces: [] },
      jira: { state: 'READY', ...empty, projects: [] },
      plan: null,
      record,
    };
  }
  const policy = newestPolicy();
  const exceptions = await exceptionsOrOldBook(deps, policy.version);
  if (exceptions === OLD_BOOK) {
    return { blocked: OLD_BOOK, confluence: { state: 'NOT_CONNECTED', ...empty, spaces: [] }, jira: { state: 'READY', ...empty, projects: [] }, plan: null, record };
  }
  const plan = {
    policyVersion: policy.version,
    pageTitles: samplePages().map((p) => p.title),
    tickets: exceptions.length,
    label: SAMPLE_LABEL,
  };

  let jira: SampleView['jira'] = { state: 'SCOPES_PENDING', message: SCOPES_PENDING('Jira'), projects: [], truncated: false };
  if (deps.hasScopes(JIRA_WRITE_SCOPES)) {
    try {
      const { projects, truncated } = await listProjects(deps.atl);
      jira = { state: 'READY', message: null, projects: projects.filter((p) => p.issueTypeId).map((p) => ({ key: p.key, name: p.name })), truncated };
    } catch (error) {
      rethrowAuth(error);
      deps.log(`Could not list the projects: ${String(error)}`);
      jira = { state: 'FAILED', message: failureText('list the projects', error), projects: [], truncated: false };
    }
  }

  let confluence: SampleView['confluence'] = {
    state: 'NOT_CONNECTED',
    message: "Confluence isn't connected to Credenza on this site, so only the tickets can be added.",
    spaces: [],
    truncated: false,
  };
  if (deps.confluenceInstalled()) {
    if (!deps.hasScopes(CONFLUENCE_SCOPES)) confluence = { state: 'SCOPES_PENDING', message: SCOPES_PENDING('Confluence'), spaces: [], truncated: false };
    else {
      try {
        const { spaces, truncated } = await listSpaces(deps.atl);
        confluence = { state: 'READY', message: null, spaces: spaces.map((s) => ({ key: s.key, name: s.name })), truncated };
      } catch (error) {
        rethrowAuth(error);
        deps.log(`Could not list the spaces: ${String(error)}`);
        confluence = { state: 'FAILED', message: failureText('list the spaces', error), spaces: [], truncated: false };
      }
    }
  }
  return { blocked: null, confluence, jira, plan, record };
}

const refused = (message: string, record: SampleRecord | null = null): AddSampleResult => ({ ok: false, done: false, message, record });

/** Checks the request as sent by the page: nothing in it is trusted. */
function checkRequest(input: unknown): { spaceKey: string | null; projectKey: string } | string {
  if (typeof input !== 'object' || input === null) return 'Choose a Jira project.';
  const { spaceKey, projectKey, confirmed } = input as { spaceKey?: unknown; projectKey?: unknown; confirmed?: unknown };
  if (confirmed !== true) return 'Nothing was added: confirm first.';
  if (typeof projectKey !== 'string' || !PROJECT_KEY.test(projectKey)) return 'Choose a Jira project.';
  if (spaceKey !== null && (typeof spaceKey !== 'string' || !SPACE_KEY.test(spaceKey))) return 'Choose a Confluence space, or leave the pages out.';
  return { spaceKey, projectKey };
}

/** One step: the pages if they are not all there yet, otherwise the next batch of tickets. */
export async function addSampleStep(deps: SampleDeps, input: unknown, accountId: string | null): Promise<AddSampleResult> {
  const started = deps.now().getTime();
  const took = () => `${deps.now().getTime() - started} ms`;
  if (!(await deps.isAdmin())) return refused('Only a Jira admin can add the sample content.');
  const request = checkRequest(input);
  if (typeof request === 'string') return refused(request);
  if (!accountId) return refused('Credenza could not tell who you are. Reload the page and try again.');
  const blocked = await bookBlocker(deps);
  if (blocked) return refused(blocked);
  if (!deps.hasScopes(JIRA_WRITE_SCOPES)) return refused(SCOPES_PENDING('Jira'));
  if (request.spaceKey !== null && !(deps.confluenceInstalled() && deps.hasScopes(CONFLUENCE_SCOPES))) return refused(SCOPES_PENDING('Confluence'));

  const policy = newestPolicy();
  const exceptions = await exceptionsOrOldBook(deps, policy.version);
  if (exceptions === OLD_BOOK) return refused(OLD_BOOK);
  const now = () => deps.now().toISOString();
  let record: SampleRecord;
  let projectId: string;
  let issueTypeId: string;
  let spaceId: string | null;
  try {
    const project = await projectByKey(deps.atl, request.projectKey);
    if (!project) return refused(`Jira could not find the project ${request.projectKey}, or you can't see it.`);
    if (!project.issueTypeId) return refused(`${project.name} has no issue type Credenza can make tickets as.`);
    projectId = project.id;
    issueTypeId = project.issueTypeId;
    const space = request.spaceKey === null ? null : await spaceByKey(deps.atl, request.spaceKey);
    if (request.spaceKey !== null && !space) return refused(`Confluence could not find the space ${request.spaceKey}, or you can't see it.`);
    spaceId = space?.id ?? null;

    const before = await deps.store.read();
    const sameProject = before?.projectKey === project.key && before.policyVersion === policy.version;
    const sameSpace = sameProject && before.spaceKey === (space?.key ?? null);
    record = {
      spaceKey: space?.key ?? null,
      spaceName: space?.name ?? null,
      projectKey: project.key,
      projectName: project.name,
      policyVersion: policy.version,
      startedBy: sameProject ? before.startedBy : accountId,
      startedAt: sameProject ? before.startedAt : now(),
      updatedAt: now(),
      finishedAt: null,
      pages: sameSpace ? before.pages : [],
      ticketRefs: sameProject ? before.ticketRefs : [],
      ticketsTotal: sameProject ? before.ticketsTotal : 0,
      ticketsAlready: sameProject ? before.ticketsAlready : 0,
    };
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Could not read the project or space: ${String(error)}`);
    return refused(failureText('read the project or space you chose', error));
  }

  // The pages first: two calls or so, then the tickets on the next steps.
  const pages = spaceId === null ? [] : samplePages();
  const missing = pages.filter((p) => !record.pages.some((done) => done.title === p.title));
  if (spaceId !== null && record.spaceKey !== null && missing.length > 0) {
    try {
      for (const page of missing) {
        const found = await findPage(deps.atl, record.spaceKey, page.title);
        const outcome = found ? ({ state: 'EXISTED' } as const) : await createPage(deps.atl, spaceId, page.title, page.body);
        record.pages = [...record.pages, { title: page.title, state: outcome.state }];
        deps.log(`Page "${page.title}" in ${record.spaceKey}: ${outcome.state} (${took()})`);
      }
    } catch (error) {
      rethrowAuth(error);
      deps.log(`Could not add the policy pages: ${String(error)}`);
      await deps.store.save(record);
      return refused(failureText('create the policy pages', error), record);
    }
    await deps.store.save(record);
    return { ok: true, done: false, message: null, record };
  }

  try {
    const tickets = exceptions.map((loan) => exceptionTicket(loan));
    const already = await labelsWith(deps.atl, record.projectKey, SAMPLE_LABEL);
    const made = new Set(record.ticketRefs);
    const pending = tickets.filter((t) => !already.has(t.exceptionRef) && !made.has(t.exceptionRef));
    record.ticketsTotal = tickets.length;
    record.ticketsAlready = tickets.filter((t) => already.has(t.exceptionRef) && !made.has(t.exceptionRef)).length;

    const batch = pending.slice(0, TICKETS_PER_STEP);
    const result = await createTickets(deps.atl, projectId, issueTypeId, batch);
    const createdRefs = result.created.map((c) => batch[c.index]?.exceptionRef).filter((r): r is string => typeof r === 'string');
    record.ticketRefs = [...record.ticketRefs, ...createdRefs];
    record.updatedAt = now();
    const done = pending.length === createdRefs.length;
    if (done) record.finishedAt = now();
    await deps.store.save(record);
    deps.log(`Tickets in ${record.projectKey}: ${createdRefs.length} made, ${pending.length - createdRefs.length} to go, ${record.ticketsAlready} there before, in ${took()}`);
    if (result.failure) {
      deps.log(`Jira refused ${batch.length - createdRefs.length} of ${batch.length} tickets: ${result.failure}`);
      return refused(`Jira refused ${batch.length - createdRefs.length} of the tickets: ${result.failure}`, record);
    }
    return { ok: true, done, message: null, record };
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Could not add the tickets: ${String(error)}`);
    await deps.store.save(record);
    return refused(failureText('create the exception tickets', error), record);
  }
}
