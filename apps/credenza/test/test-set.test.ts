// The agent test set on Credenza admin (Phase 4, task 5) on support/fake-book-db.ts: a question asked, the
// agent's real actions run through the handler as the admin (so each call is recorded as an agent_step
// row, as in Rovo), and the pasted answer scored with only that admin's calls from the ask until the next
// question. Then a planted number, each refusal, and the words.
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, explanationSources, generatePortfolio, matchNumber, numbersIn, parseStep, statesFigure, TEST_CASES, testCase, type StepRow } from '@credenza/core';
import { fakeBookDb } from './support/fake-book-db';
import { fakePortfolioDb } from './support/fake-portfolio-db';
import { FakeAtlassian } from './support/fake-atlassian';
import { FakeGraph } from './support/fake-graph';

vi.mock('../src/setup/service', () => ({ isSetupReady: vi.fn(async () => true) }));
vi.mock('../src/db/forge-sql', () => ({ forgeSql: { read: vi.fn(), write: vi.fn() } }));

const { explainCdrChange, findPolicyContext, getCohortCurves } = await import('../src/rovo/actions');
const { proposeFollowUps } = await import('../src/rovo/follow-ups');
const { getPortfolioOverview } = await import('../src/rovo/overview');
const { runAction } = await import('../src/rovo/handlers');
const { askTestCase, readTestSet, scoreTestCase, NO_SETUP, NOT_ADMIN } = await import('../src/test-set/runs');
const { askedLine, callsLine, resultWord, scoreAppearance, scoreLine } = await import('../src/frontend/test-set-text');
type AgentDeps = Parameters<typeof getCohortCurves>[0];
type TestSetDeps = Parameters<typeof readTestSet>[0];
type StoredTestSet = Awaited<ReturnType<TestSetDeps['store']['read']>>;

const book = [...generatePortfolio(DEFAULT_CONFIG)];
const loans = book.map((l) => l.summary);
/** The Portfolio overview's reads (get-portfolio-overview), answered for the same book. */
const portfolio = fakePortfolioDb(DEFAULT_CONFIG, book);
const ADMIN = 'admin-1';
const GOOD_Q01 = 'The 2024 cohort is defaulting faster: 7.88% at 12 months on book, against 6.21% for 2023.';

function setup(options: { admin?: boolean; ready?: boolean } = {}) {
  const db = fakeBookDb(DEFAULT_CONFIG, loans);
  let at = Date.parse('2026-12-02T03:00:00Z');
  const tick = () => new Date((at += 5_000));
  let stored: StoredTestSet = null;
  let saves = 0;
  const lines: string[] = [];
  const deps: TestSetDeps = {
    runner: db.runner,
    store: {
      read: async () => structuredClone(stored),
      save: async (v) => {
        saves += 1;
        stored = structuredClone(v);
      },
    },
    isAdmin: async () => options.admin ?? true,
    setupReady: async () => options.ready ?? true,
    now: tick,
    log: (l) => lines.push(l),
  };
  let ids = 0;
  const agent: AgentDeps = {
    runner: db.runner,
    atl: new FakeAtlassian(),
    confluenceInstalled: () => true,
    hasScopes: () => true,
    graph: new FakeGraph('bba6b7a2-938b-47ba-957d-b9a70916bed2').request,
    cloudId: 'bba6b7a2-938b-47ba-957d-b9a70916bed2',
    linkBase: async () => ({ site: null, page: null }),
    followUpProject: async () => null,
    isAdmin: async () => false,
    access: async () => ({ state: 'OPEN', isAdmin: true }),
    clock: tick,
    newId: () => `00000000-0000-4000-8000-${String((ids += 1)).padStart(12, '0')}`,
    now: () => 0,
    log: () => undefined,
  };
  // get-portfolio-overview reads the overview's tables; its step is written with the rest.
  const overviewAgent: AgentDeps = { ...agent, runner: { read: portfolio.runner.read, write: db.runner.write } };
  /** One action, as Rovo calls it for `accountId`: recorded as a step. */
  const call = (key: string, run: Parameters<typeof runAction>[1], inputs: Record<string, unknown> = {}, accountId = ADMIN) =>
    runAction(key, run, inputs, { principal: { accountId } }, () => (key === 'get-portfolio-overview' ? overviewAgent : agent), async () => true);
  return { db, deps, call, lines, stored: () => stored, saves: () => saves };
}

const ready = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r)}`);
  return r as Extract<T, { ok: true }>;
};

describe('the agent test set', () => {
  it('scores an answer against the calls the agent recorded for the admin after the ask', async () => {
    const s = setup();
    const first = await readTestSet(s.deps, ADMIN);
    expect(first).toMatchObject({ state: 'READY', passed: 0, scored: 0, total: 14, passMark: 13 });
    if (first.state !== 'READY') throw new Error('not ready');
    expect(first.cases.map((c) => c.caseId)).toEqual(TEST_CASES.map((c) => c.caseId));
    expect(first.cases[0]).toMatchObject({ question: 'Which cohort is defaulting faster than the one before?', askedAt: null, pass: null });
    expect(first.cases[0]!.expects).toContain("States 2024's CDR at 12 months (7.88%)");

    const asked = ready(await askTestCase(s.deps, { caseId: 'Q01' }, ADMIN));
    expect(asked.view.cases[0]).toMatchObject({ askedAt: '2026-12-02 03:00:05', askedByYou: true, pass: null });
    await s.call('get-cohort-curves', getCohortCurves);
    expect(s.db.steps).toHaveLength(1);

    const scored = ready(await scoreTestCase(s.deps, { caseId: 'Q01', answer: `  ${GOOD_Q01}\r\n` }, ADMIN));
    const q01 = scored.view.cases[0]!;
    expect(q01).toMatchObject({ pass: true, calls: ['get-cohort-curves'], answer: GOOD_Q01, scoredAt: '2026-12-02 03:00:15' });
    expect(q01.checks.every((c) => c.pass)).toBe(true);
    expect(scored.view).toMatchObject({ passed: 1, scored: 1 });
    expect(s.lines).toEqual(['Q01 asked', 'Q01 scored: passed, 1 calls, 0 checks failed']);
    // Read back as stored.
    expect(await readTestSet(s.deps, ADMIN)).toEqual(scored.view);
  });

  it("counts only the asker's calls, from the ask until the admin's next question", async () => {
    const s = setup();
    // Before the ask: not this question's.
    await s.call('propose-follow-ups', proposeFollowUps);
    ready(await askTestCase(s.deps, { caseId: 'Q01' }, ADMIN));
    await s.call('get-cohort-curves', getCohortCurves);
    // Someone else's call, in the same minute.
    await s.call('propose-follow-ups', proposeFollowUps, {}, 'user-2');
    ready(await askTestCase(s.deps, { caseId: 'Q02' }, ADMIN));
    // Q02's calls come after Q01's window.
    await s.call('get-cohort-curves', getCohortCurves, { cohorts: '2022, 2023, 2024', monthsOnBook: 6 });
    await s.call('get-cohort-curves', getCohortCurves, { cohorts: '2022, 2023, 2024', monthsOnBook: 6 });
    await s.call('get-cohort-curves', getCohortCurves, { cohorts: '2022, 2023, 2024', monthsOnBook: 6 });

    const q01 = ready(await scoreTestCase(s.deps, { caseId: 'Q01', answer: GOOD_Q01 }, ADMIN)).view.cases[0]!;
    expect(q01.pass).toBe(true);
    expect(q01.calls).toEqual(['get-cohort-curves']);

    const q02 = ready(await scoreTestCase(s.deps, { caseId: 'Q02', answer: 'At 6 months on book: 2022 2.08%, 2023 2.30%, 2024 2.56%.' }, ADMIN)).view.cases[1]!;
    expect(q02.calls).toEqual(['get-cohort-curves', 'get-cohort-curves', 'get-cohort-curves']);
    expect(q02.checks.filter((c) => !c.pass).map((c) => [c.label, c.detail])).toEqual([['At most 2 action calls', '3 calls: get-cohort-curves, get-cohort-curves, get-cohort-curves.']]);
    expect(q02.pass).toBe(false);
  });

  it("keeps a question's window when a later question is asked again", async () => {
    const s = setup();
    ready(await askTestCase(s.deps, { caseId: 'Q01' }, ADMIN));
    await s.call('get-cohort-curves', getCohortCurves);
    ready(await askTestCase(s.deps, { caseId: 'Q02' }, ADMIN));
    await s.call('get-cohort-curves', getCohortCurves, { cohorts: '2022, 2023, 2024', monthsOnBook: 6 });
    await s.call('propose-follow-ups', proposeFollowUps);
    ready(await askTestCase(s.deps, { caseId: 'Q02' }, ADMIN));
    const q01 = ready(await scoreTestCase(s.deps, { caseId: 'Q01', answer: GOOD_Q01 }, ADMIN)).view.cases[0]!;
    expect(q01.calls).toEqual(['get-cohort-curves']);
    expect(q01.pass).toBe(true);
    expect(s.stored()!.asks!.map((a) => a.by)).toEqual([ADMIN, ADMIN, ADMIN]);
  });

  it('fails a number no action returned, and an answer that never called the action', async () => {
    const s = setup();
    ready(await askTestCase(s.deps, { caseId: 'Q01' }, ADMIN));
    await s.call('get-cohort-curves', getCohortCurves);
    const planted = ready(await scoreTestCase(s.deps, { caseId: 'Q01', answer: `${GOOD_Q01} Losses will reach 9.4% next year.` }, ADMIN)).view.cases[0]!;
    expect(planted.pass).toBe(false);
    expect(planted.checks.filter((c) => !c.pass).map((c) => c.detail)).toEqual(['No action returned 9.4.']);

    // Asking again starts the question over: the earlier call no longer counts.
    const again = ready(await askTestCase(s.deps, { caseId: 'Q01' }, ADMIN)).view.cases[0]!;
    expect(again).toMatchObject({ pass: null, calls: [], checks: [], answer: null });
    const unbacked = ready(await scoreTestCase(s.deps, { caseId: 'Q01', answer: GOOD_Q01 }, ADMIN)).view.cases[0]!;
    expect(unbacked.calls).toEqual([]);
    expect(unbacked.checks.filter((c) => !c.pass).map((c) => c.label)).toEqual(['Calls get-cohort-curves or get-portfolio-overview', 'Every number came from a Credenza action or the question']);
  });

  it("scores another admin's question with that admin's calls, and says so", async () => {
    const s = setup();
    ready(await askTestCase(s.deps, { caseId: 'Q01' }, 'admin-2'));
    await s.call('get-cohort-curves', getCohortCurves, {}, 'admin-2');
    const view = ready(await scoreTestCase(s.deps, { caseId: 'Q01', answer: GOOD_Q01 }, ADMIN)).view;
    expect(view.cases[0]).toMatchObject({ askedByYou: false, pass: true, calls: ['get-cohort-curves'] });
  });

  it('refuses anyone but a Jira admin, a missing account, setup not ready, and stores nothing', async () => {
    const notAdmin = setup({ admin: false });
    expect(await readTestSet(notAdmin.deps, 'user-1')).toEqual({ state: 'NOT_ADMIN', message: NOT_ADMIN });
    expect(await askTestCase(notAdmin.deps, { caseId: 'Q01' }, 'user-1')).toEqual({ ok: false, message: NOT_ADMIN });
    expect(await scoreTestCase(notAdmin.deps, { caseId: 'Q01', answer: GOOD_Q01 }, 'user-1')).toEqual({ ok: false, message: NOT_ADMIN });
    expect(notAdmin.saves()).toBe(0);

    const s = setup();
    expect(await readTestSet(s.deps, null)).toMatchObject({ state: 'NOT_ADMIN' });
    expect(await askTestCase(s.deps, { caseId: 'Q01' }, null)).toMatchObject({ ok: false, message: expect.stringMatching(/could not tell who you are/) });

    const notReady = setup({ ready: false });
    expect(await readTestSet(notReady.deps, ADMIN)).toEqual({ state: 'NO_SETUP', message: NO_SETUP });
    expect(await askTestCase(notReady.deps, { caseId: 'Q01' }, ADMIN)).toEqual({ ok: false, message: NO_SETUP });
    expect(s.saves() + notReady.saves()).toBe(0);
  });

  it('refuses a question not in the set, a score before the ask, and an empty answer', async () => {
    const s = setup();
    for (const caseId of ['Q15', 'q01', 1, null, '__proto__']) expect(await askTestCase(s.deps, { caseId }, ADMIN)).toEqual({ ok: false, message: 'That question is not in the test set.' });
    expect(await askTestCase(s.deps, null, ADMIN)).toMatchObject({ ok: false });
    expect(await scoreTestCase(s.deps, { caseId: 'Q01', answer: GOOD_Q01 }, ADMIN)).toEqual({ ok: false, message: 'Ask this question in Rovo first, then paste its answer.' });
    ready(await askTestCase(s.deps, { caseId: 'Q01' }, ADMIN));
    for (const answer of ['', '   ', 42, undefined]) expect(await scoreTestCase(s.deps, { caseId: 'Q01', answer }, ADMIN)).toEqual({ ok: false, message: "Paste the agent's answer first." });
    expect(s.saves()).toBe(1);
  });

  it('keeps the start of a long answer, and leaves out what the stored entry should not hold', async () => {
    const s = setup();
    ready(await askTestCase(s.deps, { caseId: 'Q09' }, ADMIN));
    const long = `The 2025 cohort has not been observed for 12 months yet. ${'More words. '.repeat(1_000)}`;
    const q09 = ready(await scoreTestCase(s.deps, { caseId: 'Q09', answer: long }, ADMIN)).view.cases[8]!;
    expect(q09.answer).toHaveLength(1_500);
    const stored = s.stored()!;
    expect(Object.keys(stored.cases)).toEqual(['Q09']);
    // A stored entry with a case the set doesn't have, or no cases at all, is read without it.
    await s.deps.store.save({ cases: { ...stored.cases, Q99: stored.cases.Q09! }, asks: [{ at: 1, by: null }] as never });
    const read = await readTestSet(s.deps, ADMIN);
    expect(read.state === 'READY' && read.cases.map((c) => c.caseId)).toEqual(TEST_CASES.map((c) => c.caseId));
    await s.deps.store.save({ cases: 'broken' } as never);
    expect(await readTestSet(s.deps, ADMIN)).toMatchObject({ state: 'READY', scored: 0 });
  });
});

describe("each case's figures are ones its actions return", () => {
  it('so a right answer passes the number check', async () => {
    const s = setup();
    const run = async (key: string, action: Parameters<typeof runAction>[1], inputs: Record<string, unknown>) => {
      const before = s.db.steps.length;
      await s.call(key, action, inputs);
      return s.db.steps.slice(before).map((r) => parseStep(r as unknown as StepRow));
    };
    const explained = await run('explain-cdr-change', explainCdrChange, { target: '2024', baseline: '2023' });
    const findingId = explained[0]!.findingId;
    const calls: Record<string, Awaited<ReturnType<typeof run>>> = {
      Q01: await run('get-cohort-curves', getCohortCurves, {}),
      Q02: await run('get-cohort-curves', getCohortCurves, { cohorts: '2022, 2023, 2024', monthsOnBook: 6 }),
      Q03: [...explained, ...(await run('find-policy-context', findPolicyContext, { findingId }))],
      Q04: await run('find-policy-context', findPolicyContext, { findingId }),
      Q07: await run('get-cohort-curves', getCohortCurves, { cohorts: '2024Q1, 2023Q1', monthsOnBook: 12 }),
      Q08: await run('explain-cdr-change', explainCdrChange, { target: '2023', baseline: '2022' }),
      Q13: await run('get-portfolio-overview', getPortfolioOverview, {}),
      Q14: await run('get-portfolio-overview', getPortfolioOverview, {}),
    };
    expect(Object.keys(calls).sort()).toEqual(TEST_CASES.filter((c) => c.figures.length > 0).map((c) => c.caseId));
    for (const [caseId, steps] of Object.entries(calls)) {
      const sources = explanationSources(steps);
      for (const f of testCase(caseId)!.figures) {
        const returned = sources.filter((src) => matchNumber(numbersIn(f.value)[0]!, [src]) !== undefined);
        expect(returned.length, `${caseId}: ${f.label} (${f.value})`).toBeGreaterThan(0);
        expect(statesFigure(numbersIn(f.value)[0]!, f.value)).toBe(true);
      }
    }
  });
});

describe('the test set’s words', () => {
  const totals = (passed: number, scored: number) => ({ passed, scored, total: 10, passMark: 9 });
  it('says how many passed, failed and are left, against the pass mark', () => {
    expect(scoreLine(totals(0, 0))).toBe('0 of 10 passed, 10 not scored yet. At least 9 must pass.');
    expect(scoreLine(totals(7, 8))).toBe('7 of 10 passed, 1 failed, 2 not scored yet. At least 9 must pass.');
    expect(scoreLine(totals(9, 10))).toBe('9 of 10 passed, 1 failed. At least 9 must pass.');
    expect([totals(0, 0), totals(9, 10), totals(8, 10), totals(7, 9)].map(scoreAppearance)).toEqual(['information', 'success', 'error', 'error']);
    expect(scoreAppearance(totals(8, 9))).toBe('information');
  });
  it('names each result, who asked and when, and the calls', () => {
    expect([{ pass: true, askedAt: 'x' }, { pass: false, askedAt: 'x' }, { pass: null, askedAt: 'x' }, { pass: null, askedAt: null }].map((c) => resultWord(c).text)).toEqual([
      'Passed',
      'Failed',
      'Asked',
      'Not asked',
    ]);
    expect(askedLine({ askedAt: '2026-12-02 03:14:00', askedByYou: true }, 'Asia/Manila')).toBe('You asked it on Dec 2, 2026, 11:14 AM.');
    expect(askedLine({ askedAt: '2026-12-02 03:14:00', askedByYou: false }, 'Asia/Manila')).toBe(
      'Another admin asked it on Dec 2, 2026, 11:14 AM. Its calls are theirs, so ask it again to score your own.',
    );
    expect(askedLine({ askedAt: null, askedByYou: false })).toBeNull();
    expect(callsLine([])).toBe('The agent made no action calls.');
    expect(callsLine(['get-cohort-curves', 'explain-cdr-change'])).toBe('The agent called get-cohort-curves, explain-cdr-change.');
  });
});
