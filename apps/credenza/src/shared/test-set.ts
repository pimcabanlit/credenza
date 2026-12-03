// The agent test set on the admin page (Phase 4, task 5; docs/architecture.md, "The agent test set"): what
// the resolvers return to the page. The questions and their checks live in @credenza/core
// (`src/agent/test-set.ts`); the page shows them as text.

/** The Credenza agent, as the manifest's `rovo:agent` names it: "Ask in Rovo" opens it. */
export const CREDENZA_AGENT = { key: 'credenza-agent', name: 'Credenza' } as const;

/** The longest pasted answer scored. */
export const ANSWER_MAX = 6_000;
/** How much of a scored answer is kept, so all fourteen stay well inside one Forge KVS value. */
export const ANSWER_KEPT = 1_500;

export interface TestCheckView {
  label: string;
  pass: boolean;
  /** Why it failed, in plain words; null when it passed. */
  detail: string | null;
}

/** One question, with its latest ask and score. */
export interface TestCaseView {
  caseId: string;
  question: string;
  /** What the answer and the agent's calls must show, one line each, as the score names them. */
  expects: string[];
  /** When "Ask in Rovo" was last pressed (UTC, `YYYY-MM-DD HH:MM:SS`); null until then. */
  askedAt: string | null;
  /** Whether the viewer asked it: the calls scored are the asker's. */
  askedByYou: boolean;
  scoredAt: string | null;
  /** Null until scored. */
  pass: boolean | null;
  /** The agent's action calls scored, in order. */
  calls: string[];
  checks: TestCheckView[];
  /** The start of the scored answer, as text (at most ANSWER_KEPT characters). */
  answer: string | null;
}

export type TestSetView =
  | { state: 'READY'; cases: TestCaseView[]; passed: number; scored: number; total: number; passMark: number }
  | { state: 'NOT_ADMIN' | 'NO_SETUP'; message: string };

export type ReadyTestSet = Extract<TestSetView, { state: 'READY' }>;

export type TestSetResult = { ok: true; view: ReadyTestSet } | { ok: false; message: string };
