// An in-memory stand-in for Forge SQL that answers the investigation's reads for a generated book:
// the latest seed run, the curves (the whole-cohort rows of cohort_default_agg) and the drill-down's
// grouped counts, worked out with core's bucketLoans from the statement's own columns and bound
// values. Core's integration tests hold the real queries on TiDB to the same in-memory figures, so
// this tests the app's side of the drill-down without a database. Anything else throws.

import {
  buildCohortAggregates,
  bucketLoans,
  DIMENSION_COLUMNS,
  matchesFilter,
  type BucketRow,
  type CurveRow,
  type GeneratorConfig,
  type LoanSummary,
  type SegmentDimension,
  type SegmentFilter,
  type SeedRunRow,
  type SqlRunner,
  type Statement,
} from '@credenza/core';

const DIMENSION_OF = new Map(Object.entries(DIMENSION_COLUMNS).map(([d, c]) => [c, d as SegmentDimension]));

export interface FakeBookDb {
  runner: SqlRunner;
  /** Every read, in order. */
  reads: Statement[];
}

export function fakeBookDb(config: GeneratorConfig, loans: readonly LoanSummary[], status = 'DONE'): FakeBookDb {
  const run: SeedRunRow = {
    run_id: 'run-1',
    seed: config.seed,
    first_origination_period: config.firstOriginationPeriod,
    last_origination_period: config.lastOriginationPeriod,
    as_of_period: config.asOfPeriod,
    loans_per_month: config.loansPerMonth,
    chunks_total: 15,
    status,
    started_at: '2026-11-30 05:00:00',
    finished_at: status === 'RUNNING' ? null : '2026-11-30 05:05:18',
  };
  const curveRows: CurveRow[] = buildCohortAggregates(loans, config.asOfPeriod)
    .filter((r) => r.dimension === 'all')
    .map((r) => ({
      cohort: r.cohort,
      months_on_book: r.monthsOnBook,
      loans: String(r.loans),
      exposure: r.exposure.toFixed(2),
      defaults: String(r.defaults),
      defaulted_exposure: r.defaultedExposure.toFixed(2),
    }));

  function buckets(s: Statement): BucketRow[] {
    const segmentColumn = /SELECT o\.(\w+) AS segment/.exec(s.query)?.[1];
    const dimension = segmentColumn ? DIMENSION_OF.get(segmentColumn) : undefined;
    const cohortCount = (/o\.cohort IN \(([?, ]+)\)/.exec(s.query)?.[1] ?? '').split('?').length - 1;
    const filterColumns = [...s.query.matchAll(/AND o\.(\w+) = \?/g)].map((m) => DIMENSION_OF.get(m[1]!));
    if (!dimension || cohortCount === 0 || filterColumns.some((d) => d === undefined)) throw new Error(`Unexpected bucket query: ${s.query}`);
    const [mob] = s.params as number[];
    const cohorts = new Set(s.params.slice(2, 2 + cohortCount) as string[]);
    const values = s.params.slice(3 + cohortCount) as string[];
    const filter: SegmentFilter = Object.fromEntries(filterColumns.map((d, i) => [d!, values[i]!]));
    const inScope = loans.filter((l) => cohorts.has(l.origination.cohort) && matchesFilter(l.origination, filter));
    return [...bucketLoans(inScope, dimension, mob!, config.asOfPeriod)]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([segment, c]) => ({ segment, loans: String(c.loans), exposure: c.exposure.toFixed(2), defaults: String(c.defaults), defaulted: c.defaulted.toFixed(2) }));
  }

  const reads: Statement[] = [];
  return {
    reads,
    runner: {
      write: async () => {
        throw new Error('The investigation never writes');
      },
      read: async <T>(s: Statement) => {
        reads.push(s);
        if (/FROM seed_run/.test(s.query)) return [run] as T[];
        if (/FROM cohort_default_agg/.test(s.query)) return curveRows as T[];
        if (/FROM loan_origination o JOIN loan_outcome r/.test(s.query) && /AS segment/.test(s.query)) return buckets(s) as T[];
        throw new Error(`Unexpected read: ${s.query}`);
      },
    },
  };
}
