/**
 * The agent's steps (`agent_step`, Phase 4, task 3): one row per call of a Credenza agent action, with
 * the figures it returned and every number in its answer, and the explanation `save-explanation`
 * stored. The finding page checks the newest explanation's numbers against the steps it may draw on
 * (docs/architecture.md, "The checked explanation"). Statements with bound parameters, as in
 * `findings.ts`; the step's id is made by the app, because core makes no ids.
 */
import { canonical, checkNumbers, numbersIn, textsIn, type CheckedText, type NumberSource, type NumberUnit } from '../agent/numbers';
import { isFindingId } from './findings';
import { limitClause, type Statement } from './queries';

/** The action whose rows hold an explanation; its rows are never a source of numbers. */
export const SAVE_EXPLANATION = 'save-explanation';
/** The action whose answers belong to the book, not to one finding. */
export const CURVES_ACTION = 'get-cohort-curves';
/** Phase 7, task 10: the Portfolio overview's figures and emerging risk signals, about no finding, like the curves. */
export const OVERVIEW_ACTION = 'get-portfolio-overview';
/** How long before a save the same person's curves count: 2 hours. */
export const CURVES_WINDOW_MS = 2 * 60 * 60 * 1000;
/** The longest explanation the action takes. */
export const MAX_EXPLANATION = 4_000;
/** The most figures and numbers one step keeps; the curves return a few hundred. */
export const MAX_STEP_FIGURES = 1_000;
export const MAX_STEP_NUMBERS = 5_000;
/** The most steps one explanation is checked against; one row past it is read so the page can say so. */
export const MAX_STEPS_CHECKED = 100;

const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
const ACTION_KEY = /^[a-z]+(?:-[a-z]+){1,3}$/;
const OUTCOME = /^[A-Z_]{1,32}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const STEP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A figure as an action returned it: the same shape as the agent's `Figure`. */
export interface StepFigure {
  name: string;
  value: string;
  about: string;
  source: string;
}

/** Where in an answer a number was: a figure (by its index in the step's figures), the summary, or the details. */
export type StepNumberPlace = 'FIGURE' | 'SUMMARY' | 'DETAILS';

export interface StepNumber {
  /** Canonical, as `canonical` writes it. */
  value: string;
  in: StepNumberPlace;
  figure?: number;
  /** The unit it was written in, when it had one: a rounding counts only in the same unit. */
  unit?: Exclude<NumberUnit, ''>;
}

const STEP_UNITS: readonly string[] = ['%', 'pp', 'bps', 'x'];

/** What `stepNumbers` reads from an answer. Text quoted from Jira or Confluence is left out: a person wrote it. */
export interface StepAnswer {
  summary: string;
  figures: readonly StepFigure[];
  items: readonly unknown[];
}

/**
 * Every number in an answer, each once per place: the figures' values, names and what they are about
 * (so `CDR at 12 months` returns 12), the summary, and the details.
 */
export function stepNumbers(answer: StepAnswer): StepNumber[] {
  const out: StepNumber[] = [];
  const seen = new Set<string>();
  const add = ({ value, unit }: { value: string; unit: NumberUnit }, place: StepNumberPlace, figure?: number) => {
    const key = `${place}:${figure ?? ''}:${value}:${unit}`;
    if (seen.has(key) || out.length >= MAX_STEP_NUMBERS) return;
    seen.add(key);
    const n: StepNumber = { value, in: place };
    if (figure !== undefined) n.figure = figure;
    if (unit !== '') n.unit = unit;
    out.push(n);
  };
  answer.figures.slice(0, MAX_STEP_FIGURES).forEach((f, i) => {
    for (const text of [f.value, f.name, f.about]) for (const n of numbersIn(text)) add(n, 'FIGURE', i);
  });
  for (const n of numbersIn(answer.summary)) add(n, 'SUMMARY');
  for (const text of textsIn(answer.items)) for (const n of numbersIn(text)) add(n, 'DETAILS');
  return out;
}

export interface NewStep {
  stepId: string;
  accountId: string;
  actionKey: string;
  findingId: string | null;
  outcome: string;
  figures: readonly StepFigure[];
  numbers: readonly StepNumber[];
  /** Only on a `save-explanation` step. */
  explanation: string | null;
  /** UTC, `YYYY-MM-DD HH:MM:SS`. */
  createdAt: string;
}

const COLUMNS = ['step_id', 'account_id', 'action_key', 'finding_id', 'outcome', 'figures_json', 'numbers_json', 'created_at'] as const;

function checked(step: NewStep): NewStep {
  if (!STEP_ID.test(step.stepId)) throw new Error('Invalid step id');
  if (!ACCOUNT_ID.test(step.accountId)) throw new Error('Invalid account id');
  if (!ACTION_KEY.test(step.actionKey) || step.actionKey.length > 32) throw new Error(`Invalid action key "${step.actionKey}"`);
  if (step.findingId !== null && !isFindingId(step.findingId)) throw new Error('Invalid finding id');
  if (!OUTCOME.test(step.outcome)) throw new Error(`Invalid outcome "${step.outcome}"`);
  if (!DATETIME.test(step.createdAt)) throw new Error(`Invalid time "${step.createdAt}"`);
  if ((step.explanation !== null) !== (step.actionKey === SAVE_EXPLANATION)) throw new Error('Only a save-explanation step holds an explanation');
  if (step.explanation !== null) {
    if (step.findingId === null) throw new Error('An explanation needs its finding');
    const tidy = checkExplanationText(step.explanation);
    if (typeof tidy !== 'string' || tidy !== step.explanation) throw new Error('The explanation is not tidied');
  }
  return step;
}

/** One step, as a new row. Each call is its own row, so nothing is overwritten. */
export function insertStepStatement(input: NewStep): Statement {
  const s = checked(input);
  const figures = s.figures.slice(0, MAX_STEP_FIGURES).map(({ name, value, about, source }) => ({ name, value, about, source }));
  const numbers = s.numbers.slice(0, MAX_STEP_NUMBERS).filter((n) => n.in !== 'FIGURE' || (n.figure !== undefined && n.figure < figures.length));
  return {
    query: `INSERT INTO agent_step (step_id, account_id, action_key, finding_id, outcome, figures_json, numbers_json, explanation, created_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [s.stepId, s.accountId, s.actionKey, s.findingId, s.outcome, JSON.stringify(figures), JSON.stringify(numbers), s.explanation, s.createdAt],
  };
}

/** Quotes or code marks wrapped round the whole text, as a model may send it. */
const WRAPS: readonly (readonly [string, string])[] = [['```', '```'], ['`', '`'], ['"', '"'], ['\u201C', '\u201D'], ["'", "'"], ['**', '**']];

function unwrap(text: string): string {
  for (const [open, close] of WRAPS) {
    if (text.length < open.length + close.length || !text.startsWith(open) || !text.endsWith(close)) continue;
    let inner = text.slice(open.length, text.length - close.length);
    // "One" and "two" is two quotes, not one wrapped round the whole.
    if (inner.includes(open) || inner.includes(close)) continue;
    if (open === '```') inner = inner.replace(/^[a-z]*\n/, '');
    return unwrap(inner.trim());
  }
  return text;
}

/**
 * The agent's text tidied, or what is wrong with it: control characters dropped, quotes or code marks
 * wrapped round the whole text taken off, spaces at line ends and runs of blank lines removed, trimmed.
 */
export function checkExplanationText(text: unknown): string | { error: string } {
  if (typeof text !== 'string') return { error: 'Give the explanation as text.' };
  // eslint-disable-next-line no-control-regex
  const controls = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
  const t0 = text
    .replace(/\r\n?/g, '\n')
    .replace(controls, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const t = unwrap(t0);
  if (t === '') return { error: 'The explanation is empty.' };
  if (t.length > MAX_EXPLANATION) return { error: `Keep the explanation to ${MAX_EXPLANATION.toLocaleString('en-US')} characters; this one has ${t.length.toLocaleString('en-US')}.` };
  return t;
}

/** A saved explanation. */
export interface SavedExplanation {
  stepId: string;
  findingId: string;
  /** Who asked the agent to save it. */
  accountId: string;
  text: string;
  /** UTC, `YYYY-MM-DD HH:MM:SS`. */
  savedAt: string;
}

/**
 * A finding's newest explanation. Two saves in the same second are ordered by their ids; each needs the
 * person to confirm it in Rovo first, so that is not a case a person meets.
 */
export function latestExplanationQuery(findingId: string): Statement {
  if (!isFindingId(findingId)) throw new Error('Invalid finding id');
  return {
    query: `SELECT step_id, account_id, finding_id, explanation, created_at FROM agent_step
WHERE finding_id = ? AND action_key = ? AND explanation IS NOT NULL
ORDER BY created_at DESC, step_id ${limitClause(1)}`,
    params: [findingId, SAVE_EXPLANATION],
  };
}

export interface ExplanationRow {
  step_id: string;
  account_id: string;
  finding_id: string;
  explanation: string | null;
  created_at: string;
}

const sqlTime = (value: unknown) => String(value).replace('T', ' ').slice(0, 19);

export function parseExplanation(row: ExplanationRow): SavedExplanation {
  if (typeof row.explanation !== 'string' || row.explanation === '') throw new Error('The explanation row holds no text');
  return { stepId: String(row.step_id), findingId: String(row.finding_id), accountId: String(row.account_id), text: row.explanation, savedAt: sqlTime(row.created_at) };
}

/** `YYYY-MM-DD HH:MM:SS` minus some milliseconds, still UTC. Date arithmetic only: no clock is read. */
export function sqlTimeMinus(at: string, ms: number): string {
  if (!DATETIME.test(at)) throw new Error(`Invalid time "${at}"`);
  return new Date(Date.parse(`${at.replace(' ', 'T')}Z`) - ms).toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * The steps an explanation of a finding may draw on: every step about the finding made by the time it
 * was saved, by anyone, and the person's own curves and portfolio overviews in the 2 hours before the save. Never a
 * `save-explanation` step, whose verdict names the numbers that didn't match. Newest first, one row past
 * the cap. Steps made after the save never count, so the page always checks against what the agent
 * could have read, and agrees with the verdict the action gave.
 */
export function explanationStepsQuery(explanation: Pick<SavedExplanation, 'findingId' | 'accountId' | 'savedAt'>): Statement {
  if (!isFindingId(explanation.findingId)) throw new Error('Invalid finding id');
  if (!ACCOUNT_ID.test(explanation.accountId)) throw new Error('Invalid account id');
  const from = sqlTimeMinus(explanation.savedAt, CURVES_WINDOW_MS);
  return {
    // Two selects, each on its own index, rather than one with OR, which TiDB answers by reading every
    // step without a finding.
    query: `SELECT ${COLUMNS.join(', ')} FROM agent_step WHERE finding_id = ? AND created_at <= ? AND action_key <> ?
UNION ALL
SELECT ${COLUMNS.join(', ')} FROM agent_step WHERE account_id = ? AND created_at >= ? AND created_at <= ? AND finding_id IS NULL AND action_key IN (?, ?)
ORDER BY created_at DESC, step_id ${limitClause(MAX_STEPS_CHECKED)}`,
    params: [explanation.findingId, explanation.savedAt, SAVE_EXPLANATION, explanation.accountId, from, explanation.savedAt, CURVES_ACTION, OVERVIEW_ACTION],
  };
}

/** A step as read back, for the check. */
export interface AgentStep {
  stepId: string;
  accountId: string;
  actionKey: string;
  findingId: string | null;
  outcome: string;
  figures: StepFigure[];
  numbers: StepNumber[];
  createdAt: string;
}

export interface StepRow {
  step_id: string;
  account_id: string;
  action_key: string;
  finding_id: string | null;
  outcome: string;
  figures_json: string;
  numbers_json: string;
  created_at: string;
}

const isText = (v: unknown): v is string => typeof v === 'string';

function parseFigures(text: string): StepFigure[] {
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value)) throw new Error('figures_json is not a list');
  return value.map((f: unknown) => {
    const o = f as Record<string, unknown> | null;
    if (!o || !isText(o.name) || !isText(o.value) || !isText(o.about) || !isText(o.source)) throw new Error('figures_json holds a figure without its four texts');
    return { name: o.name, value: o.value, about: o.about, source: o.source };
  });
}

function parseNumbers(text: string, figures: number): StepNumber[] {
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value)) throw new Error('numbers_json is not a list');
  return value.map((n: unknown) => {
    const o = n as Record<string, unknown> | null;
    if (!o || !isText(o.value) || canonical(o.value) !== o.value) throw new Error('numbers_json holds a number not written canonically');
    if (o.unit !== undefined && (!isText(o.unit) || !STEP_UNITS.includes(o.unit))) throw new Error('numbers_json holds a number in an unknown unit');
    const unit = o.unit === undefined ? {} : { unit: o.unit as Exclude<NumberUnit, ''> };
    if (o.in === 'FIGURE') {
      if (typeof o.figure !== 'number' || !Number.isInteger(o.figure) || o.figure < 0 || o.figure >= figures) throw new Error('numbers_json names a figure the step lacks');
      return { value: o.value, in: 'FIGURE', figure: o.figure, ...unit };
    }
    if (o.in !== 'SUMMARY' && o.in !== 'DETAILS') throw new Error('numbers_json holds a number from nowhere');
    return { value: o.value, in: o.in, ...unit };
  });
}

/** A stored row, checked. A row that doesn't hold what the table promises is refused, not guessed at. */
export function parseStep(row: StepRow): AgentStep {
  const figures = parseFigures(String(row.figures_json));
  return {
    stepId: String(row.step_id),
    accountId: String(row.account_id),
    actionKey: String(row.action_key),
    findingId: row.finding_id === null ? null : String(row.finding_id),
    outcome: String(row.outcome),
    figures,
    numbers: parseNumbers(String(row.numbers_json), figures.length),
    createdAt: sqlTime(row.created_at),
  };
}

/** `explanationStepsQuery`'s rows: at most the cap, and whether there were more. */
export function parseSteps(rows: readonly StepRow[]): { steps: AgentStep[]; more: boolean } {
  return { steps: rows.slice(0, MAX_STEPS_CHECKED).map(parseStep), more: rows.length > MAX_STEPS_CHECKED };
}

/** Where a checked number came from: the step, and the figure it matched or the part of the answer. */
export interface NumberOrigin {
  stepId: string;
  actionKey: string;
  /** When the action answered, UTC. */
  at: string;
  in: StepNumberPlace;
  figure?: StepFigure;
}

/**
 * Every number the steps returned, in the order a match prefers: the figures first (a number then
 * points to a named figure), then the summaries, then the details; within each, the newest step first.
 * A figure's or a summary's number may be rounded; a detail's must be exact.
 */
export function explanationSources(steps: readonly AgentStep[]): NumberSource<NumberOrigin>[] {
  const order: StepNumberPlace[] = ['FIGURE', 'SUMMARY', 'DETAILS'];
  const out: NumberSource<NumberOrigin>[] = [];
  for (const place of order) {
    for (const s of steps) {
      for (const n of s.numbers) {
        if (n.in !== place) continue;
        const origin: NumberOrigin = { stepId: s.stepId, actionKey: s.actionKey, at: s.createdAt, in: n.in };
        if (n.in === 'FIGURE' && n.figure !== undefined && s.figures[n.figure]) origin.figure = s.figures[n.figure];
        out.push({ value: n.value, rounding: place !== 'DETAILS', unit: n.unit ?? '', ref: origin });
      }
    }
  }
  return out;
}

/** The explanation cut at its numbers, each matched against what the steps returned. */
export function checkExplanation(text: string, steps: readonly AgentStep[]): CheckedText<NumberOrigin> {
  return checkNumbers(text, explanationSources(steps));
}

/** The most steps one test-set run is scored against; one row past it is read so the score can say so. */
export const MAX_TEST_STEPS = 50;

/**
 * One person's steps from a time until another, oldest first, for scoring an agent test-set question
 * (Phase 4, task 5): the calls the agent made for that person after "Ask in Rovo" was pressed and before
 * the next question was asked. On `idx_step_account`; one row past the cap. Every step counts,
 * `save-explanation`'s too, since a case can forbid a save.
 */
export function accountStepsBetweenQuery(accountId: string, from: string, to: string): Statement {
  if (!ACCOUNT_ID.test(accountId)) throw new Error('Invalid account id');
  for (const at of [from, to]) if (!DATETIME.test(at)) throw new Error(`Invalid time "${at}"`);
  return {
    query: `SELECT ${COLUMNS.join(', ')} FROM agent_step WHERE account_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at, step_id ${limitClause(MAX_TEST_STEPS)}`,
    params: [accountId, from, to],
  };
}

/** `accountStepsBetweenQuery`'s rows: at most the cap, and whether there were more. */
export function parseTestSteps(rows: readonly StepRow[]): { steps: AgentStep[]; more: boolean } {
  return { steps: rows.slice(0, MAX_TEST_STEPS).map(parseStep), more: rows.length > MAX_TEST_STEPS };
}
