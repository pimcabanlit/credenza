// The agent test set on Credenza admin (Phase 4, task 5; docs/architecture.md, "The agent test set").
// Rovo has no API to put a question to an agent from code, so a Jira admin asks each question by hand:
// "Ask in Rovo" records the time and opens the Credenza agent with the question, the admin copies the
// answer back, and "Score" checks it with core's `scoreCase` against that admin's own `agent_step` rows
// from the time asked until the next question was asked (or now). What the answer says it did never
// counts; the calls the actions recorded do.
//
// The latest ask and score of each question is a small admin record, so it lives in one Forge KVS entry,
// not SQL: each case's times, who asked, the result, the calls, the checks and the start of the answer.
// Every call checks Administer Jira on the server first. Two admins scoring at the same moment may lose
// one score (the last write wins); they score it again.

import {
  accountStepsBetweenQuery,
  expectations,
  parseTestSteps,
  PASS_MARK,
  scoreCase,
  sqlDateTime,
  TEST_CASES,
  testCase,
  type SqlRunner,
  type StepRow,
  type TestCheck,
} from '@credenza/core';
import { ANSWER_KEPT, ANSWER_MAX, type ReadyTestSet, type TestCaseView, type TestSetResult, type TestSetView } from '../shared/test-set';

/** One question's latest ask and score, as stored. */
export interface StoredCase {
  askedAt: string | null;
  askedBy: string | null;
  scoredAt: string | null;
  pass: boolean | null;
  calls: string[];
  checks: TestCheck[];
  answer: string | null;
}

export interface StoredAsk {
  at: string;
  by: string;
}

export interface StoredTestSet {
  cases: Record<string, StoredCase>;
  /** Every ask, oldest first (the newest ASKS_KEPT): where each question's scoring window ends, even after a later question is asked again. */
  asks?: StoredAsk[];
}

export interface TestSetStore {
  read: () => Promise<StoredTestSet | null>;
  save: (value: StoredTestSet) => Promise<void>;
}

export interface TestSetDeps {
  runner: SqlRunner;
  store: TestSetStore;
  isAdmin: () => Promise<boolean>;
  setupReady: () => Promise<boolean>;
  now: () => Date;
  log: (line: string) => void;
}

export const NOT_ADMIN = 'Only a Jira admin can run the agent test set.';
export const NO_SETUP = "Credenza's setup hasn't finished, so the agent test set can't run yet.";
const NO_ACCOUNT = 'Credenza could not tell who you are. Reload the page and try again.';
const NO_CASE = 'That question is not in the test set.';
const DETAIL_MAX = 200;
const CALLS_KEPT = 60;
export const ASKS_KEPT = 200;

const EMPTY: StoredCase = { askedAt: null, askedBy: null, scoredAt: null, pass: null, calls: [], checks: [], answer: null };

/** A stored entry, checked: anything that isn't a case of the set, or isn't shaped like one, is left out. */
function casesOf(stored: StoredTestSet | null): Map<string, StoredCase> {
  const out = new Map<string, StoredCase>();
  const raw: unknown = stored?.cases;
  if (!raw || typeof raw !== 'object') return out;
  for (const c of TEST_CASES) {
    const v = (raw as Record<string, unknown>)[c.caseId];
    if (v && typeof v === 'object') out.set(c.caseId, { ...EMPTY, ...(v as Partial<StoredCase>) });
  }
  return out;
}

function view(cases: Map<string, StoredCase>, accountId: string): ReadyTestSet {
  const views: TestCaseView[] = TEST_CASES.map((c) => {
    const s = cases.get(c.caseId) ?? EMPTY;
    return {
      caseId: c.caseId,
      question: c.question,
      expects: expectations(c),
      askedAt: s.askedAt,
      askedByYou: s.askedBy !== null && s.askedBy === accountId,
      scoredAt: s.scoredAt,
      pass: s.pass,
      calls: s.calls,
      checks: s.checks,
      answer: s.answer,
    };
  });
  const scored = views.filter((c) => c.pass !== null);
  return { state: 'READY', cases: views, passed: scored.filter((c) => c.pass).length, scored: scored.length, total: views.length, passMark: PASS_MARK };
}

async function allowed(deps: TestSetDeps, accountId: string | null): Promise<string | null> {
  if (!accountId) return NO_ACCOUNT;
  if (!(await deps.isAdmin())) return NOT_ADMIN;
  if (!(await deps.setupReady())) return NO_SETUP;
  return null;
}

function asksOf(stored: StoredTestSet | null): StoredAsk[] {
  const raw: unknown = stored?.asks;
  if (!Array.isArray(raw)) return [];
  return raw.filter((a): a is StoredAsk => !!a && typeof a === 'object' && typeof (a as StoredAsk).at === 'string' && typeof (a as StoredAsk).by === 'string');
}

async function save(deps: TestSetDeps, cases: Map<string, StoredCase>, asks: StoredAsk[]): Promise<void> {
  await deps.store.save({ cases: Object.fromEntries(cases), asks: asks.slice(-ASKS_KEPT) });
}

/** The questions with their latest results, for a Jira admin. */
export async function readTestSet(deps: TestSetDeps, accountId: string | null): Promise<TestSetView> {
  const refused = await allowed(deps, accountId);
  if (refused === NO_SETUP) return { state: 'NO_SETUP', message: NO_SETUP };
  if (refused !== null) return { state: 'NOT_ADMIN', message: refused };
  return view(casesOf(await deps.store.read()), accountId!);
}

/** Records that the admin is asking a question now, before the page opens it in Rovo. Asking again starts it over. */
export async function askTestCase(deps: TestSetDeps, payload: unknown, accountId: string | null): Promise<TestSetResult> {
  const refused = await allowed(deps, accountId);
  if (refused !== null) return { ok: false, message: refused };
  const c = testCase((payload as { caseId?: unknown } | null)?.caseId);
  if (!c) return { ok: false, message: NO_CASE };
  const stored = await deps.store.read();
  const cases = casesOf(stored);
  const at = sqlDateTime(deps.now());
  cases.set(c.caseId, { ...EMPTY, askedAt: at, askedBy: accountId });
  await save(deps, cases, [...asksOf(stored), { at, by: accountId! }]);
  deps.log(`${c.caseId} asked`);
  return { ok: true, view: view(cases, accountId!) };
}

const tidyAnswer = (answer: string) => answer.replace(/\r\n?/g, '\n').trim().slice(0, ANSWER_MAX);
const short = (detail: string | null) => (detail && detail.length > DETAIL_MAX ? `${detail.slice(0, DETAIL_MAX - 1)}…` : detail);

/**
 * Scores the pasted answer against the asker's own steps from the time the question was asked until the
 * next question that admin asked (or a second from now), with core's `scoreCase`.
 */
export async function scoreTestCase(deps: TestSetDeps, payload: unknown, accountId: string | null): Promise<TestSetResult> {
  const refused = await allowed(deps, accountId);
  if (refused !== null) return { ok: false, message: refused };
  const request = (payload ?? {}) as { caseId?: unknown; answer?: unknown };
  const c = testCase(request.caseId);
  if (!c) return { ok: false, message: NO_CASE };
  if (typeof request.answer !== 'string' || request.answer.trim() === '') return { ok: false, message: "Paste the agent's answer first." };
  const stored = await deps.store.read();
  const cases = casesOf(stored);
  const asks = asksOf(stored);
  const asked = cases.get(c.caseId);
  if (!asked?.askedAt || !asked.askedBy) return { ok: false, message: 'Ask this question in Rovo first, then paste its answer.' };

  const from = asked.askedAt;
  // The asker's next ask of any question, from the log, so asking a later question again doesn't move this window's end.
  // Times are to the second, so an ask within the same second as this one is no boundary.
  const next = [...asks.map((a) => [a.at, a.by] as const), ...[...cases.values()].map((x) => [x.askedAt, x.askedBy] as const)]
    .filter(([at, by]) => by === asked.askedBy && at !== null && at > from)
    .map(([at]) => at!)
    .sort()[0];
  const now = deps.now();
  const to = next ?? sqlDateTime(new Date(now.getTime() + 1_000));
  const { steps, more } = parseTestSteps(await deps.runner.read<StepRow>(accountStepsBetweenQuery(asked.askedBy, from, to)));
  const answer = tidyAnswer(request.answer);
  const score = scoreCase(c, answer, steps, more);
  cases.set(c.caseId, {
    ...asked,
    scoredAt: sqlDateTime(now),
    pass: score.pass,
    calls: score.calls.slice(0, CALLS_KEPT),
    checks: score.checks.map((x) => ({ ...x, detail: short(x.detail) })),
    answer: answer.slice(0, ANSWER_KEPT),
  });
  await save(deps, cases, asks);
  deps.log(`${c.caseId} scored: ${score.pass ? 'passed' : 'failed'}, ${score.calls.length} calls, ${score.checks.filter((x) => !x.pass).length} checks failed`);
  return { ok: true, view: view(cases, accountId!) };
}
