import { describe, expect, it } from 'vitest';
import {
  bucketLoans,
  cdrChangeBySegment,
  decomposeChange,
  drillDown,
  drillDownFrom,
  DRILL_DEFAULTS,
  memorySource,
  NoObservedLoansError,
  rankDrivers,
  segmentCdr,
  twoProportionZ,
  type BucketSource,
} from '../src/analysis/drilldown';
import { parseBuckets } from '../src/sql/queries';
import { buildCohortAggregates } from '../src/analysis/aggregates';
import { dtiBand, matchesFilter } from '../src/analysis/segments';
import { DEFAULT_CONFIG } from '../src/generator/config';
import { generatePortfolio } from '../src/generator/generator';
import { cdrAt } from '../src/metrics/cdr';
import { SEGMENT_DIMENSIONS, type LoanSummary } from '../src/types';
import { summary } from './fixtures';

const asOf = DEFAULT_CONFIG.asOfPeriod;
const book = (seed: number): LoanSummary[] => [...generatePortfolio({ ...DEFAULT_CONFIG, seed })].map((l) => l.summary);
const year = (loans: LoanSummary[], y: number) => loans.filter((l) => l.origination.cohort.startsWith(String(y)));
const main = book(DEFAULT_CONFIG.seed);

describe('segments', () => {
  it('bands DTI', () => {
    expect([0.1, 0.3, 0.45, 0.5].map(dtiBand)).toEqual(['<30%', '30-40%', '40-50%', '50%+']);
  });
  it('matches filters on every given dimension', () => {
    const o = summary().origination;
    expect(matchesFilter(o, { riskBand: 'C', channel: 'WEBI', dtiBand: '30-40%' })).toBe(true);
    expect(matchesFilter(o, { riskBand: 'C', channel: 'BRCH' })).toBe(false);
    expect(matchesFilter(o, {})).toBe(true);
  });
});

describe('twoProportionZ', () => {
  it('is zero for equal rates and signed by direction', () => {
    expect(twoProportionZ(10, 100, 10, 100)).toBe(0);
    expect(twoProportionZ(20, 100, 10, 100)).toBeGreaterThan(1.9);
    expect(twoProportionZ(10, 100, 20, 100)).toBeLessThan(-1.9);
    expect(twoProportionZ(1, 0, 1, 10)).toBe(0);
  });
});

describe('cdrChangeBySegment', () => {
  it('splits a hand-worked change exactly into rate and mix', () => {
    // Baseline: A 100k (0 defaults), B 100k (10k). Target: A 100k (0), B 300k (60k).
    const baseline = [
      summary({ o: { loanId: 'b1', riskBand: 'A', originalPrincipal: 100_000 } }),
      summary({ o: { loanId: 'b2', riskBand: 'B', originalPrincipal: 90_000 } }),
      summary({ o: { loanId: 'b3', riskBand: 'B', originalPrincipal: 10_000 }, defaultLoanAge: 2 }),
    ];
    const target = [
      summary({ o: { loanId: 't1', riskBand: 'A', originalPrincipal: 100_000 } }),
      summary({ o: { loanId: 't2', riskBand: 'B', originalPrincipal: 240_000 } }),
      summary({ o: { loanId: 't3', riskBand: 'B', originalPrincipal: 60_000 }, defaultLoanAge: 2 }),
    ];
    const r = cdrChangeBySegment(target, baseline, 'riskBand', 3, '202312');
    expect(r.baselineCdr).toBeCloseTo(0.05);
    expect(r.targetCdr).toBeCloseTo(0.15);
    const b = r.segments.find((s) => s.segment === 'B')!;
    expect(b.rateEffect).toBeCloseTo(0.5 * (0.2 - 0.1));
    expect(b.mixEffect).toBeCloseTo((0.75 - 0.5) * (0.2 - 0.15));
    const a = r.segments.find((s) => s.segment === 'A')!;
    expect(a.mixEffect).toBeCloseTo((0.25 - 0.5) * (0 - 0.15));
    expect(r.segments.reduce((s, x) => s + x.contribution, 0)).toBeCloseTo(r.delta, 12);
  });

  it('adds up to the total change for every dimension of the generated book', () => {
    for (const d of SEGMENT_DIMENSIONS) {
      const r = cdrChangeBySegment(year(main, 2024), year(main, 2023), d, 12, asOf);
      expect(r.segments.reduce((s, x) => s + x.contribution, 0)).toBeCloseTo(r.delta, 10);
    }
  });

  it('throws when a group has no loans observed that long', () => {
    expect(() => cdrChangeBySegment(year(main, 2025), year(main, 2023), 'riskBand', 12, asOf)).toThrow(NoObservedLoansError);
  });

  it('gives the same result from counts as a database returns them (strings, any row order)', () => {
    const asRows = (loans: LoanSummary[]) =>
      [...bucketLoans(loans, 'channel', 12, asOf)]
        .map(([segment, c]) => ({ segment, loans: String(c.loans), exposure: c.exposure.toFixed(2), defaults: String(c.defaults), defaulted: c.defaulted.toFixed(2) }))
        .reverse();
    const fromRows = decomposeChange(parseBuckets(asRows(year(main, 2024))), parseBuckets(asRows(year(main, 2023))), 'channel', 12);
    expect(fromRows).toEqual(cdrChangeBySegment(year(main, 2024), year(main, 2023), 'channel', 12, asOf));
  });
});

describe('drillDownFrom', () => {
  it('stops with no steps when a group has no loans observed that long', async () => {
    expect(await drillDown(year(main, 2025), year(main, 2023), 12, asOf)).toEqual([]);
  });

  it('passes on any other failure instead of returning a shorter path', async () => {
    const memory = memorySource(year(main, 2024), year(main, 2023), 12, asOf);
    let calls = 0;
    const failing: BucketSource = {
      buckets(side, dimension, filter) {
        calls += 1;
        if (Object.keys(filter).length > 0) throw new Error('query timed out');
        return memory.buckets(side, dimension, filter);
      },
    };
    await expect(drillDownFrom(failing, 12)).rejects.toThrow('query timed out');
    expect(calls).toBeGreaterThan(0);
  });
});

describe('planted story: UL-v3 relaxed band C web lending in April 2024', () => {
  it('shows a higher 12-month CDR for the 2024 cohort than 2023', () => {
    const c23 = cdrAt(year(main, 2023), 12, asOf)!.cdr;
    const c24 = cdrAt(year(main, 2024), 12, asOf)!.cdr;
    expect(c24 - c23).toBeGreaterThan(0.005);
  });

  it('ranks band C or web as the top driver', () => {
    const top = rankDrivers(year(main, 2024), year(main, 2023), 12, asOf)[0]!;
    expect(['riskBand=C', 'channel=WEBI']).toContain(`${top.dimension}=${top.segment}`);
  });

  it.each([DEFAULT_CONFIG.seed, 1, 2])('drills down to band C, web, stated income (seed %i)', async (seed) => {
    const loans = seed === DEFAULT_CONFIG.seed ? main : book(seed);
    const steps = await drillDown(year(loans, 2024), year(loans, 2023), 12, asOf);
    const path = steps.map((s) => `${s.driver.dimension}=${s.driver.segment}`);
    expect(new Set(path)).toEqual(new Set(['riskBand=C', 'channel=WEBI', 'incomeVerified=NVRF']));
    expect(steps.at(-1)!.filter).toEqual({ riskBand: 'C', channel: 'WEBI', incomeVerified: 'NVRF' });
    for (const s of steps) {
      expect(s.driver.zScore).toBeGreaterThanOrEqual(2);
      expect(s.driver.lift).toBeGreaterThanOrEqual(1.25);
    }
  });

  it("splits each step's contribution into its rate and mix effects", async () => {
    const steps = await drillDown(year(main, 2024), year(main, 2023), 12, asOf);
    for (const { driver } of steps) {
      expect(driver.rateEffect + driver.mixEffect).toBeCloseTo(driver.contribution, 15);
    }
    // Web lending grew, so its first step carries a mix effect as well as a rate effect.
    expect(Math.abs(steps[0]!.driver.mixEffect)).toBeGreaterThan(0);
  });

  it('uses the thresholds it exports when none are given', async () => {
    const loans = [year(main, 2024), year(main, 2023)] as const;
    expect(await drillDown(...loans, 12, asOf)).toEqual(await drillDown(...loans, 12, asOf, { ...DRILL_DEFAULTS }));
    expect(DRILL_DEFAULTS).toEqual({ depth: 3, minShare: 0.25, minBaselineWeight: 0.02, minZ: 2, minLift: 1.25 });
  });

  it('finds nothing to drill into when the two groups behave the same', async () => {
    expect(await drillDown(year(main, 2022), year(main, 2022), 12, asOf)).toEqual([]);
  });

  it('never drills by policy version or any protected attribute', async () => {
    const steps = await drillDown(year(main, 2024), year(main, 2023), 12, asOf, { depth: 8, minShare: 0, minZ: -Infinity, minLift: 0 });
    expect(steps.map((s) => s.driver.dimension)).not.toContain('policyVersion');
    expect(SEGMENT_DIMENSIONS).not.toContain('age' as never);
    expect(SEGMENT_DIMENSIONS).not.toContain('gender' as never);
  });

  it('segmentCdr agrees with cdrAt on the filtered loans', () => {
    const filter = { riskBand: 'C', channel: 'WEBI' } as const;
    const loans = year(main, 2024);
    expect(segmentCdr(loans, filter, 12, asOf)).toBe(cdrAt(loans.filter((l) => matchesFilter(l.origination, filter)), 12, asOf)!.cdr);
  });
});

describe('buildCohortAggregates', () => {
  const rows = buildCohortAggregates(main, asOf);

  it('matches cdrAt for the whole cohort and for a segment', () => {
    const q = main.filter((l) => l.origination.cohort === '2023Q2');
    const all = rows.find((r) => r.cohort === '2023Q2' && r.dimension === 'all' && r.monthsOnBook === 12)!;
    const expected = cdrAt(q, 12, asOf)!;
    expect(all).toMatchObject({ loans: expected.loans, defaults: expected.defaults });
    expect(all.cdr).toBeCloseTo(expected.cdr, 12);
    const band = rows.find((r) => r.cohort === '2023Q2' && r.dimension === 'riskBand' && r.segment === 'C' && r.monthsOnBook === 6)!;
    expect(band.cdr).toBeCloseTo(cdrAt(q.filter((l) => l.origination.riskBand === 'C'), 6, asOf)!.cdr, 12);
  });

  it('has unique keys and no rows for months not yet observed', () => {
    const keys = rows.map((r) => `${r.cohort}|${r.dimension}|${r.segment}|${r.monthsOnBook}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(rows.some((r) => r.cohort === '2025Q3' && r.monthsOnBook === 3)).toBe(true);
    expect(rows.some((r) => r.cohort === '2025Q3' && r.monthsOnBook === 6)).toBe(false);
  });
});
