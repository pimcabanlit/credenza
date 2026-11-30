// The page's reads, off the database: each statement's text and bound values, parsing rows as Forge
// SQL returns them, and the curves and default comparison added up from cohort rows. The same
// statements run on a real TiDB in test/integration/reads.test.ts.

import { describe, expect, it } from 'vitest';
import { AGGREGATE_MOBS, buildCohortAggregates, HEADLINE_MOB } from '../src/analysis/aggregates';
import { DEFAULT_CONFIG } from '../src/generator/config';
import { generatePortfolio } from '../src/generator/generator';
import { cdrAt } from '../src/metrics/cdr';
import {
  cohortCurveQuery,
  cohortGroups,
  curveFor,
  defaultComparison,
  MAX_CURVE_ROWS,
  parseCurveRows,
  pointAt,
  type CohortCurveRow,
  type CurveRow,
} from '../src/sql/curves';
import {
  bucketQuery,
  cohortsFor,
  exceptionRefsQuery,
  limitClause,
  MAX_EXCEPTION_REFS,
  MAX_SEGMENTS,
  parseBuckets,
  parseExceptionRefs,
  parsePolicyMix,
  policyMixQuery,
  sqlNumber,
  TooManyRowsError,
  type Statement,
} from '../src/sql/queries';
import type { LoanSummary } from '../src/types';

const asOf = DEFAULT_CONFIG.asOfPeriod;
const book: LoanSummary[] = [...generatePortfolio()].map((l) => l.summary);
const inGroup = (group: string) => {
  const cohorts = new Set(cohortsFor(group));
  return book.filter((l) => cohorts.has(l.origination.cohort));
};

/** The whole-cohort rows of cohort_default_agg, as the curve query returns them from Forge SQL. */
const stored: CurveRow[] = buildCohortAggregates(book, asOf)
  .filter((r) => r.dimension === 'all')
  .map((r) => ({
    cohort: r.cohort,
    months_on_book: r.monthsOnBook,
    loans: String(r.loans),
    exposure: r.exposure.toFixed(2),
    defaults: String(r.defaults),
    defaulted_exposure: r.defaultedExposure.toFixed(2),
  }));
const rows = parseCurveRows(stored);

/** Only `?` where a value goes, and as many values as placeholders. */
function expectBound(s: Statement): void {
  expect(s.query.split('?').length - 1).toBe(s.params.length);
  expect(s.query).not.toMatch(/'[^']*'|\b\d{4}Q[1-4]\b/);
}

describe('the curve query', () => {
  it('reads the whole-cohort rows in order, with every value bound and a limit one past the cap', () => {
    const s = cohortCurveQuery();
    expectBound(s);
    expect(s.query).toMatch(/FROM cohort_default_agg/);
    expect(s.query).toMatch(new RegExp(`ORDER BY cohort, months_on_book\\s+LIMIT ${MAX_CURVE_ROWS + 1}$`));
    expect(s.params).toEqual(['all', 'all']);
  });

  it('parses DECIMAL text and refuses a value that is not a number, or a result cut short', () => {
    expect(rows).toHaveLength(stored.length);
    expect(rows[0]).toMatchObject({ cohort: '2022Q1', monthsOnBook: 3 });
    expect(() => parseCurveRows([{ ...stored[0]!, exposure: 'abc' }])).toThrow('exposure is not a number');
    expect(() => parseCurveRows([{ ...stored[0]!, exposure: null as never }])).toThrow('exposure is not a number');
    expect(() => parseCurveRows(Array.from({ length: MAX_CURVE_ROWS + 1 }, () => stored[0]!))).toThrow(TooManyRowsError);
  });
});

describe('a curve from cohort rows', () => {
  const groups = cohortGroups(rows);

  it('lists the years and quarters of the book', () => {
    expect(groups.years).toEqual(['2022', '2023', '2024', '2025']);
    expect(groups.quarters).toHaveLength(15);
    expect(groups.quarters[0]).toBe('2022Q1');
  });

  it.each(['2022', '2023', '2024', '2025', '2024Q1', '2025Q3'])('gives %s the CDR cdrAt gives at every month stored', (group) => {
    const curve = curveFor(rows, group);
    for (const m of AGGREGATE_MOBS) {
      const expected = cdrAt(inGroup(group), m, asOf);
      const point = pointAt(curve, m);
      if (expected === null) {
        expect(point, `${group} at ${m}`).toBeNull();
      } else {
        expect(point?.cdr, `${group} at ${m}`).toBeCloseTo(expected.cdr, 12);
        expect(point).toMatchObject({ loans: expected.loans, defaults: expected.defaults });
      }
    }
  });

  it('has no point where no loan of the group has reached the month', () => {
    expect(pointAt(curveFor(rows, '2024'), 24)).toBeNull();
    expect(curveFor(rows, '2025').map((p) => p.monthsOnBook)).toEqual([3, 6, 9]);
    expect(curveFor(rows, '2021')).toEqual([]);
  });

  it('refuses a group that is not a year or a quarter', () => {
    expect(() => curveFor(rows, '2024Q5')).toThrow('Invalid cohort');
    expect(() => curveFor(rows, "2024' OR 1=1")).toThrow('Invalid cohort');
  });
});

describe('the comparison the page opens on', () => {
  const only = (years: string[]): CohortCurveRow[] => rows.filter((r) => years.includes(r.cohort.slice(0, 4)));

  it('is the latest year observed for 12 months against the one before it, from the data', () => {
    expect(defaultComparison(rows)).toEqual({ target: '2024', baseline: '2023', monthsOnBook: HEADLINE_MOB });
    expect(defaultComparison(rows, 9)).toEqual({ target: '2025', baseline: '2024', monthsOnBook: 9 });
    expect(defaultComparison(rows, 24)).toEqual({ target: '2023', baseline: '2022', monthsOnBook: 24 });
  });

  it('skips a year the book lacks, and is null with fewer than two years observed', () => {
    expect(defaultComparison(only(['2022', '2024', '2025']))).toEqual({ target: '2024', baseline: '2022', monthsOnBook: 12 });
    expect(defaultComparison(only(['2024', '2025']))).toBeNull();
    expect(defaultComparison([])).toBeNull();
  });
});

describe('the grouped queries', () => {
  it('ask for one row past the cap on segments, and refuse a result past it', () => {
    const s = bucketQuery(['2024Q1', '2024Q2'], 'channel', { riskBand: 'C' }, 12);
    expectBound(s);
    expect(s.query).toMatch(new RegExp(`LIMIT ${MAX_SEGMENTS + 1}$`));
    expect(s.params).toEqual([12, 12, '2024Q1', '2024Q2', 12, 'C']);
    const row = { segment: 'X', loans: '1', exposure: '1.00', defaults: '0', defaulted: '0.00' };
    expect(() => parseBuckets(Array.from({ length: MAX_SEGMENTS + 1 }, (_, i) => ({ ...row, segment: `S${i}` })))).toThrow(TooManyRowsError);
  });

  it('read the policy versions of a segment with every value bound', () => {
    const s = policyMixQuery(['2024Q2', '2024Q1'], { riskBand: 'C', channel: 'WEBI' }, 12);
    expectBound(s);
    expect(s.query).toMatch(new RegExp(`GROUP BY o\\.policy_version\\s+ORDER BY o\\.policy_version\\s+LIMIT ${MAX_SEGMENTS + 1}$`));
    expect(s.params).toEqual(['2024Q1', '2024Q2', 12, 'C', 'WEBI']);
    expect(() => policyMixQuery(['2024Q1'], { riskBand: 'C' }, 0)).toThrow('positive integer');
    expect(() => policyMixQuery(['2024Q1'], { ['band; DROP' as never]: 'C' }, 12)).toThrow('Unknown dimension');
  });

  it('parse the policy mix as Forge SQL returns it', () => {
    expect(parsePolicyMix([{ policy_version: 'UL-v3', loans: '12', exposure: '1234.50', exceptions: '3' }])).toEqual([
      { policyVersion: 'UL-v3', loans: 12, exposure: 1234.5, exceptions: 3 },
    ]);
    expect(() => parsePolicyMix([{ policy_version: 'UL-v3', loans: '', exposure: '1', exceptions: '0' }])).toThrow('loans is not a number');
  });

  it('read the exception numbers of a segment, bound, distinct, ordered and capped', () => {
    const s = exceptionRefsQuery(['2024Q2', '2024Q1'], { channel: 'WEBI', riskBand: 'C' }, 12);
    expectBound(s);
    expect(s.query).toMatch(/^SELECT DISTINCT o\.exception_ref/);
    expect(s.query).toContain('o.exception_ref IS NOT NULL');
    expect(s.query).toMatch(new RegExp(`ORDER BY o\\.exception_ref\\s+LIMIT ${MAX_EXCEPTION_REFS + 1}$`));
    expect(s.params).toEqual(['2024Q1', '2024Q2', 12, 'WEBI', 'C']);
    expect(() => exceptionRefsQuery(['2024Q1'], {}, 0)).toThrow('positive integer');
    expect(() => exceptionRefsQuery(['2024Q1'], { ['band; DROP' as never]: 'C' }, 12)).toThrow('Unknown dimension');
  });

  it('parse the exception numbers: at most the cap, whether there are more, and old numbers left out', () => {
    const rows = Array.from({ length: MAX_EXCEPTION_REFS + 1 }, (_, i) => ({ exception_ref: `CRX-24Q1-${String(i).padStart(7, '0')}` }));
    const parsed = parseExceptionRefs(rows);
    expect(parsed.refs).toHaveLength(MAX_EXCEPTION_REFS);
    expect(parsed.more).toBe(true);
    expect(parseExceptionRefs([{ exception_ref: 'CRX-24Q1-0000001' }, { exception_ref: 'CRX-1045' }, { exception_ref: null }])).toEqual({
      refs: ['CRX-24Q1-0000001'],
      more: false,
      old: 2,
    });
  });

  it('write a limit only from a positive whole number', () => {
    expect(limitClause(64)).toBe('LIMIT 65');
    expect(() => limitClause(0)).toThrow('positive whole number');
    expect(() => limitClause(1.5)).toThrow('positive whole number');
  });

  it('read numbers only from numbers or numeric text', () => {
    expect(sqlNumber('12.50', 'x')).toBe(12.5);
    expect(sqlNumber(3, 'x')).toBe(3);
    expect(() => sqlNumber(' ', 'x')).toThrow('x is not a number');
    expect(() => sqlNumber(null as never, 'x')).toThrow('x is not a number');
  });
});
