// The emerging risk signals in the app (Phase 7, task 10), on the default synthetic book through core's statements
// on test/support/fake-portfolio-db.ts: the Portfolio overview's signals equal core's from the generated book, the
// brief and each line's words (never a cause), what Start investigation picks, the rows behind each signal, and
// the agent's get-portfolio-overview with every decimal of its summary among its figures. The done-when: 2024 is
// the first signal with its figures, 2023 against 2022 at 12 months raises none, and Start investigation opens
// 2024 against 2023 at 12 months.

import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, generatePortfolio, signalsFromBook, stepNumbers } from '@credenza/core';
import type { PortfolioView, SignalsView } from '../src/shared/portfolio';
import { fakePortfolioDb } from './support/fake-portfolio-db';

vi.mock('../src/setup/service', () => ({ isSetupReady: vi.fn(async () => true) }));
vi.mock('../src/db/forge-sql', () => ({ forgeSql: { read: vi.fn(), write: vi.fn() } }));

const { readPortfolio } = await import('../src/investigation/portfolio');
const { investigationPick, NO_SIGNAL, quietLines, ROVO_QUESTION, signalBrief, signalFigures, signalRows, signalRule, signalTitle } = await import('../src/frontend/signals-text');
const { TABS } = await import('../src/frontend/portfolio-text');
const { getPortfolioOverview } = await import('../src/rovo/overview');
const { NO_BOOK } = await import('../src/rovo/actions');

type Ready = Extract<PortfolioView, { state: 'READY' }>;
const book = [...generatePortfolio(DEFAULT_CONFIG)];
const db = fakePortfolioDb(DEFAULT_CONFIG, book);
const view = (await readPortfolio(db.runner)) as Ready;
const signals = view.signals;
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const SITE = { site: 'https://example.atlassian.net', page: '/jira/apps/app-1/env-1' };
const deps = (runner = db.runner) => ({ runner, linkBase: async () => SITE }) as unknown as Parameters<typeof getPortfolioOverview>[0];

describe("the Portfolio overview's signals", () => {
  it('are the engine\'s on the generated book: 2024 first with its figures, then the Web channel, and 2023 against 2022 raises none', () => {
    const engine = signalsFromBook(book, DEFAULT_CONFIG.asOfPeriod);
    expect(signals.raised.map((s) => s.kind)).toEqual(engine.raised.map((s) => s.kind));
    const top = signals.raised[0]!;
    if (top.kind !== 'COHORT_CDR') throw new Error('Expected a cohort signal first');
    expect([top.target.group, top.baseline.group, top.monthsOnBook, pct(top.target.cdr), pct(top.baseline.cdr), top.zScore.toFixed(2)]).toEqual(['2024', '2023', 12, '7.88%', '6.21%', '4.62']);
    // Both years' quarters come with it, adding up to the year.
    expect(top.target.quarters.map((q) => q.cohort)).toEqual(['2024Q1', '2024Q2', '2024Q3', '2024Q4']);
    expect(top.target.quarters.reduce((n, q) => n + q.loans, 0)).toBe(top.target.loans);
    expect(top.baseline.quarters.reduce((n, q) => n + q.defaults, 0)).toBe(top.baseline.defaults);
    const second = signals.raised[1]!;
    expect(second.kind === 'SEGMENT_DPD' && [second.dimension, second.segment, second.months.map((m) => pct(m.rate))]).toEqual(['channel', 'WEBI', ['12.87%', '13.07%', '13.27%', '13.52%']]);
    const y2023 = signals.cohorts.find((c) => c.target.group === '2023')!;
    expect([y2023.baseline.group, y2023.monthsOnBook, y2023.raised]).toEqual(['2022', 12, false]);
    expect(signals.roll && [signals.roll.raised, signals.roll.months.length, pct(signals.roll.months.at(-1)!.rate)]).toEqual([false, 13, '2.06%']);
    expect(signals.rules).toMatchObject({ cohortMonthsOnBook: 12, cohortMinZ: 2, segmentRises: 3, segmentMinRise: 0.005, segmentMinShare: 0.05, rollWindow: 12, rollMinZ: 2 });
  });

  it('come from two reads more, each bound and capped', () => {
    const queries = db.reads.map((s) => s.query);
    const segment = db.reads.find((s) => /FROM portfolio_segment_month_agg\nWHERE period >= \?/.test(s.query))!;
    const roll = db.reads.find((s) => /FROM roll_rate_agg/.test(s.query))!;
    expect(segment.params).toEqual(['202507', '202510']);
    expect(roll.params).toEqual([0, '202410', '202510']);
    expect(queries.filter((q) => /LIMIT \d+$/.test(q)).length).toBeGreaterThanOrEqual(2);
  });
});

describe("the signals' words", () => {
  it('open the overview on the Signals tab, with a brief code writes on the top signal, never a cause', () => {
    expect(TABS[0]).toBe('Signals');
    expect(signalBrief(signals)).toBe(
      "2024's cohorts have defaulted faster than 2023's: 7.88% of original principal by 12 months on book, against 6.21%, up 1.67 points. The rise is beyond noise (z-score 4.62; the threshold is 2). It is an observed change, not a cause. One more signal is listed beside it.",
    );
  });

  it('give each signal a line, its rule and thresholds for the tooltip, and its rows', () => {
    expect(signals.raised.map((s) => [signalTitle(s), signalFigures(s)])).toEqual([
      ['2024 against 2023 at 12 months on book', '7.88% against 6.21%, up 1.67 points; z-score 4.62.'],
      ['Channel: Web, 30+ days past due', '12.87%, 13.07%, 13.27%, 13.52% from Jul 2025 to Oct 2025, up 0.65 points.'],
    ]);
    expect(signalRule(signals.raised[0]!, signals.rules)).toBe(
      "Raised when a year's CDR at 12 months on book is higher than the year before's, and the two-proportion z-score on loan counts is at least 2. The CDR is by original principal. Here 1,121 of 15,000 loans defaulted against 1,114 of 18,000.",
    );
    expect(signalRule(signals.raised[1]!, signals.rules)).toBe(
      'Raised when a risk band, product or channel holding at least 5% of principal has its 30+ DPD rate rise in each of the last 3 months, and by at least 0.50 points in all. Channel: Web holds 45.1% of principal.',
    );
    const [target, baseline] = signalRows(signals.raised[0]!);
    expect([target!.title, target!.total?.at(-1), baseline!.title, baseline!.total?.at(-1)]).toEqual(['2024 CDR at 12 months', '7.88%', '2023 CDR at 12 months', '6.21%']);
    const [web] = signalRows(signals.raised[1]!);
    expect([web!.rows.map((r) => r[0]), web!.total, web!.sum]).toEqual([['Jul 2025', 'Aug 2025', 'Sep 2025', 'Oct 2025'], null, 'Up 0.65 points from Jul 2025 to Oct 2025, up each month.']);
    const [roll] = signalRows(signals.roll!);
    expect([roll!.rows.length, roll!.sum]).toEqual([13, 'Oct 2025: 2.06%. The 12 months before: mean 1.99%, standard deviation 0.18 points, so a z-score of 0.39.']);
  });

  it('say what each rule checked that raised nothing', () => {
    expect(quietLines(signals)).toEqual([
      '2023 against 2022 at 12 months on book: 6.21% against 6.58%, down 0.37 points; z-score -0.39, not a rise.',
      "2025 against 2024 at 9 months on book (2025 hasn't reached 12): 5.97% against 5.42%, up 0.55 points; z-score 0.31, under the threshold of 2.",
      '11 other risk bands, products and channels holding at least 5% of principal: none rose in each of the last 3 months by 0.50 points or more.',
      'Roll rate from current to 30 days past due: 2.06% in Oct 2025, against 1.99% ± 0.18 points over the 12 months before; z-score 0.39.',
    ]);
  });

  it('pick 2024 against 2023 at 12 months for Start investigation, and ask Rovo the question a read answers', () => {
    const top = signals.raised[0]!;
    if (top.kind !== 'COHORT_CDR') throw new Error('Expected a cohort signal first');
    expect(investigationPick(top)).toEqual({ target: '2024', baseline: '2023', monthsOnBook: 12 });
    // Rovo sends it; it is Q13's, which get-portfolio-overview answers and which saves nothing.
    expect(ROVO_QUESTION).toBe("What are the portfolio's emerging risk signals right now?");
  });

  it('say so when no rule raised a signal, and still say what each checked', () => {
    const none: SignalsView = { ...signals, raised: [], cohorts: signals.cohorts.map((c) => ({ ...c, raised: false })), segments: signals.segments.map((s) => ({ ...s, raised: false })) };
    expect(signalBrief(none)).toBe(NO_SIGNAL);
    expect(quietLines(none)[0]).toMatch(/^2023 against 2022/);
    expect(quietLines(none)).toContain('12 risk bands, products and channels holding at least 5% of principal: none rose in each of the last 3 months by 0.50 points or more.');
    // One left over is said in the singular; none left over says nothing.
    const one: SignalsView = { ...signals, segments: signals.segments.map((s, i) => ({ ...s, raised: i > 0 })) };
    expect(quietLines(one)).toContain('1 other risk band, product or channel holding at least 5% of principal: it did not rise in each of the last 3 months by 0.50 points or more.');
    const all: SignalsView = { ...signals, segments: signals.segments.map((s) => ({ ...s, raised: true })) };
    expect(quietLines(all).some((l) => /risk band/.test(l))).toBe(false);
  });

  it('write a segment at the top without a possessive, and say where the other signals are', () => {
    const segmentFirst: SignalsView = { ...signals, raised: signals.raised.slice(1) };
    expect(signalBrief(segmentFirst)).toBe(
      'The 30+ days past due rate of Channel: Web has risen 3 months running: 13.52% in Oct 2025, from 12.87% in Jul 2025, up 0.65 points (the threshold is 0.50 points). It is an observed change, not a cause.',
    );
    expect(signalBrief(signals, 'in the items')).toMatch(/One more signal is in the items\.$/);
  });

  it('never call a signal a cause', () => {
    const words = [signalBrief(signals), ...signals.raised.flatMap((s) => [signalTitle(s), signalFigures(s), signalRule(s, signals.rules)]), ...quietLines(signals)].join(' ');
    expect(words).not.toMatch(/\bcaus(e|ed|es)\b(?! *\.)|because|due to|driven by/i);
    expect(words).toContain('not a cause');
  });
});

describe('get-portfolio-overview', () => {
  it('gives the brief, the five figures with the month before, and the signals, with every decimal of its summary among its figures', async () => {
    const { outcome, response: r } = await getPortfolioOverview(deps());
    expect(outcome).toBe('READY');
    expect(r.summary.startsWith(signalBrief(signals, 'in the items'))).toBe(true);
    expect(r.summary).toContain('The book as of Oct 2025, against Sep 2025: NPL ratio 7.90% (Sep 2025: 7.72%); 30+ days past due 11.41% (Sep 2025: 11.42%);');
    const values = r.figures.map((f) => f.value);
    for (const v of ['7.88%', '6.21%', 'Up 1.67 points', '4.62', '13.52%', '7.90%', '7.72%', '11.41%', '11.42%', '1,040,953,344', '2.06%']) expect(values, v).toContain(v);
    const joined = values.join(' | ');
    for (const m of r.summary.matchAll(/[+-]?\d+\.\d+%?/g)) expect(joined, `${m[0]} in the summary`).toContain(m[0]);
    // The test set's Q13 and Q14 figures are among the numbers its step records.
    const numbers = stepNumbers({ summary: r.summary, figures: r.figures, items: r.items }).map((n) => n.value);
    for (const v of ['7.88', '6.21', '13.52', '7.9', '7.72', '11.41', '11.42']) expect(numbers, v).toContain(v);
    expect(r.items.slice(0, 2)).toMatchObject([
      { signal: 1, raised: true, what: '2024 against 2023 at 12 months on book' },
      { signal: 2, raised: true, what: 'Channel: Web, 30+ days past due' },
    ]);
    expect(r.links).toEqual([{ title: 'Portfolio overview in Credenza', url: `${SITE.site}${SITE.page}/overview` }]);
    expect(r.next).toEqual(['explain-cdr-change with target 2024, baseline 2023, monthsOnBook 12, for the potential drivers of the top signal']);
    expect(r.quoted).toEqual([]);
    expect(`${r.summary} ${JSON.stringify(r.items)}`).not.toMatch(/\bcaused\b|because|due to/i);
  });

  it('writes nothing, and says there is no book until the latest load is DONE', async () => {
    const loading = fakePortfolioDb(DEFAULT_CONFIG, book, 'RUNNING');
    expect(await getPortfolioOverview(deps(loading.runner))).toEqual({ outcome: 'NO_BOOK', response: { summary: NO_BOOK, figures: [], items: [], links: [], quoted: [], next: [] } });
  });
});
