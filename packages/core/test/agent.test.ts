import { describe, expect, it } from 'vitest';
import { canonical, checkNumbers, numbersIn, type NumberSource } from '../src/agent/numbers';
import {
  checkExplanation,
  checkExplanationText,
  explanationSources,
  explanationStepsQuery,
  insertStepStatement,
  latestExplanationQuery,
  MAX_EXPLANATION,
  parseExplanation,
  parseStep,
  parseSteps,
  sqlTimeMinus,
  stepNumbers,
  type AgentStep,
  type NewStep,
  type StepFigure,
} from '../src/sql/agent';

const values = (text: string) => numbersIn(text).map((n) => n.raw);
const src = (value: string, rounding = true): NumberSource<string> => {
  const n = numbersIn(value)[0]!;
  return { value: canonical(n.raw), rounding, unit: n.unit, ref: value };
};
const unchecked = (text: string, returned: string[], rounding = true) => checkNumbers(text, returned.map((v) => src(v, rounding))).unchecked;

describe('numbersIn: what counts as a figure', () => {
  it('reads percentages, points, counts, decimals and signs', () => {
    expect(values('CDR at 12 months rose from 18.17% to 27.75%, +9.58 points, across 1,234 loans; lift 1.27, z-score -3.4.')).toEqual([
      '12',
      '18.17',
      '27.75',
      '9.58',
      '1,234',
      '1.27',
      '-3.4',
    ]);
  });

  it('writes each canonically, without the sign', () => {
    expect(numbersIn('-9.580 and 1,080.500 and 007 and -0').map((n) => n.value)).toEqual(['9.58', '1080.5', '7', '0']);
  });

  it('leaves out dates, times, years and quarters used as names', () => {
    expect(values('Saved Dec 2, 2026 at 3:14 PM (2026-12-02T03:14:00Z), 2 Dec 2026 and Dec 2026.')).toEqual([]);
    expect(values('The 2024 cohort against 2023; 2024 Q3, Q3 2024 and 2024Q3.')).toEqual([]);
  });

  it('leaves out policy versions, Jira keys, exception numbers, ids and links', () => {
    expect(values('Booked under UL-v3 (v2 before), version 3; tickets LEO-396 and RISK-340, exceptions CRX-2024-00012.')).toEqual([]);
    expect(values('Finding dd4e5ecf-1234-4abc-8def-0123456789ab, run 5c19ab..., https://x.atlassian.net/jira/apps/1/2/findings/9')).toEqual([]);
  });

  it('leaves out list markers, ordinals, steps and codes', () => {
    expect(values('1. The segment\n2) Its policy\n- the 2nd step, step 2, steps 1 and 2, A1, Q3, COVID-19')).toEqual([]);
  });

  it('keeps units written onto a number, and "12-month"', () => {
    expect(values('2.4x the rate, 9.6pp, 25bps, a 12-month CDR')).toEqual(['2.4', '9.6', '25', '12']);
  });

  it('reads both ends of a range, each in the unit written after it', () => {
    expect(numbersIn('between 4.1-5.2% and 3–4 points').map((n) => [n.raw, n.unit])).toEqual([
      ['4.1', '%'],
      ['5.2', '%'],
      ['3', 'pp'],
      ['4', 'pp'],
    ]);
    expect(values('the 2023-2024 cohorts, 12/02/2026 and 2-12-2026')).toEqual([]);
  });

  it('reads a figure with a magnitude at its full size, and other units as written', () => {
    expect(numbersIn('$1.2m of exposure, 5k loans, 3bn, 12mo').map((n) => n.value)).toEqual(['1200000', '5000', '3000000000', '12']);
    expect(checkNumbers('5k loans', [src('5,000')]).unchecked).toEqual([]);
    expect(checkNumbers('1.2m', [src('1,234,567')]).unchecked).toEqual(['1.2']);
  });

  it('reads a year as a count when a count follows it', () => {
    expect(values('2050 loans and 2030 borrowers, but the 2024 loans and 2024 cohort')).toEqual(['2050', '2030']);
    // Run 2 of the agent test set, Q03: a year after "all", "these" or "those" is a name too.
    expect(values('In contrast, all 2023 loans in this segment (169 loans), these 2024 loans and those 2022 loans')).toEqual(['169']);
  });

  it('reads a list written with commas as its parts', () => {
    expect(values('months 3,6,12')).toEqual(['3', '6', '12']);
  });

  it('marks which may be a rounding: decimals, percentages and points', () => {
    const r = numbersIn('28% and 10 points and 9.6 and 11 loans and 61 percent').map((n) => [n.raw, n.rounds]);
    expect(r).toEqual([
      ['28', true],
      ['10', true],
      ['9.6', true],
      ['11', false],
      ['61', true],
    ]);
  });
});

describe('checkNumbers', () => {
  it("checks the plan's examples", () => {
    expect(unchecked('CDR at 12 months rose from 18.17% to 27.75%', ['18.17%', '27.75%', '12'])).toEqual([]);
    expect(unchecked('a rise of 9.6 points', ['9.58 points'])).toEqual([]);
    expect(unchecked('11 exception tickets under UL-v3', ['11'])).toEqual([]);
    expect(unchecked('about 40% of the rise', ['41.3%'])).toEqual(['40']);
    expect(unchecked('roughly 1,200 loans', ['1,234'])).toEqual(['1,200']);
  });

  it('allows a rounding to fewer decimals only, and only the right one', () => {
    expect(unchecked('27.8% and 28%', ['27.75%'])).toEqual([]);
    expect(unchecked('27.7%', ['27.75%'])).toEqual(['27.7']);
    expect(unchecked('27.750%', ['27.75%'])).toEqual([]);
    expect(unchecked('27.751%', ['27.75%'])).toEqual(['27.751']);
    expect(unchecked('9.58 points, rounded up to 10 points', ['9.58 points'])).toEqual([]);
  });

  it('rounds only within one unit', () => {
    expect(unchecked('6%', ['5.81'])).toEqual(['6']);
    expect(unchecked('a lift of 2.4', ['2.41'])).toEqual([]);
    expect(unchecked('9.6 points', ['9.58%'])).toEqual(['9.6']);
    expect(unchecked('9.58%', ['9.58 points'])).toEqual([]);
  });

  it('never rounds to a count, and never rounds a raw detail', () => {
    expect(unchecked('28 loans', ['27.75'])).toEqual(['28']);
    expect(unchecked('28%', ['27.75%'], false)).toEqual(['28']);
    expect(unchecked('27.75%', ['27.75'], false)).toEqual([]);
  });

  it('ignores commas and signs', () => {
    expect(unchecked('-9.58 and 1234 loans', ['+9.58 points', '1,234'])).toEqual([]);
  });

  it('cuts the text at each figure, says what each matched, and lists each unmatched one once', () => {
    const r = checkNumbers('Up 9.6 points; 40% then 40% again.', [src('9.58 points')]);
    expect(r.segments).toEqual([
      { text: 'Up ' },
      { text: '9.6', number: { raw: '9.6', ref: '9.58 points' } },
      { text: ' points; ' },
      { text: '40', number: { raw: '40' } },
      { text: '% then ' },
      { text: '40', number: { raw: '40' } },
      { text: '% again.' },
    ]);
    expect(r.checked).toEqual([{ raw: '9.6', ref: '9.58 points' }]);
    expect(r.unchecked).toEqual(['40']);
    expect(r.segments.map((s) => s.text).join('')).toBe('Up 9.6 points; 40% then 40% again.');
  });

  it('handles a text with no figures, or none at all', () => {
    expect(checkNumbers('', [])).toEqual({ segments: [], checked: [], unchecked: [] });
    expect(checkNumbers('UL-v3 in the 2024 cohort.', []).segments).toEqual([{ text: 'UL-v3 in the 2024 cohort.' }]);
  });

  it('prefers an exact match over a rounding, and the first source given', () => {
    expect(checkNumbers('9.6', [src('9.58'), src('9.6')]).checked[0]!.ref).toBe('9.6');
    expect(checkNumbers('28%', [src('27.75%'), src('28.04%')]).checked[0]!.ref).toBe('27.75%');
  });
});

const figure = (name: string, value: string, about = '2024', source = 'cohort_default_agg'): StepFigure => ({ name, value, about, source });
const FINDING = 'dd4e5ecf-1234-4abc-8def-0123456789ab';
const STEP = '0b6f2a6e-9a3c-4d8e-8f00-aaaaaaaaaaaa';

describe('stepNumbers', () => {
  it("reads the figures' values, names and about, the summary and the details, once each", () => {
    const n = stepNumbers({
      summary: 'The 2024 cohort defaults faster: 27.75% at 12 months.',
      figures: [figure('CDR at 12 months', '27.75%'), figure('Loans observed for 12 months', '1,234', 'DTI 40% to 45%, 2024')],
      items: [{ loans: 1234, drafts: [{ title: 'Cap DTI at 45%' }], pageIds: ['98305'], findingId: '77', key: '5' }, 'UL-v3'],
    });
    expect(n).toEqual([
      { value: '27.75', in: 'FIGURE', figure: 0, unit: '%' },
      { value: '12', in: 'FIGURE', figure: 0 },
      { value: '1234', in: 'FIGURE', figure: 1 },
      { value: '12', in: 'FIGURE', figure: 1 },
      { value: '40', in: 'FIGURE', figure: 1, unit: '%' },
      { value: '45', in: 'FIGURE', figure: 1, unit: '%' },
      { value: '27.75', in: 'SUMMARY', unit: '%' },
      { value: '12', in: 'SUMMARY' },
      { value: '1234', in: 'DETAILS' },
      { value: '45', in: 'DETAILS', unit: '%' },
    ]);
  });
});

const newStep = (over: Partial<NewStep> = {}): NewStep => ({
  stepId: STEP,
  accountId: '712020:abc-def',
  actionKey: 'explain-cdr-change',
  findingId: FINDING,
  outcome: 'READY',
  figures: [figure('CDR at 12 months', '27.75%')],
  numbers: [{ value: '27.75', in: 'FIGURE', figure: 0 }],
  explanation: null,
  createdAt: '2026-12-02 03:10:00',
  ...over,
});

describe('agent_step statements', () => {
  it('inserts a step with bound parameters, its figures and numbers as JSON', () => {
    const s = insertStepStatement(newStep());
    expect(s.query).toMatch(/^INSERT INTO agent_step \(step_id, account_id, action_key, finding_id, outcome, figures_json, numbers_json, explanation, created_at\)/);
    expect(s.params).toEqual([
      STEP,
      '712020:abc-def',
      'explain-cdr-change',
      FINDING,
      'READY',
      JSON.stringify([figure('CDR at 12 months', '27.75%')]),
      JSON.stringify([{ value: '27.75', in: 'FIGURE', figure: 0 }]),
      null,
      '2026-12-02 03:10:00',
    ]);
  });

  it('refuses what the table must not hold', () => {
    expect(() => insertStepStatement(newStep({ stepId: 'x' }))).toThrow('step id');
    expect(() => insertStepStatement(newStep({ accountId: "a' OR 1=1" }))).toThrow('account');
    expect(() => insertStepStatement(newStep({ actionKey: 'DROP TABLE' }))).toThrow('action key');
    expect(() => insertStepStatement(newStep({ findingId: 'nope' }))).toThrow('finding');
    expect(() => insertStepStatement(newStep({ outcome: 'ok; --' }))).toThrow('outcome');
    expect(() => insertStepStatement(newStep({ createdAt: 'now' }))).toThrow('time');
    expect(() => insertStepStatement(newStep({ explanation: 'Text' }))).toThrow('Only a save-explanation');
    expect(() => insertStepStatement(newStep({ actionKey: 'save-explanation' }))).toThrow('Only a save-explanation');
    expect(() => insertStepStatement(newStep({ actionKey: 'save-explanation', findingId: null, explanation: 'Text' }))).toThrow('needs its finding');
    expect(() => insertStepStatement(newStep({ actionKey: 'save-explanation', explanation: '  untidy ' }))).toThrow('not tidied');
  });

  it('keeps at most the cap of figures, and no number that points past them', () => {
    const figures = Array.from({ length: 1_005 }, (_, i) => figure(`F${i}`, `${i}%`));
    const numbers = [{ value: '1', in: 'FIGURE' as const, figure: 1_002 }, { value: '2', in: 'FIGURE' as const, figure: 2 }];
    const s = insertStepStatement(newStep({ figures, numbers }));
    expect(JSON.parse(s.params[5] as string)).toHaveLength(1_000);
    expect(JSON.parse(s.params[6] as string)).toEqual([{ value: '2', in: 'FIGURE', figure: 2 }]);
  });

  it('reads the newest explanation and the steps it may draw on', () => {
    expect(latestExplanationQuery(FINDING).params).toEqual([FINDING, 'save-explanation']);
    expect(latestExplanationQuery(FINDING).query).toMatch(/ORDER BY created_at DESC, step_id LIMIT 2$/);
    const q = explanationStepsQuery({ findingId: FINDING, accountId: '712020:abc-def', savedAt: '2026-12-02 03:14:00' });
    expect(q.params).toEqual([FINDING, '2026-12-02 03:14:00', 'save-explanation', '712020:abc-def', '2026-12-02 01:14:00', '2026-12-02 03:14:00', 'get-cohort-curves', 'get-portfolio-overview']);
    expect(q.query).toMatch(/LIMIT 101$/);
    expect(() => latestExplanationQuery("x' OR 1=1")).toThrow();
    expect(() => explanationStepsQuery({ findingId: FINDING, accountId: 'a b', savedAt: '2026-12-02 03:14:00' })).toThrow();
  });

  it('takes 2 hours off a time across midnight', () => {
    expect(sqlTimeMinus('2026-12-02 01:00:00', 2 * 3600_000)).toBe('2026-12-01 23:00:00');
    expect(() => sqlTimeMinus('2026-12-02', 1)).toThrow();
  });

  it('parses rows back, and refuses a row that is not what the table promises', () => {
    const row = {
      step_id: STEP,
      account_id: 'a',
      action_key: 'explain-cdr-change',
      finding_id: FINDING,
      outcome: 'READY',
      figures_json: JSON.stringify([figure('CDR at 12 months', '27.75%')]),
      numbers_json: JSON.stringify([{ value: '27.75', in: 'FIGURE', figure: 0 }, { value: '11', in: 'SUMMARY' }]),
      created_at: '2026-12-02T03:10:00.000Z',
    };
    expect(parseStep(row)).toEqual({
      stepId: STEP,
      accountId: 'a',
      actionKey: 'explain-cdr-change',
      findingId: FINDING,
      outcome: 'READY',
      figures: [figure('CDR at 12 months', '27.75%')],
      numbers: [{ value: '27.75', in: 'FIGURE', figure: 0 }, { value: '11', in: 'SUMMARY' }],
      createdAt: '2026-12-02 03:10:00',
    });
    expect(() => parseStep({ ...row, numbers_json: JSON.stringify([{ value: '27.75', in: 'FIGURE', figure: 3 }]) })).toThrow('lacks');
    expect(() => parseStep({ ...row, numbers_json: JSON.stringify([{ value: '1,234', in: 'SUMMARY' }]) })).toThrow('canonically');
    expect(() => parseStep({ ...row, numbers_json: JSON.stringify([{ value: '1', in: 'ELSEWHERE' }]) })).toThrow('nowhere');
    expect(() => parseStep({ ...row, numbers_json: JSON.stringify([{ value: '1', in: 'SUMMARY', unit: 'kg' }]) })).toThrow('unknown unit');
    expect(parseStep({ ...row, numbers_json: JSON.stringify([{ value: '1', in: 'SUMMARY', unit: 'pp' }]) }).numbers).toEqual([{ value: '1', in: 'SUMMARY', unit: 'pp' }]);
    expect(() => parseStep({ ...row, figures_json: JSON.stringify([{ name: 'x' }]) })).toThrow('four texts');
    expect(parseSteps(Array.from({ length: 101 }, () => row))).toMatchObject({ more: true });
    expect(parseSteps([row]).steps).toHaveLength(1);
    expect(parseExplanation({ step_id: STEP, account_id: 'a', finding_id: FINDING, explanation: 'Text', created_at: '2026-12-02 03:14:00' })).toEqual({
      stepId: STEP,
      findingId: FINDING,
      accountId: 'a',
      text: 'Text',
      savedAt: '2026-12-02 03:14:00',
    });
    expect(() => parseExplanation({ step_id: STEP, account_id: 'a', finding_id: FINDING, explanation: null, created_at: '' })).toThrow();
  });
});

describe('checkExplanationText', () => {
  it('tidies the text', () => {
    expect(checkExplanationText('  "The 2024 cohort\r\n\r\n\r\nrose."  ')).toBe('The 2024 cohort\n\nrose.');
    expect(checkExplanationText('```text\nThe rise.\n```')).toBe('The rise.');
    expect(checkExplanationText('`The rise.`')).toBe('The rise.');
    expect(checkExplanationText('“The rise.”')).toBe('The rise.');
    expect(checkExplanationText('**The rise.**')).toBe('The rise.');
    expect(checkExplanationText('a\u0007b   \nc')).toBe('ab\nc');
  });

  it('keeps quotes that are not round the whole text', () => {
    expect(checkExplanationText('"Cap DTI" and "Check income"')).toBe('"Cap DTI" and "Check income"');
    expect(checkExplanationText('**Rise** and **fall**')).toBe('**Rise** and **fall**');
  });

  it('refuses what is not text, empty or too long', () => {
    expect(checkExplanationText(3)).toEqual({ error: 'Give the explanation as text.' });
    expect(checkExplanationText(' "" ')).toEqual({ error: 'The explanation is empty.' });
    expect(checkExplanationText('x'.repeat(MAX_EXPLANATION))).toBe('x'.repeat(MAX_EXPLANATION));
    expect(checkExplanationText('x'.repeat(MAX_EXPLANATION + 1))).toEqual({ error: 'Keep the explanation to 4,000 characters; this one has 4,001.' });
  });
});

describe('checkExplanation', () => {
  const step = (over: Partial<AgentStep>): AgentStep => ({
    stepId: STEP,
    accountId: 'a',
    actionKey: 'explain-cdr-change',
    findingId: FINDING,
    outcome: 'READY',
    figures: [],
    numbers: [],
    createdAt: '2026-12-02 03:10:00',
    ...over,
  });

  it('points a number at the figure it matched before the summary or details', () => {
    const steps = [
      step({ stepId: 's1', numbers: [{ value: '11', in: 'DETAILS' }, { value: '11', in: 'SUMMARY' }] }),
      step({ stepId: 's2', actionKey: 'find-policy-context', figures: [figure('Exception tickets found', '11', 'Jira, searched as you', 'Jira search')], numbers: [{ value: '11', in: 'FIGURE', figure: 0 }] }),
    ];
    const r = checkExplanation('11 tickets.', steps);
    expect(r.checked[0]!.ref).toEqual({
      stepId: 's2',
      actionKey: 'find-policy-context',
      at: '2026-12-02 03:10:00',
      in: 'FIGURE',
      figure: figure('Exception tickets found', '11', 'Jira, searched as you', 'Jira search'),
    });
    expect(explanationSources(steps).map((s) => [s.ref.in, s.rounding])).toEqual([
      ['FIGURE', true],
      ['SUMMARY', true],
      ['DETAILS', false],
    ]);
  });
});
