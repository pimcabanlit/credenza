import { observedMonths } from '../metrics/cdr';
import type { Cohort, LoanSummary, Period, SegmentDimension } from '../types';
import { segmentValue } from './segments';

/** Months on book the cohort table precomputes. */
export const AGGREGATE_MOBS = [3, 6, 9, 12, 18, 24] as const;

/**
 * The headline horizon: CDR at 12 months on book (CDR12), the figure the investigation opens on and
 * the month the page compares cohorts at unless the analyst picks another.
 */
export const HEADLINE_MOB = 12;

/** Dimensions the cohort table precomputes, besides the whole cohort ('all'). */
export const AGGREGATE_DIMENSIONS: readonly SegmentDimension[] = [
  'riskBand',
  'channel',
  'product',
  'policyVersion',
  'incomeVerified',
  'dtiBand',
];

/** One row of `cohort_default_agg`: CDR for one cohort, one segment, one month on book. */
export interface CohortDefaultAggregate {
  cohort: Cohort;
  dimension: SegmentDimension | 'all';
  segment: string;
  monthsOnBook: number;
  loans: number;
  exposure: number;
  defaults: number;
  defaultedExposure: number;
  cdr: number;
}

interface Acc {
  loans: number;
  exposure: number;
  defaults: number;
  defaultedExposure: number;
}

/**
 * Precompute balance-weighted CDR by cohort, segment and month on book, so the
 * Jira page and the agent can read curves without scanning the loan tables
 * (Forge SQL SELECTs are limited to a few seconds).
 */
export function buildCohortAggregates(
  loans: Iterable<LoanSummary>,
  asOf: Period,
  mobs: readonly number[] = AGGREGATE_MOBS,
  dimensions: readonly SegmentDimension[] = AGGREGATE_DIMENSIONS,
): CohortDefaultAggregate[] {
  const acc = new Map<string, Acc>();
  const add = (cohort: Cohort, dimension: string, segment: string, mob: number, loan: LoanSummary): void => {
    const key = `${cohort}|${dimension}|${segment}|${mob}`;
    const a = acc.get(key) ?? { loans: 0, exposure: 0, defaults: 0, defaultedExposure: 0 };
    const w = loan.origination.originalPrincipal;
    a.loans += 1;
    a.exposure += w;
    if (loan.defaultLoanAge !== null && loan.defaultLoanAge <= mob) {
      a.defaults += 1;
      a.defaultedExposure += w;
    }
    acc.set(key, a);
  };

  for (const loan of loans) {
    const observed = observedMonths(loan, asOf);
    const cohort = loan.origination.cohort;
    for (const mob of mobs) {
      if (observed < mob) continue;
      add(cohort, 'all', 'all', mob, loan);
      for (const d of dimensions) add(cohort, d, segmentValue(loan.origination, d), mob, loan);
    }
  }

  const rows: CohortDefaultAggregate[] = [];
  for (const [key, a] of acc) {
    const [cohort, dimension, segment, mob] = key.split('|') as [string, string, string, string];
    rows.push({
      cohort,
      dimension: dimension as CohortDefaultAggregate['dimension'],
      segment,
      monthsOnBook: Number(mob),
      ...a,
      cdr: a.exposure === 0 ? 0 : a.defaultedExposure / a.exposure,
    });
  }
  rows.sort(
    (x, y) =>
      x.cohort.localeCompare(y.cohort) ||
      x.dimension.localeCompare(y.dimension) ||
      x.segment.localeCompare(y.segment) ||
      x.monthsOnBook - y.monthsOnBook,
  );
  return rows;
}
