// The admin page's sample policy pages and tickets (docs/build-plan.md, D2) on the default book, against
// a fake Jira and Confluence: what a run makes, made once as the admin who confirmed, refused for anyone
// else, picked up where a stopped run left off, and the page's words.

import { describe, expect, it } from 'vitest';
import { CHANNEL_NAMES, CHANNELS, DEFAULT_CONFIG, generatePortfolio, INCOME_NAMES, INCOME_VERIFICATIONS, MAX_SAMPLE_EXCEPTIONS, SAMPLE_LABEL } from '@credenza/core';
import { addSampleStep, OLD_BOOK, sampleView, type SampleDeps } from '../src/sample/run';
import { segmentText } from '../src/frontend/investigation-text';
import { progressText, recordLines, sampleIntro, sampleSummary } from '../src/frontend/sample-text';
import { MAX_SAMPLE_STEPS, TICKETS_PER_STEP, type AddSampleResult, type SampleRecord } from '../src/shared/sample';
import { FakeAtlassian } from './support/fake-atlassian';
import { fakeBookDb } from './support/fake-book-db';

const config = DEFAULT_CONFIG;
const loans = [...generatePortfolio(config)].map((l) => l.summary);
/** The sample step only reads the book, so one fake database per load status serves every test. */
const dbs = new Map<string, ReturnType<typeof fakeBookDb>>();
const bookDb = (status: string) => dbs.get(status) ?? dbs.set(status, fakeBookDb(config, loans, status)).get(status)!;
const UL_V3_EXCEPTIONS = loans.filter((l) => l.origination.policyVersion === 'UL-v3' && l.origination.exceptionRef !== null);

function setup(options: { admin?: boolean; status?: string; confluence?: boolean; scopes?: boolean; setupReady?: boolean } = {}) {
  const atl = new FakeAtlassian();
  const db = bookDb(options.status ?? 'DONE');
  let stored: SampleRecord | null = null;
  const saves: SampleRecord[] = [];
  const lines: string[] = [];
  let at = Date.parse('2026-11-30T09:00:00Z');
  const deps: SampleDeps = {
    atl,
    isAdmin: async () => options.admin ?? true,
    setupReady: async () => options.setupReady ?? true,
    runner: db.runner,
    store: {
      read: async () => (stored ? structuredClone(stored) : null),
      save: async (r) => {
        stored = structuredClone(r);
        saves.push(stored);
      },
    },
    confluenceInstalled: () => options.confluence ?? true,
    hasScopes: () => options.scopes ?? true,
    now: () => new Date((at += 1000)),
    log: (l) => lines.push(l),
  };
  return { atl, db, deps, lines, saves, stored: () => stored, clear: () => (stored = null) };
}

const REQUEST = { spaceKey: 'POL', projectKey: 'RISK', confirmed: true };

/** Steps until done or refused, as the admin page does; every result in order. */
async function runAll(deps: SampleDeps, request: unknown = REQUEST, accountId = 'admin-1'): Promise<AddSampleResult[]> {
  const results: AddSampleResult[] = [];
  for (let i = 0; i < MAX_SAMPLE_STEPS; i += 1) {
    const r = await addSampleStep(deps, request, accountId);
    results.push(r);
    if (!r.ok || r.done) return results;
  }
  throw new Error(`Did not finish in ${MAX_SAMPLE_STEPS} steps`);
}

describe('what the admin page offers', () => {
  it('says what a run makes from the policies and the book, and where it can go', async () => {
    const { deps, atl } = setup();
    const view = await sampleView(deps);
    expect(view.blocked).toBeNull();
    expect(view.plan).toEqual({ policyVersion: 'UL-v3', pageTitles: ['Underwriting policy UL-v2', 'Underwriting policy UL-v3', 'Credit committee decision: UL-v2', 'Credit committee decision: UL-v3'], tickets: 339, label: SAMPLE_LABEL });
    expect(UL_V3_EXCEPTIONS).toHaveLength(339);
    expect(view.confluence).toEqual({ state: 'READY', message: null, spaces: [{ key: 'POL', name: 'Credit policy' }, { key: 'ENG', name: 'Engineering' }], truncated: false });
    expect(view.jira).toEqual({ state: 'READY', message: null, projects: [{ key: 'RISK', name: 'Credit risk' }, { key: 'OPS', name: 'Operations' }], truncated: false });
    expect(view.record).toBeNull();
    expect(atl.writes()).toEqual([]);
  });

  it("offers every kind of team space, as a new site has none of type global, and no personal space", async () => {
    const { deps, atl } = setup();
    atl.spaces = [
      { id: '1', key: 'SD', name: 'Software Development', type: 'onboarding' },
      { id: '2', key: 'KB', name: 'Knowledge', type: 'knowledge_base' },
      { id: '3', key: 'CP', name: 'Credit policy', type: 'collaboration' },
      { id: '4', key: '~1', name: 'Someone', type: 'personal' },
    ];
    expect((await sampleView(deps)).confluence).toEqual({
      state: 'READY',
      message: null,
      spaces: [{ key: 'CP', name: 'Credit policy' }, { key: 'KB', name: 'Knowledge' }, { key: 'SD', name: 'Software Development' }],
      truncated: false,
    });
  });

  it('says plainly why nothing can be added yet, and works without Confluence', async () => {
    expect((await sampleView(setup({ setupReady: false }).deps)).blocked).toBe('Credenza is still setting up its tables. Add the sample content once setup is complete.');
    expect((await sampleView(setup({ status: 'RUNNING' }).deps)).blocked).toBe('The book is loading. Add the sample content once it has finished.');

    const noConfluence = await sampleView(setup({ confluence: false }).deps);
    expect(noConfluence.blocked).toBeNull();
    expect(noConfluence.confluence).toMatchObject({ state: 'NOT_CONNECTED', message: "Confluence isn't connected to Credenza on this site, so only the tickets can be added." });
    expect(noConfluence.jira.state).toBe('READY');

    const pending = await sampleView(setup({ scopes: false }).deps);
    expect(pending.jira.state).toBe('SCOPES_PENDING');
    expect(pending.confluence.state).toBe('SCOPES_PENDING');
    expect(pending.jira.message).toContain('forge install --upgrade');
  });

  it('shows a failed listing in plain words, and logs it', async () => {
    const { deps, atl, lines } = setup();
    atl.failNext = { path: '/rest/api/3/project/search', status: 500 };
    const view = await sampleView(deps);
    expect(view.jira).toMatchObject({ state: 'FAILED', message: 'Jira refused to list the projects: Something went wrong' });
    expect(lines.join('\n')).toContain('Could not list the projects');
  });
});

describe('adding the sample content', () => {
  it('makes the two pages, then the 339 tickets 25 at a time, as Tasks labelled with their numbers', async () => {
    const { deps, atl, stored } = setup();
    const results = await runAll(deps);
    // One step for the pages, then 14 batches: 13 of 25 and one of 14.
    expect(results).toHaveLength(15);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(results.at(-1)?.done).toBe(true);

    expect(atl.pages.map((p) => p.title)).toEqual(['Underwriting policy UL-v2', 'Underwriting policy UL-v3', 'Credit committee decision: UL-v2', 'Credit committee decision: UL-v3']);
    expect(atl.pages[3]?.body).toContain('Decided by the credit committee in March 2024. In force from April 2024.');
    expect(atl.pages.every((p) => p.spaceId === '98305')).toBe(true);
    expect(atl.pages[1]?.body).toContain('Risk band C, Web: debt-to-income cap raised from 40% to 50%.');

    const bulk = atl.writes('jira').filter((c) => c.path === '/rest/api/3/issue/bulk');
    expect(bulk.map((c) => (c.body as { issueUpdates: unknown[] }).issueUpdates.length)).toEqual([...Array<number>(13).fill(25), 14]);
    expect(atl.issues).toHaveLength(339);
    const refs = atl.issues.map((i) => i.labels[0]);
    expect(new Set(refs).size).toBe(339);
    expect(refs.sort()).toEqual(UL_V3_EXCEPTIONS.map((l) => l.origination.exceptionRef).sort());
    expect(atl.issues.every((i) => i.labels[1] === SAMPLE_LABEL && i.issueTypeId === '10001' && i.projectId === '10000')).toBe(true);
    const first = atl.issues[0]!;
    expect(first.summary).toMatch(/^CRX-\d{2}Q[1-4]-\d{7}: debt-to-income exception for loan C\d{2}Q[1-4]\d{7}$/);

    expect(stored()).toMatchObject({
      spaceKey: 'POL',
      spaceName: 'Credit policy',
      projectKey: 'RISK',
      projectName: 'Credit risk',
      policyVersion: 'UL-v3',
      startedBy: 'admin-1',
      pages: [
        { title: 'Underwriting policy UL-v2', state: 'CREATED' },
        { title: 'Underwriting policy UL-v3', state: 'CREATED' },
        { title: 'Credit committee decision: UL-v2', state: 'CREATED' },
        { title: 'Credit committee decision: UL-v3', state: 'CREATED' },
      ],
      ticketsTotal: 339,
      ticketsAlready: 0,
    });
    expect(stored()?.ticketRefs).toHaveLength(339);
    expect(stored()?.finishedAt).not.toBeNull();
  });

  it('makes nothing twice: run again at once, while Jira and Confluence have not indexed the first run yet', async () => {
    const { deps, atl } = setup();
    atl.indexed = false;
    await runAll(deps);
    const writes = atl.writes().length;
    const again = await runAll(deps);
    expect(again.at(-1)).toMatchObject({ ok: true, done: true });
    // The pages are kept from the record; the tickets from the numbers Credenza made. Only an empty bulk call is skipped too.
    expect(atl.writes().length).toBe(writes);
    expect(atl.issues).toHaveLength(339);
    expect(atl.pages).toHaveLength(4);
  });

  it('finds what is already there without its record: pages by title, tickets by their labels', async () => {
    const { deps, atl, clear, stored } = setup();
    await runAll(deps);
    atl.catchUp();
    clear();
    const again = await runAll(deps, REQUEST, 'admin-2');
    expect(again.at(-1)).toMatchObject({ ok: true, done: true });
    expect(atl.issues).toHaveLength(339);
    expect(atl.pages).toHaveLength(4);
    expect(stored()).toMatchObject({
      startedBy: 'admin-2',
      ticketRefs: [],
      ticketsAlready: 339,
      pages: [
        { title: 'Underwriting policy UL-v2', state: 'EXISTED' },
        { title: 'Underwriting policy UL-v3', state: 'EXISTED' },
        { title: 'Credit committee decision: UL-v2', state: 'EXISTED' },
        { title: 'Credit committee decision: UL-v3', state: 'EXISTED' },
      ],
    });
  });

  it("adds only the decision pages to a site whose sample content was made before they existed, then nothing (Phase 5, task 4's done-when)", async () => {
    const { deps, atl, stored } = setup();
    await runAll(deps);
    atl.catchUp();
    // As an earlier version left the site: the two policy pages and every ticket, finished.
    atl.pages = atl.pages.filter((p) => p.title.startsWith('Underwriting policy'));
    const before = stored()!;
    await deps.store.save({ ...before, pages: before.pages.filter((p) => p.title.startsWith('Underwriting policy')) });
    const writes = atl.writes().length;

    const again = await runAll(deps);
    expect(again.at(-1)).toMatchObject({ ok: true, done: true });
    const made = atl.writes().slice(writes);
    expect(made.map((c) => [c.product, c.path, (c.body as { title?: string }).title])).toEqual([
      ['confluence', '/wiki/api/v2/pages', 'Credit committee decision: UL-v2'],
      ['confluence', '/wiki/api/v2/pages', 'Credit committee decision: UL-v3'],
    ]);
    expect(atl.issues).toHaveLength(339);
    expect(stored()?.pages.map((p) => p.state)).toEqual(['CREATED', 'CREATED', 'CREATED', 'CREATED']);

    // Running the sample step again creates nothing.
    atl.catchUp();
    const after = atl.writes().length;
    const third = await runAll(deps);
    expect(third.at(-1)).toMatchObject({ ok: true, done: true });
    expect(atl.writes().length).toBe(after);
    expect(atl.pages).toHaveLength(4);
  });

  it('counts a page Confluence already holds but has not indexed as there', async () => {
    const { deps, atl, clear, stored } = setup();
    atl.indexed = false;
    await addSampleStep(deps, REQUEST, 'admin-1');
    clear();
    await addSampleStep(deps, REQUEST, 'admin-1');
    expect(atl.pages).toHaveLength(4);
    expect(stored()?.pages.map((p) => p.state)).toEqual(['EXISTED', 'EXISTED', 'EXISTED', 'EXISTED']);
  });

  it('keeps a step to 25 tickets, says how long it took, and lets the page run long enough for the cap', async () => {
    const { deps, lines } = setup();
    await runAll(deps);
    expect(lines.filter((l) => l.startsWith('Tickets in RISK')).every((l) => / made, \d+ to go, \d+ there before, in \d+ ms$/.test(l))).toBe(true);
    expect(lines.filter((l) => l.startsWith('Page ')).every((l) => /: CREATED \(\d+ ms\)$/.test(l))).toBe(true);
    // The pages, then every ticket up to the cap.
    expect(1 + Math.ceil(MAX_SAMPLE_EXCEPTIONS / TICKETS_PER_STEP)).toBeLessThanOrEqual(MAX_SAMPLE_STEPS);
  });

  it('picks up where a stopped run left off, and says what Jira refused', async () => {
    const { deps, atl, stored, lines } = setup();
    await addSampleStep(deps, REQUEST, 'admin-1'); // the pages
    atl.refuse = { at: [3], message: "Field 'labels' cannot be set." };
    const stopped = await addSampleStep(deps, REQUEST, 'admin-1');
    expect(stopped).toMatchObject({ ok: false, done: false, message: "Jira refused 1 of the tickets: labels: Field 'labels' cannot be set." });
    expect(stored()?.ticketRefs).toHaveLength(24);
    expect(lines.join('\n')).toContain('Jira refused 1 of 25 tickets');

    atl.refuse = null;
    atl.indexed = false;
    const rest = await runAll(deps);
    expect(rest.at(-1)).toMatchObject({ ok: true, done: true });
    expect(atl.issues).toHaveLength(339);
    expect(new Set(atl.issues.map((i) => i.labels[0])).size).toBe(339);
  });

  it('keeps what was made when a call fails, and says so in plain words', async () => {
    const { deps, atl, stored, lines } = setup();
    await addSampleStep(deps, REQUEST, 'admin-1');
    await addSampleStep(deps, REQUEST, 'admin-1');
    atl.failNext = { path: '/rest/api/3/issue/bulk', status: 503 };
    const failed = await addSampleStep(deps, REQUEST, 'admin-1');
    expect(failed).toMatchObject({ ok: false, message: 'Jira refused to create the exception tickets: Something went wrong' });
    expect(stored()?.ticketRefs).toHaveLength(25);
    expect(lines.join('\n')).toContain('Could not add the tickets');
    expect((await runAll(deps)).at(-1)?.done).toBe(true);
    expect(atl.issues).toHaveLength(339);
  });

  it('makes only the tickets when the pages are left out', async () => {
    const { deps, atl } = setup({ confluence: false });
    const results = await runAll(deps, { ...REQUEST, spaceKey: null });
    expect(results).toHaveLength(14);
    expect(atl.calls.filter((c) => c.product === 'confluence')).toEqual([]);
    expect(atl.issues).toHaveLength(339);
  });

  it('refuses anyone but a Jira admin, an unconfirmed or bad request, and a site not ready, writing nothing', async () => {
    const refusals: Array<[Parameters<typeof setup>[0], unknown, string | null, string]> = [
      [{ admin: false }, REQUEST, 'u-1', 'Only a Jira admin can add the sample content.'],
      [{}, { ...REQUEST, confirmed: 'yes' }, 'u-1', 'Nothing was added: confirm first.'],
      [{}, { ...REQUEST, projectKey: 'risk; DROP' }, 'u-1', 'Choose a Jira project.'],
      [{}, { ...REQUEST, spaceKey: '../x' }, 'u-1', 'Choose a Confluence space, or leave the pages out.'],
      [{}, null, 'u-1', 'Choose a Jira project.'],
      [{}, REQUEST, null, 'Credenza could not tell who you are. Reload the page and try again.'],
      [{ status: 'RUNNING' }, REQUEST, 'u-1', 'The book is loading. Add the sample content once it has finished.'],
      [{ scopes: false }, REQUEST, 'u-1', expect.stringContaining('new Jira permissions') as unknown as string],
      [{ confluence: false }, REQUEST, 'u-1', expect.stringContaining('new Confluence permissions') as unknown as string],
      [{}, { ...REQUEST, projectKey: 'NOPE' }, 'u-1', "Jira could not find the project NOPE, or you can't see it."],
      [{}, { ...REQUEST, spaceKey: 'GONE' }, 'u-1', "Confluence could not find the space GONE, or you can't see it."],
    ];
    for (const [options, request, accountId, message] of refusals) {
      const { deps, atl, saves } = setup(options);
      expect(await addSampleStep(deps, request, accountId)).toEqual({ ok: false, done: false, message, record: null });
      expect(atl.writes()).toEqual([]);
      expect(saves).toEqual([]);
    }
  });

  it('asks for the book to be loaded again when it has the old exception numbers', async () => {
    const old = loans.map((l) => (l.origination.exceptionRef ? { ...l, origination: { ...l.origination, exceptionRef: 'CRX-1045' } } : l));
    const { deps, atl, saves } = setup();
    deps.runner = fakeBookDb(config, old).runner;
    expect((await sampleView(deps)).blocked).toBe(OLD_BOOK);
    expect(await addSampleStep(deps, REQUEST, 'admin-1')).toEqual({ ok: false, done: false, message: OLD_BOOK, record: null });
    expect(atl.writes()).toEqual([]);
    expect(saves).toEqual([]);
  });

  it("passes on a missing consent, so the platform can ask for it", async () => {
    const { deps } = setup();
    const consent = Object.assign(new Error('needs consent'), { name: 'NeedsAuthenticationError' });
    deps.atl.jira = async () => Promise.reject(consent);
    await expect(addSampleStep(deps, REQUEST, 'admin-1')).rejects.toBe(consent);
    await expect(sampleView(deps)).rejects.toBe(consent);
  });
});

describe("the sample content's words", () => {
  const plan = { policyVersion: 'UL-v3', pageTitles: ['Underwriting policy UL-v2', 'Underwriting policy UL-v3', 'Credit committee decision: UL-v2', 'Credit committee decision: UL-v3'], tickets: 339, label: SAMPLE_LABEL };
  const record: SampleRecord = {
    spaceKey: 'POL',
    spaceName: 'Credit policy',
    projectKey: 'RISK',
    projectName: 'Credit risk',
    policyVersion: 'UL-v3',
    startedBy: 'admin-1',
    startedAt: '2026-11-30T09:00:01.000Z',
    updatedAt: '2026-11-30T09:00:09.000Z',
    finishedAt: null,
    pages: [
      { title: 'Underwriting policy UL-v2', state: 'CREATED' },
      { title: 'Underwriting policy UL-v3', state: 'EXISTED' },
    ],
    ticketRefs: Array.from({ length: 150 }, (_, i) => `CRX-24Q2-${String(i).padStart(7, '0')}`),
    ticketsTotal: 339,
    ticketsAlready: 12,
  };

  it('says what a run makes, and what was added so far, in the time zone given', () => {
    expect(sampleIntro(plan)).toContain('the 339 exceptions booked under UL-v3 as Jira tickets');
    expect(sampleSummary(plan, 'Credit policy', 'Credit risk')).toEqual([
      '4 pages in Credit policy: Underwriting policy UL-v2, Underwriting policy UL-v3, Credit committee decision: UL-v2, Credit committee decision: UL-v3.',
      '339 tickets in Credit risk, each labelled with its exception number and credenza-sample.',
      'They are made as you. Running it again makes only what is missing.',
    ]);
    expect(sampleSummary(plan, null, 'Credit risk')[0]).toBe('No Confluence pages: they are left out.');
    expect(recordLines(record, 'Asia/Manila')).toEqual([
      'Added to Credit policy and Credit risk, started Nov 30, 2026, 5:00 PM.',
      'Pages: Underwriting policy UL-v2 made, Underwriting policy UL-v3 already there.',
      'Tickets: 162 of 339 there, 150 made by Credenza, 12 already there.',
      'Not finished. Add the sample content again to make the rest.',
    ]);
    expect(recordLines({ ...record, finishedAt: '2026-11-30T09:01:00.000Z' }, 'Asia/Manila').at(-1)).toBe('Finished Nov 30, 2026, 5:01 PM.');
    expect(progressText(record)).toBe('162 of 339 tickets there');
    expect(progressText(null)).toBe('Making the policy and decision pages');
  });

  it('names channels and income verification as the global page does', () => {
    for (const c of CHANNELS) expect(segmentText('channel', c)).toBe(`Channel: ${CHANNEL_NAMES[c]}`);
    for (const v of INCOME_VERIFICATIONS) expect(segmentText('incomeVerified', v)).toBe(`Income: ${INCOME_NAMES[v]}`);
  });
});
