// An in-memory stand-in for Forge SQL that answers the Portfolio overview's reads (Phase 7, task 9) for a
// generated book: the latest seed run, the trend, a month by risk band, observed PD12, the curves, the CDR grid
// and the rows behind a figure, each worked out by core's engine from the statement's own bound values, and
// returned as Forge SQL returns them (DECIMAL as text). Core's integration tests hold the real queries on TiDB
// to the same engine figures (test/integration/reads.test.ts), so this tests the app's side without a
// database. Anything else throws.

import {
  buildCohortAggregates,
  cdrByCohort,
  cdrGrid,
  monthByCohort,
  monthTotals,
  observedPd12,
  portfolioMonths,
  portfolioSegmentMonths,
  segmentFigures,
  segmentMonthByCohort,
  type GeneratedLoan,
  type GeneratorConfig,
  type PortfolioSegmentDimension,
  type SeedRunRow,
  type SqlRunner,
  type Statement,
} from '@credenza/core';

export interface FakePortfolioDb {
  runner: SqlRunner;
  /** Every read, in order. */
  reads: Statement[];
  /** The latest load as `seed_run` holds it; a test may change it, as a load started again would. */
  run: SeedRunRow;
  /** Called before each read is answered, to change the book between reads. */
  beforeRead?: (s: Statement) => void;
}

const money = (x: number) => x.toFixed(2);

export function fakePortfolioDb(config: GeneratorConfig, book: readonly GeneratedLoan[], status = 'DONE'): FakePortfolioDb {
  const asOf = config.asOfPeriod;
  const summaries = book.map((l) => l.summary);
  const months = portfolioMonths(book);
  const segmentMonths = portfolioSegmentMonths(book);
  const run: SeedRunRow = {
    run_id: 'run-1',
    seed: config.seed,
    first_origination_period: config.firstOriginationPeriod,
    last_origination_period: config.lastOriginationPeriod,
    as_of_period: asOf,
    loans_per_month: config.loansPerMonth,
    chunks_total: 15,
    status,
    started_at: '2026-12-03 02:09:45',
    finished_at: status === 'RUNNING' ? null : '2026-12-03 02:14:18',
  };
  const curveRows = buildCohortAggregates(summaries, asOf)
    .filter((r) => r.dimension === 'all')
    .map((r) => ({ cohort: r.cohort, months_on_book: r.monthsOnBook, loans: String(r.loans), exposure: money(r.exposure), defaults: String(r.defaults), defaulted_exposure: money(r.defaultedExposure) }));
  const cohortMonthRow = (r: ReturnType<typeof monthByCohort>[number]) => ({
    cohort: r.cohort,
    loans_outstanding: r.loansOutstanding,
    outstanding_principal: money(r.outstandingPrincipal),
    dpd30_plus_principal: money(r.dpd30PlusPrincipal),
    non_performing_principal: money(r.nonPerformingPrincipal),
    new_defaults: String(r.newDefaults),
    new_default_ead: money(r.newDefaultEad),
  });
  const cdrRow = (r: { loans: number; exposure: number; defaults: number; defaultedExposure: number }) => ({
    loans: r.loans,
    exposure: money(r.exposure),
    defaults: String(r.defaults),
    defaulted_exposure: money(r.defaultedExposure),
  });

  const answer = (s: Statement): unknown[] => {
    const p = s.params as (string | number)[];
    if (/FROM seed_run/.test(s.query)) return [{ ...db.run }];
    if (/FROM portfolio_month_agg\nGROUP BY period/.test(s.query)) {
      return monthTotals(months).map((m) => ({
        period: m.period,
        loans_outstanding: m.loansOutstanding,
        outstanding_principal: money(m.outstandingPrincipal),
        dpd30_plus_principal: money(m.dpd30PlusPrincipal),
        non_performing_principal: money(m.nonPerformingPrincipal),
        new_defaults: String(m.newDefaults),
        new_default_ead: money(m.newDefaultEad),
        recovered: money(m.recovered),
      }));
    }
    if (/^SELECT segment, .*FROM portfolio_segment_month_agg\nWHERE period = \? AND dimension = \?\nGROUP BY segment/s.test(s.query)) {
      return segmentFigures(segmentMonths, p[1] as PortfolioSegmentDimension, String(p[0])).map((f) => ({
        segment: f.segment,
        loans_outstanding: f.loansOutstanding,
        outstanding_principal: money(f.outstandingPrincipal),
        dpd30_plus_principal: money(f.dpd30PlusPrincipal),
        non_performing_principal: money(f.nonPerformingPrincipal),
        new_defaults: String(f.newDefaults),
        new_default_ead: money(f.newDefaultEad),
      }));
    }
    if (/^SELECT cohort, .*FROM portfolio_month_agg\nWHERE period = \?\nORDER BY cohort/s.test(s.query)) return monthByCohort(months, String(p[0])).map(cohortMonthRow);
    if (/^SELECT cohort, .*FROM portfolio_segment_month_agg\nWHERE period = \? AND dimension = \? AND segment = \?\nORDER BY cohort/s.test(s.query)) {
      return segmentMonthByCohort(segmentMonths, p[1] as PortfolioSegmentDimension, String(p[2]), String(p[0])).map(cohortMonthRow);
    }
    if (/^SELECT o\.risk_band, COUNT\(\*\) AS performing/.test(s.query)) {
      const at = String(p[0]);
      return Object.entries(observedPd12(summaries, at, asOf))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([band, c]) => ({ risk_band: band, performing: c.performing, defaults: String(c.defaults) }));
    }
    if (/^SELECT o\.product, o\.risk_band, COUNT\(\*\) AS loans/.test(s.query)) {
      const mob = Number(p[0]);
      const year = String(p[2]).slice(0, 4);
      return cdrGrid(summaries, year, mob, asOf).cells.map((c) => ({ product: c.product, risk_band: c.riskBand, ...cdrRow(c) }));
    }
    if (/^SELECT o\.cohort, COUNT\(\*\) AS loans/.test(s.query)) {
      const mob = Number(p[0]);
      const year = String(p[2]).slice(0, 4);
      const [product, riskBand] = p.slice(-3, -1).map(String);
      return cdrByCohort(summaries, year, mob, asOf, { product: product!, riskBand: riskBand! }).map((r) => ({ cohort: r.cohort, ...cdrRow(r) }));
    }
    if (/FROM cohort_default_agg/.test(s.query)) return curveRows;
    throw new Error(`Unexpected read: ${s.query}`);
  };

  const reads: Statement[] = [];
  const db: FakePortfolioDb = {
    reads,
    run,
    runner: {
      read: async <T>(s: Statement) => {
        reads.push(s);
        db.beforeRead?.(s);
        return answer(s) as T[];
      },
      write: async (s: Statement) => {
        throw new Error(`Unexpected write: ${s.query}`);
      },
    },
  };
  return db;
}
