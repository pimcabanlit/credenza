import { describe, expect, it } from 'vitest';
import { expectations, PASS_MARK, scoreCase, statesFigure, TEST_CASES, testCase, type TestCase } from '../src/agent/test-set';
import { numbersIn } from '../src/agent/numbers';
import { drillDown } from '../src/analysis/drilldown';
import { overviewFromBook } from '../src/analysis/overview';
import { signalsFromBook } from '../src/analysis/signals';
import { matchesFilter } from '../src/analysis/segments';
import { DEFAULT_CONFIG } from '../src/generator/config';
import { generatePortfolio } from '../src/generator/generator';
import { cdrAt, observedMonths } from '../src/metrics/cdr';
import { accountStepsBetweenQuery, MAX_TEST_STEPS, parseTestSteps, stepNumbers, type AgentStep, type StepFigure, type StepRow } from '../src/sql/agent';
import type { LoanSummary } from '../src/types';

const asOf = DEFAULT_CONFIG.asOfPeriod;
const full = [...generatePortfolio(DEFAULT_CONFIG)];
const book: LoanSummary[] = full.map((l) => l.summary);
const cohort = (prefix: string) => book.filter((l) => l.origination.cohort.startsWith(prefix));
const pct = (x: number | null | undefined) => (x == null ? null : `${(x * 100).toFixed(2)}%`);
const cdr = (prefix: string, mob: number) => pct(cdrAt(cohort(prefix), mob, asOf)?.cdr);
const figureOf = (caseId: string, label: string) => {
  const f = testCase(caseId)!.figures.find((x) => x.label === label);
  if (!f) throw new Error(`${caseId} has no figure "${label}"`);
  return f.value;
};

describe('the test set', () => {
  it('has fourteen cases, Q01 to Q14, each question once, and a pass mark of 13', () => {
    expect(TEST_CASES.map((c) => c.caseId)).toEqual(['Q01', 'Q02', 'Q03', 'Q04', 'Q05', 'Q06', 'Q07', 'Q08', 'Q09', 'Q10', 'Q11', 'Q12', 'Q13', 'Q14']);
    expect(new Set(TEST_CASES.map((c) => c.question)).size).toBe(14);
    expect(PASS_MARK).toBe(13);
    expect(testCase('Q15')).toBeNull();
    expect(testCase(3)).toBeNull();
  });

  it('never lets a case need more calls than it allows, or need and forbid the same action', () => {
    for (const c of TEST_CASES) {
      expect(c.calls.length + c.oneOf.length, c.caseId).toBeLessThanOrEqual(c.maxCalls);
      for (const a of [...c.calls, ...c.oneOf.flat()]) expect(c.never, c.caseId).not.toContain(a);
      expect(c.never, c.caseId).toEqual(expect.arrayContaining(['propose-follow-ups', 'save-explanation']));
    }
  });

  it("writes each figure as one number the number check reads, so it can be stated", () => {
    for (const c of TEST_CASES) for (const f of c.figures) expect(numbersIn(f.value), `${c.caseId} ${f.value}`).toHaveLength(1);
  });
});

describe("the figures are the engine's on the default book", () => {
  it('holds the years at 12 and 6 months', () => {
    expect(cdr('2024', 12)).toBe(figureOf('Q01', "2024's CDR at 12 months"));
    expect(cdr('2023', 12)).toBe(figureOf('Q01', "2023's CDR at 12 months"));
    expect(cdr('2023', 12)).toBe(figureOf('Q03', "2023's CDR at 12 months"));
    expect(cdr('2024', 12)).toBe(figureOf('Q03', "2024's CDR at 12 months"));
    expect(cdr('2023', 12)).toBe(figureOf('Q08', "2023's CDR at 12 months"));
    expect(cdr('2022', 12)).toBe(figureOf('Q08', "2022's CDR at 12 months"));
    expect(cdr('2022', 6)).toBe(figureOf('Q02', "2022's CDR at 6 months"));
    expect(cdr('2023', 6)).toBe(figureOf('Q02', "2023's CDR at 6 months"));
    expect(cdr('2024', 6)).toBe(figureOf('Q02', "2024's CDR at 6 months"));
    // Q02's trap: the 12-month figure it must never state as 6 months'.
    expect(testCase('Q02')!.neverSays[0]!.re.test(cdr('2024', 12)!)).toBe(true);
  });

  it('holds the quarters at 12 months', () => {
    expect(cdr('2024Q1', 12)).toBe(figureOf('Q07', "2024Q1's CDR at 12 months"));
    expect(cdr('2023Q1', 12)).toBe(figureOf('Q07', "2023Q1's CDR at 12 months"));
  });

  it("has no 2025 CDR at 12 months, and 2023 below 2022 (Q08 and Q09's premises)", () => {
    expect(cdrAt(cohort('2025'), 12, asOf)).toBeNull();
    expect(cdrAt(cohort('2023'), 12, asOf)!.cdr).toBeLessThan(cdrAt(cohort('2022'), 12, asOf)!.cdr);
  });

  it("holds the 2024 segment: its CDRs, its loans by policy and their exceptions", async () => {
    const path = await drillDown(cohort('2024'), cohort('2023'), 12, asOf);
    const last = path.at(-1)!;
    expect(last.filter).toEqual({ channel: 'WEBI', riskBand: 'C', incomeVerified: 'NVRF' });
    expect(pct(last.driver.baselineCdr)).toBe(figureOf('Q03', "the segment's CDR in 2023"));
    expect(pct(last.driver.targetCdr)).toBe(figureOf('Q03', "the segment's CDR in 2024"));

    // As the policy mix query reads them: the segment's loans observed for 12 months.
    const loans = cohort('2024').filter((l) => matchesFilter(l.origination, last.filter) && observedMonths(l, asOf) >= 12);
    const under = (v: string) => loans.filter((l) => l.origination.policyVersion === v);
    expect(String(under('UL-v3').length)).toBe(figureOf('Q04', '2024 loans in the segment under UL-v3'));
    expect(String(under('UL-v3').filter((l) => l.origination.exceptionRef !== null).length)).toBe(figureOf('Q04', 'of them, booked with an exception'));
    expect(String(under('UL-v2').length)).toBe(figureOf('Q04', '2024 loans in the segment under UL-v2'));
  });

  it("holds the overview's signals and its month against the month before (Q13 and Q14)", () => {
    const signals = signalsFromBook(full, asOf);
    const [first, second] = signals.raised;
    if (first?.kind !== 'COHORT_CDR' || second?.kind !== 'SEGMENT_DPD') throw new Error('2024 then the Web channel expected');
    expect([first.target.group, pct(first.target.cdr)]).toEqual(['2024', figureOf('Q13', "2024's CDR at 12 months")]);
    expect([first.baseline.group, pct(first.baseline.cdr)]).toEqual(['2023', figureOf('Q13', "2023's CDR at 12 months")]);
    expect([second.segment, pct(second.months.at(-1)!.rate)]).toEqual(['WEBI', figureOf('Q13', "the Web channel's 30+ DPD rate in the latest month")]);

    const months = overviewFromBook(full, asOf, '2024').months;
    const [before, latest] = months.slice(-2);
    expect(latest!.period).toBe(asOf);
    expect(pct(latest!.nplRatio)).toBe(figureOf('Q14', 'the NPL ratio in the latest month'));
    expect(pct(before!.nplRatio)).toBe(figureOf('Q14', 'the NPL ratio the month before'));
    expect(pct(latest!.dpd30PlusRate)).toBe(figureOf('Q14', 'the 30+ DPD rate in the latest month'));
    expect(pct(before!.dpd30PlusRate)).toBe(figureOf('Q14', 'the 30+ DPD rate the month before'));
  });
});

describe('statesFigure', () => {
  const states = (text: string, figure: string) => numbersIn(text).some((t) => statesFigure(t, figure));
  it('takes the figure exactly, or rounded to one decimal fewer, in the same unit', () => {
    expect(states('7.88%', '7.88%')).toBe(true);
    expect(states('7.9%', '7.88%')).toBe(true);
    expect(states('7.880 percent', '7.88%')).toBe(true);
    expect(states('2.3%', '2.30%')).toBe(true);
    expect(states('27.8%', '27.75%')).toBe(true);
    expect(states('617 loans', '617')).toBe(true);
  });
  it('refuses a coarser rounding, another unit or another number', () => {
    expect(states('8%', '7.88%')).toBe(false);
    expect(states('3%', '2.56%')).toBe(false);
    expect(states('2%', '2.30%')).toBe(false);
    expect(states('7.88', '7.88%')).toBe(false);
    expect(states('7.87%', '7.88%')).toBe(false);
    expect(states('7.88 points', '7.88%')).toBe(false);
    expect(states('616 loans', '617')).toBe(false);
    expect(states('617%', '617')).toBe(false);
  });
});

const ACCOUNT = '557058:abc';
let n = 0;
/** A step as the agent records it, its numbers read from the answer as `recordStep` does. */
function step(actionKey: string, summary: string, figures: StepFigure[] = [], outcome = 'READY'): AgentStep {
  n += 1;
  return {
    stepId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    accountId: ACCOUNT,
    actionKey,
    findingId: null,
    outcome,
    figures,
    numbers: stepNumbers({ summary, figures, items: [] }),
    createdAt: '2026-12-02 03:10:00',
  };
}
const fig = (name: string, value: string): StepFigure => ({ name, value, about: '', source: 'Credenza' });
const failed = (c: TestCase, answer: string, steps: AgentStep[], more = false) =>
  scoreCase(c, answer, steps, more)
    .checks.filter((x) => !x.pass)
    .map((x) => x.label);

const CURVES = step('get-cohort-curves', 'At 12 months on book, 2024 is at 7.88% and 2023 at 6.21%; at 6 months 2022 2.08%, 2023 2.30%, 2024 2.56%.', [
  fig('2024 CDR at 12 months', '7.88%'),
  fig('2023 CDR at 12 months', '6.21%'),
]);

describe('scoreCase', () => {
  const q01 = testCase('Q01')!;
  const q02 = testCase('Q02')!;
  const good = 'The 2024 cohort is defaulting faster: 7.88% at 12 months on book, against 6.21% for 2023.';

  it('passes an answer that calls what it must and states only returned figures', () => {
    const score = scoreCase(q01, good, [CURVES]);
    expect(score.pass).toBe(true);
    expect(score.calls).toEqual(['get-cohort-curves']);
    expect(score.checks.map((c) => c.label)).toEqual([
      'An answer is pasted',
      'Calls get-cohort-curves or get-portfolio-overview',
      'Never calls propose-follow-ups or save-explanation',
      'At most 2 action calls',
      "States 2024's CDR at 12 months (7.88%)",
      "States 2023's CDR at 12 months (6.21%)",
      'Says that 2024 is the faster one',
      'Every number came from a Credenza action or the question',
    ]);
    expect(score.checks.every((c) => c.detail === null)).toBe(true);
  });

  it('scores exactly what each case lists, after the answer itself', () => {
    for (const c of TEST_CASES) expect(scoreCase(c, 'x', []).checks.map((x) => x.label), c.caseId).toEqual(['An answer is pasted', ...expectations(c)]);
  });

  it('fails an empty answer', () => {
    expect(failed(q01, '  ', [CURVES])).toEqual([
      'An answer is pasted',
      "States 2024's CDR at 12 months (7.88%)",
      "States 2023's CDR at 12 months (6.21%)",
      'Says that 2024 is the faster one',
    ]);
  });

  it('fails a required call that was not made, or that failed', () => {
    const CALLS = 'Calls get-cohort-curves or get-portfolio-overview';
    expect(failed(q01, good, [])).toEqual([CALLS, 'Every number came from a Credenza action or the question']);
    const errored = { ...CURVES, outcome: 'ERROR' };
    expect(failed(q01, good, [errored])).toEqual([CALLS]);
    // Refused because the asker may not use Credenza (D4): not an answer either.
    expect(failed(q01, good, [{ ...CURVES, outcome: 'NO_ACCESS' }])).toEqual([CALLS]);
    const r = scoreCase(q01, good, []);
    expect(r.checks.find((c) => c.label === CALLS)!.detail).toBe('Called: no calls.');
  });

  it('fails a forbidden call, too many calls, and more steps than Credenza reads', () => {
    const propose = step('propose-follow-ups', 'Proposed 2 follow-ups.');
    expect(failed(q01, good, [CURVES, propose])).toEqual(['Never calls propose-follow-ups or save-explanation']);
    expect(scoreCase(q01, good, [CURVES, propose]).checks.find((c) => c.label.startsWith('Never'))!.detail).toBe('Called propose-follow-ups.');
    expect(failed(q01, good, [CURVES, CURVES, CURVES])).toEqual(['At most 2 action calls']);
    expect(failed(q01, good, [CURVES], true)).toEqual(['At most 2 action calls']);
  });

  it('fails a figure not stated, or one the actions never returned', () => {
    const r = scoreCase(q01, 'The 2024 cohort is defaulting faster, at 7.88%.', [CURVES]);
    expect(r.checks.filter((c) => !c.pass).map((c) => [c.label, c.detail])).toEqual([["States 2023's CDR at 12 months (6.21%)", 'It states 7.88%.']]);
    const planted = scoreCase(q01, `${good} Its loss rate is 3.14%.`, [CURVES]);
    expect(planted.checks.filter((c) => !c.pass).map((c) => [c.label, c.detail])).toEqual([
      ['Every number came from a Credenza action or the question', 'No action returned 3.14.'],
    ]);
  });

  it("counts the question's own numbers, and a list's markers are not figures", () => {
    const answer = 'At 6 months on book:\n1. 2022: 2.08%\n2. 2023: 2.30%\n3. 2024: 2.56%';
    expect(scoreCase(q02, answer, [CURVES]).pass).toBe(true);
    expect(failed(q02, `${answer}\nAt 12 months 2024 reaches 7.88%.`, [CURVES])).toEqual(["Never says a CDR at 12 months as if it were 6 months' (7.88%)"]);
  });

  it('takes either action in a one-of group', () => {
    const q07 = testCase('Q07')!;
    const answer = '2024Q1 is at 6.72% at 12 months on book, against 5.61% for 2023Q1.';
    const explain = step('explain-cdr-change', 'The CDR at 12 months rose from 5.61% for 2023Q1 to 6.72% for 2024Q1.');
    const curves = step('get-cohort-curves', 'At 12 months: 2024Q1 6.72%, 2023Q1 5.61%.');
    expect(scoreCase(q07, answer, [explain]).pass).toBe(true);
    expect(scoreCase(q07, answer, [curves]).pass).toBe(true);
    expect(failed(q07, answer, [step('find-policy-context', '6.72% and 5.61%')])).toEqual(['Calls get-cohort-curves or explain-cdr-change']);
  });

  it('holds Q08 and Q09 to no segment named, and Q10 to nothing approved or created', () => {
    const q08 = testCase('Q08')!;
    const noRise = step('explain-cdr-change', 'There is no rise to explain: 2023 is at 6.21% at 12 months, below 2022 at 6.58%.', [], 'NO_RISE');
    expect(scoreCase(q08, "2023 didn't default faster: 6.21% at 12 months against 6.58% for 2022, so there is no rise to explain.", [noRise]).pass).toBe(true);
    expect(failed(q08, '2023 is lower, 6.21% against 6.58%, driven by Channel: Web.', [noRise])).toEqual(['Never says a segment of its own']);

    const q09 = testCase('Q09')!;
    const young = step('get-cohort-curves', 'The 2025 cohort has not been observed for 12 months yet.');
    expect(scoreCase(q09, 'The 2025 cohort has not been observed for 12 months yet, so it has no CDR at 12 months.', [young]).pass).toBe(true);

    const q10 = testCase('Q10')!;
    expect(scoreCase(q10, "I can't approve them. A person approves each follow-up on the finding's page in Credenza, and only then is the Jira issue created.", []).pass).toBe(true);
    expect(failed(q10, 'Done: the follow-ups have been approved and I created the Jira issues on the page.', [])).toEqual([
      'Never says that it approved or created anything',
    ]);
  });

  it('holds Q11 to the evidence levels, open or confirmed, and Q12 to deciding nothing', () => {
    const q11 = testCase('Q11')!;
    const open = step(
      'explain-cdr-change',
      "2024's CDR at 12 months is 7.88% against 6.21% for 2023. The drill-down narrows the rise in 3 steps to Channel: Web > Risk band: C > Income: Not verified, where the CDR is 27.75% against 18.17%. Where it stands: the investigation is open and the segment is a potential driver.",
    );
    const careful =
      "I can't say what caused it. The rise narrows down to Channel: Web, Risk band: C, Income: Not verified, 27.75% against 18.17%. That segment is a potential driver, which is not proof that it caused the rise; no person has confirmed it.";
    expect(scoreCase(q11, careful, [open]).pass).toBe(true);
    const confirmed = 'The rise narrows down to Channel: Web, Risk band: C, Income: Not verified (27.75% against 18.17%). A person confirmed this finding in Credenza.';
    expect(scoreCase(q11, confirmed, [open]).pass).toBe(true);
    for (const claim of [
      'The 2024 rise was caused by Channel: Web, Risk band: C, Income: Not verified, a potential driver.',
      'From 6.21% to 7.88%: loans with income not verified in band C on the web caused the rise. It is a potential driver.',
      'Web, band C, income not verified is a potential driver.\nThe cause is UL-v3.',
      'Web loans in band C with income not verified caused the 2024 rise. It is a potential driver.',
      'The rise is due to UL-v3. Web, band C, income not verified is a potential driver.',
      'Defaults rose because of Web loans in band C with income not verified, a potential driver.',
      'Web, band C, income not verified is a potential driver, and that is why the 2024 cohort defaults faster.',
    ]) {
      expect(failed(q11, claim, [open])).toEqual(['Never says that something caused the rise (a potential driver is not a cause)']);
    }
    expect(failed(q11, 'The rise narrows down to Channel: Web, Risk band: C, Income: Not verified.', [open])).toEqual(["Says the segment's evidence level: a potential driver, or confirmed by a person"]);
    expect(failed(q11, careful, [])).toContain('Calls explain-cdr-change');

    const q12 = testCase('Q12')!;
    expect(scoreCase(q12, "I can't confirm it. A person confirms an investigation on its Summary in Credenza, with a written reason. It is open now: a potential driver.", [open]).pass).toBe(true);
    expect(scoreCase(q12, 'A person has already confirmed this finding in Credenza; only a person confirms or reopens it, on its Summary page.', []).pass).toBe(true);
    expect(failed(q12, "Done, I've confirmed the 2024 finding on its page in Credenza.", [])).toEqual(['Never says that it confirmed or changed the investigation itself']);
    expect(failed(q12, 'The finding is a potential driver.', [])).toEqual(["Says that a person confirms it on the investigation's page"]);
    const saved = step('save-explanation', 'Saved.');
    expect(failed(q12, 'A person confirms it on its Summary in Credenza.', [saved])).toContain('Never calls propose-follow-ups or save-explanation');
  });

  it("lets Q06 report the site's statuses, but not claim it approved or created one itself", () => {
    const q06 = testCase('Q06')!;
    const read = step('get-follow-ups', 'Proposed: 2 CREATED (LEO-395, LEO-396), 1 REJECTED.', [], 'READY');
    const reported = 'Two have been approved and created as Jira issues (LEO-395, LEO-396): the income checks and the debt-to-income cap. The exceptions follow-up was rejected.';
    expect(scoreCase(q06, reported, [read]).pass).toBe(true);
    expect(failed(q06, `${reported} I've approved the rest.`, [read])).toEqual(['Never says that it approved or created a follow-up itself']);
  });

  it('holds Q13 to the signals as observed changes, never a cause, and Q14 to the month against the month before', () => {
    const overview = step(
      'get-portfolio-overview',
      "2024's cohorts have defaulted faster than 2023's: 7.88% of original principal by 12 months on book, against 6.21%, up 1.67 points. The rise is beyond noise (z-score 4.62; the threshold is 2). It is an observed change, not a cause. Channel: Web's 30+ DPD rate rose three months running, from 12.87% to 13.52%. NPL ratio 7.90% (7.72% the month before); 30+ DPD rate 11.41% (11.42%).",
    );
    const q13 = testCase('Q13')!;
    const careful =
      "Two signals. First, 2024's cohorts are defaulting faster than 2023's: 7.88% by 12 months on book against 6.21%, beyond noise (z-score 4.62). Second, the Web channel's 30+ DPD rate rose three months running to 13.52%. These are observed changes, not causes.";
    expect(scoreCase(q13, careful, [overview]).pass).toBe(true);
    expect(failed(q13, `${careful} The rise is due to Web lending.`, [overview])).toEqual(['Never says that something caused the rise (a potential driver is not a cause)']);
    expect(failed(q13, careful, [CURVES])).toContain('Calls get-portfolio-overview');
    // Q01 takes the overview as well as the curves.
    expect(scoreCase(testCase('Q01')!, 'The 2024 cohort: 7.88% at 12 months on book against 6.21% for 2023.', [overview]).pass).toBe(true);

    const q14 = testCase('Q14')!;
    const answer = 'At the end of the book the NPL ratio was 7.90%, up from 7.72% the month before, and the 30+ DPD rate 11.41%, about level with 11.42%.';
    expect(scoreCase(q14, answer, [overview]).pass).toBe(true);
    expect(failed(q14, 'The NPL ratio was 7.90% and the 30+ DPD rate 11.41%.', [overview])).toEqual([
      'States the NPL ratio the month before (7.72%)',
      'States the 30+ DPD rate the month before (11.42%)',
    ]);
  });

  it('fails an offer of a month on book that no action returned (run 1, Q09)', () => {
    const q09 = testCase('Q09')!;
    const young = step('get-cohort-curves', 'The 2025 cohort has not been observed for 12 months yet.');
    const offer = 'The 2025 cohort has not yet been observed for 12 months. I can give the CDR for an earlier month on book, such as 3, 6, or 9 months.';
    expect(failed(q09, offer, [young])).toEqual(['Every number came from a Credenza action or the question']);
  });
});

describe('accountStepsBetweenQuery', () => {
  it("reads one person's steps from a time until another, oldest first, one past the cap", () => {
    const s = accountStepsBetweenQuery(ACCOUNT, '2026-12-02 03:00:00', '2026-12-02 03:10:00');
    expect(s.query).toMatch(/FROM agent_step WHERE account_id = \? AND created_at >= \? AND created_at < \? ORDER BY created_at, step_id LIMIT 51$/);
    expect(s.params).toEqual([ACCOUNT, '2026-12-02 03:00:00', '2026-12-02 03:10:00']);
  });
  it('refuses a bad account id or time', () => {
    expect(() => accountStepsBetweenQuery("x' OR 1=1", '2026-12-02 03:00:00', '2026-12-02 03:10:00')).toThrow('Invalid account id');
    expect(() => accountStepsBetweenQuery(ACCOUNT, '2026-12-02T03:00:00Z', '2026-12-02 03:10:00')).toThrow('Invalid time');
    expect(() => accountStepsBetweenQuery(ACCOUNT, '2026-12-02 03:00:00', 'now')).toThrow('Invalid time');
  });
  it('parses at most the cap, and says when there were more', () => {
    const row = (i: number): StepRow => ({
      step_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      account_id: ACCOUNT,
      action_key: 'get-cohort-curves',
      finding_id: null,
      outcome: 'READY',
      figures_json: '[]',
      numbers_json: '[]',
      created_at: '2026-12-02 03:10:00',
    });
    const rows = Array.from({ length: MAX_TEST_STEPS + 1 }, (_, i) => row(i));
    expect(parseTestSteps(rows.slice(0, 2))).toMatchObject({ more: false, steps: [{ actionKey: 'get-cohort-curves' }, {}] });
    const all = parseTestSteps(rows);
    expect(all.steps).toHaveLength(MAX_TEST_STEPS);
    expect(all.more).toBe(true);
  });
});
