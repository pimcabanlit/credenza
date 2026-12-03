// Emerging risk signals (Phase 7, task 10): each rule at its edges, the default book (2024 the first signal,
// 2023 against 2022 none), the planted story on other seeds, and the two reads' statements and parsers,
// with the stored rows summed the way each query sums them so the parsers are held to the engine too.
// The SQL itself runs on TiDB in test/integration/reads.test.ts.

import { describe, expect, it } from 'vitest';
import {
  cohortCdrChecks,
  emergingSignals,
  rollRateCheck,
  segmentDpdChecks,
  signalInputsFromBook,
  signalsFromBook,
  signalWindows,
  SIGNAL_RULES,
  type RollRateRow,
  type SegmentRateRow,
} from '../src/analysis/signals';
import { DEFAULT_CONFIG } from '../src/generator/config';
import { generatePortfolio } from '../src/generator/generator';
import { addMonths } from '../src/period';
import type { CohortCurveRow } from '../src/sql/curves';
import {
  MAX_ROLL_MONTHS,
  MAX_SEGMENT_TREND_ROWS,
  parseRollTrendRows,
  parseSegmentTrendRows,
  rollTrendQuery,
  segmentTrendQuery,
} from '../src/sql/portfolio';
import { portfolioSegmentMonths, rollMonths, rollRows, portfolioSegmentRow } from '../src/sql/rows';

const book = [...generatePortfolio(DEFAULT_CONFIG)];
const asOf = DEFAULT_CONFIG.asOfPeriod;
const signals = signalsFromBook(book, asOf);
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;

/** A year of one cohort at one month on book, with defaults of 1,000 exposure each. */
const year = (cohort: string, mob: number, loans: number, defaults: number): CohortCurveRow => ({ cohort, monthsOnBook: mob, loans, exposure: loans * 1000, defaults, defaultedExposure: defaults * 1000 });

describe('the cohort CDR rule', () => {
  it('raises a year only when its CDR is higher and the z-score on loan counts reaches 2', () => {
    // 600 of 10,000 against 500 of 10,000: z = 3.10. Each fall after it raises nothing: 540 against 600, z = -1.83; 400 against 540, z = -4.68.
    const checks = cohortCdrChecks([year('2022Q1', 12, 10000, 500), year('2023Q1', 12, 10000, 600), year('2024Q1', 12, 10000, 540), year('2025Q1', 12, 10000, 400)]);
    expect(checks.map((c) => [c.target.group, c.baseline.group, c.monthsOnBook, c.raised, c.zScore.toFixed(2)])).toEqual([
      ['2023', '2022', 12, true, '3.10'],
      ['2024', '2023', 12, false, '-1.83'],
      ['2025', '2024', 12, false, '-4.68'],
    ]);
  });

  it('holds the threshold at exactly 2', () => {
    // Find the defaults that put z just either side of 2 against 500 of 10,000.
    const z = (d: number) => cohortCdrChecks([year('2022Q1', 12, 10000, 500), year('2023Q1', 12, 10000, d)])[0]!;
    const under = Array.from({ length: 200 }, (_, i) => 500 + i).filter((d) => z(d).zScore < SIGNAL_RULES.cohortMinZ).at(-1)!;
    expect(z(under).raised).toBe(false);
    expect(z(under + 1).raised).toBe(true);
    expect(z(under + 1).zScore).toBeGreaterThanOrEqual(2);
  });

  it('compares at 12 months, or at the furthest month the newer year has reached, and skips a year with neither', () => {
    const checks = cohortCdrChecks([
      year('2023Q1', 9, 10000, 400),
      year('2023Q1', 12, 10000, 600),
      year('2023Q1', 18, 10000, 800),
      year('2024Q1', 9, 2000, 120),
      // 2025 has no month the year before has too.
      year('2025Q1', 3, 1000, 1),
    ]);
    expect(checks.map((c) => [c.target.group, c.monthsOnBook])).toEqual([['2024', 9]]);
    expect(checks[0]!.raised).toBe(true);
  });
});

/** A segment's four months as rates on a principal of 1,000,000. */
const months = (segment: string, rates: number[], principal = 1_000_000, dimension: SegmentRateRow['dimension'] = 'channel'): SegmentRateRow[] =>
  rates.map((r, i) => ({ period: addMonths('202510', i - 3), dimension, segment, outstandingPrincipal: principal, dpd30PlusPrincipal: principal * r }));

describe('the segment 30+ DPD rule', () => {
  it('raises a segment that rose in each of three months by 0.50 points or more, and no other', () => {
    const rows = [
      ...months('UP', [0.1, 0.102, 0.104, 0.106]),
      ...months('SMALL', [0.1, 0.101, 0.102, 0.1049]),
      ...months('DIP', [0.1, 0.11, 0.105, 0.12]),
      ...months('FLAT', [0.1, 0.1, 0.103, 0.11]),
      ...months('FALL', [0.12, 0.11, 0.1, 0.09]),
    ];
    const checks = segmentDpdChecks(rows, '202510');
    expect(checks.map((c) => [c.segment, c.raised])).toEqual([['DIP', false], ['FALL', false], ['FLAT', false], ['SMALL', false], ['UP', true]]);
    expect(checks.find((c) => c.segment === 'UP')!.rise).toBeCloseTo(0.006, 12);
  });

  it('holds the rise at exactly 0.50 points, sums cohorts, and leaves out a segment under 5% of principal or missing a month', () => {
    const exact = segmentDpdChecks([...months('EXACT', [0.1, 0.101, 0.103, 0.105], 500_000), ...months('EXACT', [0.1, 0.101, 0.103, 0.105], 500_000)], '202510');
    expect(exact.map((c) => [c.segment, c.raised, c.months[0]!.base])).toEqual([['EXACT', true, 1_000_000]]);
    const rows = [...months('BIG', [0.1, 0.11, 0.12, 0.13], 1_000_000), ...months('TINY', [0.1, 0.11, 0.12, 0.13], 40_000), ...months('GAP', [0.1, 0.11, 0.12, 0.13]).slice(1)];
    expect(segmentDpdChecks(rows, '202510').map((c) => c.segment)).toEqual(['BIG']);
  });
});

/** Thirteen months of roll rates on 1,000,000 of current principal, oldest first. */
const rolls = (rates: number[]): RollRateRow[] => rates.map((r, i) => ({ period: addMonths('202510', i - 12), exposure: 1_000_000, rolled: 1_000_000 * r }));

describe('the roll rate rule', () => {
  const before = [0.019, 0.021, 0.02, 0.022, 0.018, 0.02, 0.021, 0.019, 0.02, 0.022, 0.018, 0.02];
  it('raises the latest month at 2 standard deviations above the 12 before, and not under', () => {
    const check = (latest: number) => rollRateCheck(rolls([...before, latest]), '202510')!;
    const sd = check(0.02).sd;
    expect(check(0.02).raised).toBe(false);
    expect(check(0.02 + 2.01 * sd).raised).toBe(true);
    expect(check(0.02 + 1.99 * sd).raised).toBe(false);
    expect(check(0.025).months).toHaveLength(13);
  });

  it('needs all thirteen months', () => {
    expect(rollRateCheck(rolls([...before, 0.03]).slice(1), '202510')).toBeNull();
  });
});

describe('the signals on the synthetic book', () => {
  it('raises 2024 against 2023 at 12 months first, with its figures, then the web channel; the roll rate is within noise', () => {
    const [first, second] = signals.raised;
    if (first?.kind !== 'COHORT_CDR' || second?.kind !== 'SEGMENT_DPD') throw new Error('Expected 2024, then a segment');
    expect([first.target.group, first.baseline.group, first.monthsOnBook, pct(first.target.cdr), pct(first.baseline.cdr), first.zScore.toFixed(2)]).toEqual(['2024', '2023', 12, '7.88%', '6.21%', '4.62']);
    expect([first.target.defaults, first.target.loans, first.baseline.defaults, first.baseline.loans]).toEqual([1121, 15000, 1114, 18000]);
    expect([second.dimension, second.segment, second.months.map((m) => pct(m.rate))]).toEqual(['channel', 'WEBI', ['12.87%', '13.07%', '13.27%', '13.52%']]);
    expect(signals.raised).toHaveLength(2);
    expect(signals.roll).toMatchObject({ raised: false });
    expect([pct(signals.roll!.rate), signals.roll!.zScore.toFixed(2)]).toEqual(['2.06%', '0.39']);
  });

  it('raises nothing for 2023 against 2022 at 12 months, nor for 2025 against 2024', () => {
    const y2023 = signals.cohorts.find((c) => c.target.group === '2023')!;
    expect([y2023.baseline.group, y2023.monthsOnBook, y2023.raised, y2023.zScore.toFixed(2)]).toEqual(['2022', 12, false, '-0.39']);
    const y2025 = signals.cohorts.find((c) => c.target.group === '2025')!;
    expect([y2025.monthsOnBook, y2025.raised]).toEqual([9, false]);
  });

  it('raises 2024 first on another seed too (seed 1)', () => {
    const other = [...generatePortfolio({ ...DEFAULT_CONFIG, seed: 1 })];
    const first = signalsFromBook(other, asOf).raised[0];
    expect(first).toMatchObject({ kind: 'COHORT_CDR', target: { group: '2024' }, baseline: { group: '2023' }, monthsOnBook: 12 });
  });

  it('holds back a rise within noise: on seed 2 2024 is the largest rise but stays under the threshold', () => {
    // The planted story is in band C web lending; across a whole year it is weaker on this seed (z 1.72),
    // so the year-level rule raises nothing rather than calling noise a signal. The drill-down still finds it.
    const other = signalsFromBook([...generatePortfolio({ ...DEFAULT_CONFIG, seed: 2 })], asOf);
    const top = [...other.cohorts].sort((a, b) => b.zScore - a.zScore)[0]!;
    expect([top.target.group, top.baseline.group, top.raised, top.zScore.toFixed(2)]).toEqual(['2024', '2023', false, '1.72']);
    expect(other.raised.some((s) => s.kind === 'COHORT_CDR')).toBe(false);
  });
});

describe("the signals' reads", () => {
  const { segmentFrom, rollFrom } = signalWindows(asOf);

  it('bind the months and refuse months that are not months, or that run backwards', () => {
    expect(signalWindows(asOf)).toEqual({ segmentFrom: '202507', rollFrom: '202410', to: '202510' });
    expect(segmentTrendQuery(segmentFrom, asOf).params).toEqual(['202507', '202510']);
    expect(segmentTrendQuery(segmentFrom, asOf).query).toMatch(/LIMIT 601$/);
    expect(rollTrendQuery(rollFrom, asOf).params).toEqual([0, '202410', '202510']);
    expect(rollTrendQuery(rollFrom, asOf).query).toMatch(/WHERE from_bucket = \? AND period >= \? AND period <= \?[\s\S]*LIMIT 51$/);
    expect(() => segmentTrendQuery("2025' OR 1=1", asOf)).toThrow('Invalid period');
    expect(() => rollTrendQuery('202510', '202507')).toThrow('run backwards');
  });

  it("parse the stored rows, summed as the queries sum them, into the engine's inputs and the same signals", () => {
    const segRows = portfolioSegmentMonths(book)
      .filter((m) => m.period >= segmentFrom)
      .map(portfolioSegmentRow);
    const bySegment = new Map<string, { period: string; dimension: string; segment: string; outstanding_principal: number; dpd30_plus_principal: number }>();
    for (const r of segRows) {
      const [period, dimension, segment] = [String(r.period), String(r.dimension), String(r.segment)];
      const key = `${period}|${dimension}|${segment}`;
      const s = bySegment.get(key) ?? { period, dimension, segment, outstanding_principal: 0, dpd30_plus_principal: 0 };
      s.outstanding_principal += Number(r.outstanding_principal);
      s.dpd30_plus_principal += Number(r.dpd30_plus_principal);
      bySegment.set(key, s);
    }
    const byPeriod = new Map<string, { period: string; exposure: number; rolled: number }>();
    for (const r of rollMonths(book).flatMap(rollRows)) {
      const period = String(r.period);
      if (r.from_bucket !== 0 || period < rollFrom) continue;
      const s = byPeriod.get(period) ?? { period, exposure: 0, rolled: 0 };
      s.exposure += Number(r.exposure);
      s.rolled += Number(r.to_dpd30);
      byPeriod.set(period, s);
    }
    const engine = signalInputsFromBook(book, asOf);
    const fromSql = emergingSignals({
      ...engine,
      segmentRows: parseSegmentTrendRows([...bySegment.values()].map((r) => ({ ...r, outstanding_principal: r.outstanding_principal.toFixed(2), dpd30_plus_principal: r.dpd30_plus_principal.toFixed(2) }))),
      rollRows: parseRollTrendRows([...byPeriod.values()].map((r) => ({ ...r, exposure: r.exposure.toFixed(2), rolled: r.rolled.toFixed(2) }))),
    });
    const shape = (s: typeof signals) => s.raised.map((c) => [c.kind, c.raised, c.kind === 'SEGMENT_DPD' ? c.segment : c.kind === 'COHORT_CDR' ? c.target.group : 'book']);
    expect(shape(fromSql)).toEqual(shape(signals));
    expect(fromSql.roll!.rate).toBeCloseTo(signals.roll!.rate, 9);
    fromSql.segments.forEach((s, i) => expect(s.rise).toBeCloseTo(signals.segments[i]!.rise, 9));
  });

  it('refuse past their caps and a dimension that is not one', () => {
    const row = { period: '202510', dimension: 'channel', segment: 'WEBI', outstanding_principal: '1', dpd30_plus_principal: '0' };
    expect(() => parseSegmentTrendRows(Array.from({ length: MAX_SEGMENT_TREND_ROWS + 1 }, () => row))).toThrow();
    expect(() => parseSegmentTrendRows([{ ...row, dimension: 'age' }])).toThrow('Not a portfolio dimension');
    expect(() => parseRollTrendRows(Array.from({ length: MAX_ROLL_MONTHS + 1 }, () => ({ period: '202510', exposure: '1', rolled: '0' })))).toThrow();
  });
});
