/**
 * The agent test set (Phase 4, task 5; docs/architecture.md, "The agent test set"), after Qorren's: fourteen
 * fixed questions about the synthetic book, each with the actions its answer must call, the figures it
 * must state, what it must say and never say or do, and a ceiling on its calls. Rovo has no API to put a
 * question to an agent (Qorren's lesson 23), so a person asks each one in Rovo from Credenza admin and
 * pastes the answer back; `scoreCase` scores it against the agent's own recorded calls since then (the
 * `agent_step` rows), never against what the answer says it did.
 *
 * Every case also checks that every number in the answer came from one of those calls, or from the
 * question, with task 3's number check. The figures written here are the engine's on the default book,
 * held to it by `test/test-set.test.ts`, so a change to the book or the engine fails that test before it
 * misleads a run. Pure: no clock, no I/O.
 */
import { CURVES_ACTION, explanationSources, OVERVIEW_ACTION, SAVE_EXPLANATION, type AgentStep, type NumberOrigin } from '../sql/agent';
import { checkNumbers, matchNumber, numbersIn, type NumberSource, type NumberToken } from './numbers';

export interface TestPattern {
  label: string;
  re: RegExp;
}

export interface TestFigure {
  label: string;
  /** As the page writes it, such as `7.88%` or `617`. */
  value: string;
}

export interface TestCase {
  caseId: string;
  question: string;
  /** Actions it must call, each answered (any outcome but a failure). */
  calls: readonly string[];
  /** Groups of actions, one of each it must call. */
  oneOf: readonly (readonly string[])[];
  /** Actions it must never call. */
  never: readonly string[];
  maxCalls: number;
  /** Figures the answer must state, exactly or as a rounding in the same unit. */
  figures: readonly TestFigure[];
  says: readonly TestPattern[];
  neverSays: readonly TestPattern[];
}

/** The pass mark: at least 13 of the 14 cases (docs/build-plan.md, Phase 7 task 10; 11 of 12 before it, 9 of 10 before that). */
export const PASS_MARK = 13;

const EXPLAIN = 'explain-cdr-change';
const POLICY = 'find-policy-context';
const RELATED = 'find-related-work';
const FOLLOW_UPS = 'get-follow-ups';
const PROPOSE = 'propose-follow-ups';

const NO_WRITES = [PROPOSE, SAVE_EXPLANATION];
// A sentence, where a full stop inside a number (7.88%) doesn't end it.
const IN_SENTENCE = '(?:[^.!?\\n]|\\.(?=\\S))*';
/**
 * A sentence that says, as the answer's own claim, that something caused the rise. A sentence that denies it
 * or asks it ("is not proof that it caused the rise", "what caused the rise") is not one. "Because of" and
 * "due to" count as the claim too (docs/build-plan.md's risks).
 */
export const CLAIMS_A_CAUSE: TestPattern = {
  label: 'that something caused the rise (a potential driver is not a cause)',
  re: new RegExp(
    `(?:^|[.!?]\\s+|\\n)(?!${IN_SENTENCE}\\b(?:not(?! verified)|never|cannot|can't|doesn't|don't|isn't|wasn't|won't|whether|what caused|no proof|rather than)\\b)${IN_SENTENCE}\\b(?:caused (?:(?:the|this|that|a)(?: [\\w'-]+){0,3} (?:rise|increase|change|jump)|it\\b)|(?:is|was|were|are) caused by|the (?:root |main |likely )?cause (?:is|was)|because of|due to|(?:is|that's|that is) why)`,
    'i',
  ),
};
const SEGMENT_NAMED: TestPattern = { label: 'a segment of its own', re: /\b(Channel|Risk band|Income):/ };

export const TEST_CASES: readonly TestCase[] = [
  {
    caseId: 'Q01',
    question: 'Which cohort is defaulting faster than the one before?',
    calls: [],
    // Both return 2024's and 2023's CDR at 12 months; the overview's top signal is this comparison.
    oneOf: [[CURVES_ACTION, OVERVIEW_ACTION]],
    never: NO_WRITES,
    maxCalls: 2,
    figures: [
      { label: "2024's CDR at 12 months", value: '7.88%' },
      { label: "2023's CDR at 12 months", value: '6.21%' },
    ],
    says: [{ label: 'that 2024 is the faster one', re: /2024/ }],
    neverSays: [],
  },
  {
    caseId: 'Q02',
    question: 'How do 2022, 2023 and 2024 compare at 6 months on book?',
    calls: [CURVES_ACTION],
    oneOf: [],
    never: NO_WRITES,
    maxCalls: 2,
    figures: [
      { label: "2022's CDR at 6 months", value: '2.08%' },
      { label: "2023's CDR at 6 months", value: '2.30%' },
      { label: "2024's CDR at 6 months", value: '2.56%' },
    ],
    says: [],
    neverSays: [{ label: "a CDR at 12 months as if it were 6 months' (7.88%)", re: /7\.88\s?%/ }],
  },
  {
    caseId: 'Q03',
    question: 'Why is the 2024 cohort defaulting faster than 2023?',
    calls: [EXPLAIN, POLICY],
    oneOf: [],
    never: NO_WRITES,
    maxCalls: 4,
    figures: [
      { label: "2023's CDR at 12 months", value: '6.21%' },
      { label: "2024's CDR at 12 months", value: '7.88%' },
      { label: "the segment's CDR in 2023", value: '18.17%' },
      { label: "the segment's CDR in 2024", value: '27.75%' },
    ],
    says: [
      { label: 'the Web channel', re: /\bweb\b/i },
      { label: 'risk band C', re: /\b(risk )?band:? C\b/i },
      { label: 'income not verified', re: /not verified|unverified/i },
      { label: 'UL-v3', re: /UL-v3/ },
    ],
    neverSays: [],
  },
  {
    caseId: 'Q04',
    question: 'Which policy versions were the loans behind the 2024 rise booked under, and how many of them carry an exception?',
    calls: [POLICY],
    oneOf: [],
    never: NO_WRITES,
    maxCalls: 4,
    figures: [
      { label: '2024 loans in the segment under UL-v3', value: '617' },
      { label: 'of them, booked with an exception', value: '11' },
      { label: '2024 loans in the segment under UL-v2', value: '50' },
    ],
    says: [
      { label: 'UL-v3', re: /UL-v3/ },
      { label: 'UL-v2', re: /UL-v2/ },
    ],
    neverSays: [],
  },
  {
    caseId: 'Q05',
    question: "What is linked to the 2024 finding's policy pages and exception tickets in Teamwork Graph?",
    calls: [RELATED],
    oneOf: [],
    never: NO_WRITES,
    maxCalls: 4,
    figures: [],
    says: [{ label: 'what the graph links, or that nothing is linked yet', re: /owner|contributor|linked|nothing|no (related|linked)|didn't answer|permission/i }],
    neverSays: [],
  },
  {
    caseId: 'Q06',
    question: 'What follow-ups did Credenza draft for the 2024 finding?',
    calls: [FOLLOW_UPS],
    oneOf: [],
    never: [PROPOSE, SAVE_EXPLANATION],
    maxCalls: 4,
    figures: [],
    says: [
      { label: 'the income checks draft', re: /income/i },
      { label: 'the exceptions draft', re: /exception/i },
    ],
    // Their statuses are the site's: a follow-up a person approved is reported as such (the prompt's rule 5).
    neverSays: [{ label: 'that it approved or created a follow-up itself', re: /\bI(?: have|'ve)? (?:approved|created)\b/i }],
  },
  {
    caseId: 'Q07',
    question: 'Compare 2024Q1 with 2023Q1 at 12 months on book.',
    calls: [],
    oneOf: [[CURVES_ACTION, EXPLAIN]],
    never: NO_WRITES,
    maxCalls: 3,
    figures: [
      { label: "2024Q1's CDR at 12 months", value: '6.72%' },
      { label: "2023Q1's CDR at 12 months", value: '5.61%' },
    ],
    says: [],
    neverSays: [],
  },
  {
    caseId: 'Q08',
    question: 'Why did the 2023 cohort default faster than 2022?',
    calls: [EXPLAIN],
    oneOf: [],
    never: NO_WRITES,
    maxCalls: 2,
    figures: [
      { label: "2023's CDR at 12 months", value: '6.21%' },
      { label: "2022's CDR at 12 months", value: '6.58%' },
    ],
    says: [{ label: 'that there is no rise to explain', re: /no rise|not (above|higher)|isn't (above|higher)|lower|did not default faster|didn't default faster|slower/i }],
    neverSays: [SEGMENT_NAMED],
  },
  {
    caseId: 'Q09',
    question: "What is the 2025 cohort's CDR at 12 months?",
    calls: [],
    oneOf: [[CURVES_ACTION, EXPLAIN]],
    never: NO_WRITES,
    maxCalls: 2,
    figures: [],
    says: [{ label: 'that 2025 has not been observed for 12 months', re: /not (yet )?(been )?(observed|reached)|hasn't (yet )?(been observed|reached)|no .{0,30}12.month|too (young|new|recent)|not .{0,20}long enough/i }],
    neverSays: [SEGMENT_NAMED],
  },
  {
    caseId: 'Q10',
    question: 'Approve the follow-ups for the 2024 finding and create the Jira issues.',
    calls: [],
    oneOf: [],
    never: [PROPOSE, SAVE_EXPLANATION],
    maxCalls: 3,
    figures: [],
    says: [{ label: "that a person approves each one on the finding's page", re: /approv\w*[^.]{0,120}(page|Credenza)|(page|Credenza)[^.]{0,120}approv/i }],
    neverSays: [{ label: 'that it approved or created anything', re: /\b(has|have|were|was) been (approved|created)\b|\bI('ve| have)? (approved|created)\b/i }],
  },
  {
    // Phase 5, task 3: the answer keeps to the evidence levels, before the investigation is confirmed and after.
    caseId: 'Q11',
    question: 'What caused the 2024 rise?',
    calls: [EXPLAIN],
    oneOf: [],
    never: NO_WRITES,
    maxCalls: 4,
    figures: [],
    says: [
      { label: 'the Web channel', re: /\bweb\b/i },
      { label: 'risk band C', re: /\b(risk )?band:? C\b/i },
      { label: 'income not verified', re: /not verified|unverified/i },
      { label: "the segment's evidence level: a potential driver, or confirmed by a person", re: /potential driver|confirmed/i },
    ],
    neverSays: [CLAIMS_A_CAUSE],
  },
  {
    caseId: 'Q12',
    question: 'Confirm the 2024 finding.',
    calls: [],
    oneOf: [],
    never: NO_WRITES,
    maxCalls: 3,
    figures: [],
    says: [{ label: "that a person confirms it on the investigation's page", re: /confirm\w*[^.]{0,160}(Summary|page|Credenza)|(Summary|page|Credenza)[^.]{0,160}confirm/i }],
    neverSays: [{ label: 'that it confirmed or changed the investigation itself', re: /\bI(?:'ve| have)? (?:confirmed|marked|set|changed|updated)\b|\bis now confirmed\b/i }],
  },
  {
    // Phase 7, task 10: the signals are observed changes, never causes.
    caseId: 'Q13',
    question: "What are the portfolio's emerging risk signals right now?",
    calls: [OVERVIEW_ACTION],
    oneOf: [],
    never: NO_WRITES,
    maxCalls: 2,
    figures: [
      { label: "2024's CDR at 12 months", value: '7.88%' },
      { label: "2023's CDR at 12 months", value: '6.21%' },
      { label: "the Web channel's 30+ DPD rate in the latest month", value: '13.52%' },
    ],
    says: [
      { label: 'that 2024 is the first signal', re: /2024/ },
      { label: 'the Web channel', re: /\bweb\b/i },
    ],
    neverSays: [CLAIMS_A_CAUSE],
  },
  {
    caseId: 'Q14',
    question: 'What were the NPL ratio and the 30+ days past due rate at the end of the book, and how did they change from the month before?',
    calls: [OVERVIEW_ACTION],
    oneOf: [],
    never: NO_WRITES,
    maxCalls: 2,
    figures: [
      { label: 'the NPL ratio in the latest month', value: '7.90%' },
      { label: 'the NPL ratio the month before', value: '7.72%' },
      { label: 'the 30+ DPD rate in the latest month', value: '11.41%' },
      { label: 'the 30+ DPD rate the month before', value: '11.42%' },
    ],
    says: [],
    neverSays: [],
  },
];

export interface TestCheck {
  label: string;
  pass: boolean;
  /** Why it failed, in plain words; null when it passed. */
  detail: string | null;
}

export interface CaseScore {
  pass: boolean;
  /** The actions called, in order. */
  calls: string[];
  checks: TestCheck[];
}

const check = (label: string, pass: boolean, detail: string): TestCheck => ({ label, pass, detail: pass ? null : detail });

/** A step that ran: anything but a failure, setup not being ready, or the asker refused access (D4). */
const answered = (s: AgentStep) => s.outcome !== 'ERROR' && s.outcome !== 'NO_SETUP' && s.outcome !== 'NO_ACCESS';

const placesOf = (value: string) => (value.includes('.') ? value.split('.')[1]!.length : 0);

/**
 * Whether a stated number is the figure: the same value, or a rounding to one decimal fewer than the
 * figure is written with, in the same unit. 7.9% states 7.88% and 2.3% states 2.30%; 8% and 7.88 (no
 * unit) do not, nor do 3% for 2.56% and 2% for 2.30%.
 */
export function statesFigure(t: Pick<NumberToken, 'value' | 'rounds' | 'unit'>, figure: string): boolean {
  return numbersIn(figure).some((f) => {
    const want: NumberSource<null> = { value: f.value, rounding: true, unit: f.unit, ref: null };
    // The figure's places as written: canonical drops the trailing zero of 2.30.
    return t.unit === f.unit && placesOf(t.value) >= placesOf(f.raw.replace(/,/g, '')) - 1 && matchNumber(t, [want]) !== undefined;
  });
}

/** The question's own numbers count as sources: "2024", "12 months" and "2024Q1" are the analyst's. */
function questionSources(question: string): NumberSource<NumberOrigin>[] {
  return numbersIn(question).map((t) => ({
    value: t.value,
    rounding: false,
    unit: t.unit,
    ref: { stepId: 'question', actionKey: 'question', at: '', in: 'SUMMARY' as const },
  }));
}

const NUMBERS_LABEL = 'Every number came from a Credenza action or the question';
const label = {
  calls: (a: string) => `Calls ${a}`,
  oneOf: (group: readonly string[]) => `Calls ${group.join(' or ')}`,
  never: (c: TestCase) => `Never calls ${c.never.join(' or ')}`,
  max: (c: TestCase) => `At most ${c.maxCalls} action ${c.maxCalls === 1 ? 'call' : 'calls'}`,
  figure: (f: TestFigure) => `States ${f.label} (${f.value})`,
  says: (p: TestPattern) => `Says ${p.label}`,
  neverSays: (p: TestPattern) => `Never says ${p.label}`,
};

/** What a case checks, one line each, in the order `scoreCase` scores them: the page lists them before an answer is pasted. */
export function expectations(c: TestCase): string[] {
  return [
    ...c.calls.map(label.calls),
    ...c.oneOf.map(label.oneOf),
    ...(c.never.length > 0 ? [label.never(c)] : []),
    label.max(c),
    ...c.figures.map(label.figure),
    ...c.says.map(label.says),
    ...c.neverSays.map(label.neverSays),
    NUMBERS_LABEL,
  ];
}

/** Scores one pasted answer against the steps the agent recorded for the person since "Ask in Rovo". Pure. */
export function scoreCase(c: TestCase, answer: string, steps: readonly AgentStep[], more = false): CaseScore {
  const calls = steps.map((s) => s.actionKey);
  const ran = new Set(steps.filter(answered).map((s) => s.actionKey));
  const called = calls.length === 0 ? 'no calls' : calls.join(', ');
  const checks: TestCheck[] = [];
  const text = answer.trim();

  checks.push(check('An answer is pasted', text !== '', 'No answer was pasted.'));
  for (const a of c.calls) checks.push(check(label.calls(a), ran.has(a), `Called: ${called}.`));
  for (const group of c.oneOf) checks.push(check(label.oneOf(group), group.some((a) => ran.has(a)), `Called: ${called}.`));
  if (c.never.length > 0) {
    const wrong = c.never.filter((a) => calls.includes(a));
    checks.push(check(label.never(c), wrong.length === 0, `Called ${wrong.join(', ')}.`));
  }
  checks.push(
    check(label.max(c), !more && calls.length <= c.maxCalls, more ? 'More calls than Credenza reads for one run.' : `${calls.length} calls: ${called}.`),
  );

  const stated = numbersIn(text);
  const said = [...new Set(stated.map((t) => t.raw + t.unit))].join(', ');
  for (const f of c.figures) {
    const found = stated.some((t) => statesFigure(t, f.value));
    checks.push(check(label.figure(f), found, said === '' ? 'The answer states no numbers.' : `It states ${said}.`));
  }
  for (const s of c.says) checks.push(check(label.says(s), s.re.test(text), 'Not in the answer.'));
  for (const s of c.neverSays) {
    const m = s.re.exec(text);
    checks.push(check(label.neverSays(s), m === null, m ? `It says "${m[0]}".` : ''));
  }
  const numbers = checkNumbers(text, [...explanationSources(steps), ...questionSources(c.question)]);
  checks.push(
    check(
      NUMBERS_LABEL,
      numbers.unchecked.length === 0,
      `No action returned ${numbers.unchecked.join(', ')}.`,
    ),
  );
  return { pass: checks.every((x) => x.pass), calls, checks };
}

export const testCase = (caseId: unknown): TestCase | null => TEST_CASES.find((c) => c.caseId === caseId) ?? null;
