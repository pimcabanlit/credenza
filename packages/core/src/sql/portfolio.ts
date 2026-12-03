/**
 * The portfolio overview's reads (docs/build-plan.md, Phase 7, task 8), from the stored tables only: each a
 * statement with bound parameters and a parser into the shapes `analysis/overview.ts` gives from the
 * generated book. Each asks for one row past its cap and refuses past it. Pure: the caller runs them
 * through its `SqlRunner`.
 *
 * - `portfolioTrendQuery`: every month's totals over cohorts, from `portfolio_month_agg`.
 * - `segmentFiguresQuery`: one month's figures by risk band, product or channel, from
 *   `portfolio_segment_month_agg` on `idx_segment_month_period`.
 * - `recoveryQuery`: the 12-month recovery rate, from `loan_outcome`.
 * - `observedPd12Query`: observed PD12 by risk band, from `loan_origination` joined to `loan_outcome`.
 * - `cdrGridQuery`: CDR at months on book by product and risk band for a group of cohorts, from the same two.
 *
 * And the rows behind a figure (task 9), so the page can open them:
 * - `monthByCohortQuery`: one month by cohort quarter, for the whole book or one risk band.
 * - `cdrCellQuery`: one cell of the CDR grid by cohort quarter.
 *
 * And the emerging risk signals' inputs (task 10, `analysis/signals.ts`):
 * - `segmentTrendQuery`: each month's principal and 30+ DPD principal by risk band, product and channel.
 * - `rollTrendQuery`: each month's current principal and what rolled to 30 to 59 days past due.
 */
import {
  byProductAndBand,
  withAll,
  withRates,
  withShares,
  type CdrGrid,
  type CohortCdrRow,
  type CohortMonthRow,
  type MonthTotals,
  type Pd12Figures,
  type RecoveryFigures,
  type SegmentFigures,
} from '../analysis/overview';
import type { PdCell } from '../metrics/pd';
import { addMonths } from '../period';
import { PRODUCTS, RISK_BANDS, type Period } from '../types';
import { cohortsFor, limitClause, sqlNumber, TooManyRowsError, type Statement } from './queries';
import type { RollRateRow, SegmentRateRow } from '../analysis/signals';
import { PORTFOLIO_SEGMENT_DIMENSIONS, type PortfolioSegmentDimension } from './rows';

type SqlCell = number | string;

/** The most months the trend reads: 50 years. */
export const MAX_TREND_MONTHS = 600;
/** The most segments of one dimension in one month. */
export const MAX_PORTFOLIO_SEGMENTS = 50;
/** The most risk bands observed PD12 groups by. */
export const MAX_PD_BANDS = 20;
/** The most product and risk band cells in the CDR grid. */
export const MAX_GRID_CELLS = 200;

const PERIOD = /^\d{4}(0[1-9]|1[0-2])$/;

function checkPeriod(period: string): Period {
  if (!PERIOD.test(period)) throw new Error(`Invalid period "${period}", expected YYYYMM`);
  return period;
}

/** Every month's totals, summed over cohorts, oldest first. */
export function portfolioTrendQuery(): Statement {
  return {
    query: `SELECT period, SUM(loans_outstanding) AS loans_outstanding, SUM(outstanding_principal) AS outstanding_principal,
  SUM(dpd30_principal + dpd60_principal + non_performing_principal) AS dpd30_plus_principal,
  SUM(non_performing_principal) AS non_performing_principal, SUM(new_defaults) AS new_defaults,
  SUM(new_default_ead) AS new_default_ead, SUM(recovered) AS recovered
FROM portfolio_month_agg
GROUP BY period
ORDER BY period
${limitClause(MAX_TREND_MONTHS)}`,
    params: [],
  };
}

export interface TrendRow {
  period: string;
  loans_outstanding: SqlCell;
  outstanding_principal: SqlCell;
  dpd30_plus_principal: SqlCell;
  non_performing_principal: SqlCell;
  new_defaults: SqlCell;
  new_default_ead: SqlCell;
  recovered: SqlCell;
}

export function parseTrendRows(rows: readonly TrendRow[]): MonthTotals[] {
  if (rows.length > MAX_TREND_MONTHS) throw new TooManyRowsError('months', MAX_TREND_MONTHS);
  return rows.map((r) =>
    withRates({
      period: checkPeriod(String(r.period)),
      loansOutstanding: sqlNumber(r.loans_outstanding, 'loans_outstanding'),
      outstandingPrincipal: sqlNumber(r.outstanding_principal, 'outstanding_principal'),
      dpd30PlusPrincipal: sqlNumber(r.dpd30_plus_principal, 'dpd30_plus_principal'),
      nonPerformingPrincipal: sqlNumber(r.non_performing_principal, 'non_performing_principal'),
      newDefaults: sqlNumber(r.new_defaults, 'new_defaults'),
      newDefaultEad: sqlNumber(r.new_default_ead, 'new_default_ead'),
      recovered: sqlNumber(r.recovered, 'recovered'),
    }),
  );
}

/** The latest month the book has, which the overview is as of: the last of the trend, never the clock. */
export const asOfOf = (months: readonly MonthTotals[]): Period | null => months.at(-1)?.period ?? null;

/** One month's figures by segment of one dimension, summed over cohorts. */
export function segmentFiguresQuery(dimension: PortfolioSegmentDimension, period: string): Statement {
  if (!PORTFOLIO_SEGMENT_DIMENSIONS.includes(dimension)) throw new Error(`Not a portfolio dimension: "${dimension}"`);
  return {
    query: `SELECT segment, SUM(loans_outstanding) AS loans_outstanding, SUM(outstanding_principal) AS outstanding_principal,
  SUM(dpd30_plus_principal) AS dpd30_plus_principal, SUM(non_performing_principal) AS non_performing_principal,
  SUM(new_defaults) AS new_defaults, SUM(new_default_ead) AS new_default_ead
FROM portfolio_segment_month_agg
WHERE period = ? AND dimension = ?
GROUP BY segment
ORDER BY segment
${limitClause(MAX_PORTFOLIO_SEGMENTS)}`,
    params: [checkPeriod(period), dimension],
  };
}

export interface SegmentRow {
  segment: string;
  loans_outstanding: SqlCell;
  outstanding_principal: SqlCell;
  dpd30_plus_principal: SqlCell;
  non_performing_principal: SqlCell;
  new_defaults: SqlCell;
  new_default_ead: SqlCell;
}

export function parseSegmentRows(rows: readonly SegmentRow[]): SegmentFigures[] {
  if (rows.length > MAX_PORTFOLIO_SEGMENTS) throw new TooManyRowsError('segments', MAX_PORTFOLIO_SEGMENTS);
  return withShares(
    rows.map((r) => ({
      segment: String(r.segment),
      loansOutstanding: sqlNumber(r.loans_outstanding, 'loans_outstanding'),
      outstandingPrincipal: sqlNumber(r.outstanding_principal, 'outstanding_principal'),
      dpd30PlusPrincipal: sqlNumber(r.dpd30_plus_principal, 'dpd30_plus_principal'),
      nonPerformingPrincipal: sqlNumber(r.non_performing_principal, 'non_performing_principal'),
      newDefaults: sqlNumber(r.new_defaults, 'new_defaults'),
      newDefaultEad: sqlNumber(r.new_default_ead, 'new_default_ead'),
    })),
  );
}

/** The 12-month recovery rate: every default whose 12 months after default are observed. One row. */
export function recoveryQuery(): Statement {
  return {
    query: `SELECT COUNT(*) AS defaults, COALESCE(SUM(ead), 0) AS ead, COALESCE(SUM(recovered_12m), 0) AS recovered
FROM loan_outcome
WHERE recovery_window_complete = ?`,
    params: [1],
  };
}

export interface RecoveryRow {
  defaults: SqlCell;
  ead: SqlCell;
  recovered: SqlCell;
}

export function parseRecoveryRows(rows: readonly RecoveryRow[]): RecoveryFigures {
  if (rows.length !== 1) throw new Error(`The recovery read gave ${rows.length} rows, not 1`);
  const r = rows[0]!;
  const ead = sqlNumber(r.ead, 'ead');
  const recovered = sqlNumber(r.recovered, 'recovered');
  return { defaults: sqlNumber(r.defaults, 'defaults'), ead, recovered, recoveryRate: ead === 0 ? 0 : recovered / ead };
}

/**
 * Observed PD12 from the start of `at`, by risk band: loans performing then (paying by `at`, not defaulted
 * by it, not closed before it), and of those, the ones that defaulted in the 12 months after. The same
 * rules as `isPerformingAt` and `observedPd12`. Months are YYYYMM text, so they compare in order.
 */
export function observedPd12Query(at: string): Statement {
  const start = checkPeriod(at);
  const end = addMonths(start, 12);
  return {
    query: `SELECT o.risk_band, COUNT(*) AS performing,
  SUM(CASE WHEN u.default_period > ? AND u.default_period <= ? THEN 1 ELSE 0 END) AS defaults
FROM loan_origination o
JOIN loan_outcome u ON u.loan_id = o.loan_id
WHERE o.first_payment_period <= ?
  AND (u.default_period IS NULL OR u.default_period > ?)
  AND (u.terminal_period IS NULL OR u.terminal_period >= ?)
GROUP BY o.risk_band
ORDER BY o.risk_band
${limitClause(MAX_PD_BANDS)}`,
    params: [start, end, start, start, start],
  };
}

export interface PdRow {
  risk_band: string;
  performing: SqlCell;
  defaults: SqlCell;
}

export function parsePdRows(at: string, rows: readonly PdRow[]): Pd12Figures {
  if (rows.length > MAX_PD_BANDS) throw new TooManyRowsError('risk bands', MAX_PD_BANDS);
  const byBand: Record<string, PdCell> = {};
  for (const r of rows) {
    const performing = sqlNumber(r.performing, 'performing');
    const defaults = sqlNumber(r.defaults, 'defaults');
    byBand[String(r.risk_band)] = { performing, defaults, pd: performing === 0 ? 0 : defaults / performing };
  }
  return withAll(checkPeriod(at), byBand);
}

/**
 * CDR at `monthsOnBook` by product and risk band for a year (`2024`) or quarter (`2024Q1`) of cohorts: original
 * principal of the loans observed that long that defaulted by then, over theirs. The same rules as `cdrAt`.
 */
export function cdrGridQuery(group: string, monthsOnBook: number): Statement {
  const cohorts = cohortsFor(group);
  if (!Number.isInteger(monthsOnBook) || monthsOnBook < 1 || monthsOnBook > 600) throw new Error('monthsOnBook must be a whole number from 1 to 600');
  return {
    query: `SELECT o.product, o.risk_band, COUNT(*) AS loans, SUM(o.original_principal) AS exposure,
  SUM(CASE WHEN u.default_loan_age IS NOT NULL AND u.default_loan_age <= ? THEN 1 ELSE 0 END) AS defaults,
  SUM(CASE WHEN u.default_loan_age IS NOT NULL AND u.default_loan_age <= ? THEN o.original_principal ELSE 0 END) AS defaulted_exposure
FROM loan_origination o
JOIN loan_outcome u ON u.loan_id = o.loan_id
WHERE o.cohort IN (${cohorts.map(() => '?').join(', ')}) AND u.observed_months >= ?
GROUP BY o.product, o.risk_band
ORDER BY o.product, o.risk_band
${limitClause(MAX_GRID_CELLS)}`,
    params: [monthsOnBook, monthsOnBook, ...cohorts, monthsOnBook],
  };
}

export interface GridRow {
  product: string;
  risk_band: string;
  loans: SqlCell;
  exposure: SqlCell;
  defaults: SqlCell;
  defaulted_exposure: SqlCell;
}

export function parseGridRows(group: string, monthsOnBook: number, rows: readonly GridRow[]): CdrGrid {
  if (rows.length > MAX_GRID_CELLS) throw new TooManyRowsError('grid cells', MAX_GRID_CELLS);
  const cells = rows.map((r) => {
    const exposure = sqlNumber(r.exposure, 'exposure');
    const defaultedExposure = sqlNumber(r.defaulted_exposure, 'defaulted_exposure');
    return {
      product: String(r.product),
      riskBand: String(r.risk_band),
      loans: sqlNumber(r.loans, 'loans'),
      exposure,
      defaults: sqlNumber(r.defaults, 'defaults'),
      defaultedExposure,
      cdr: exposure === 0 ? 0 : defaultedExposure / exposure,
    };
  });
  return { group, monthsOnBook, cells: cells.sort(byProductAndBand) };
}

/*
 * The rows behind a figure (Phase 7, task 9): what adds up to it, so the page can open it and anyone can
 * check it. The cap is the book's cohorts: 15 on the synthetic book, a hundred quarters at most.
 */

/** The most cohort quarters one figure's rows can hold. */
export const MAX_COHORT_ROWS = 100;

/**
 * One month's figures by cohort quarter: from `portfolio_month_agg` for the whole book, or from
 * `portfolio_segment_month_agg` (on `idx_segment_month_period`) for one risk band.
 */
export function monthByCohortQuery(period: string, riskBand?: string): Statement {
  const p = checkPeriod(period);
  if (riskBand === undefined) {
    return {
      query: `SELECT cohort, loans_outstanding, outstanding_principal, dpd30_principal + dpd60_principal + non_performing_principal AS dpd30_plus_principal,
  non_performing_principal, new_defaults, new_default_ead
FROM portfolio_month_agg
WHERE period = ?
ORDER BY cohort
${limitClause(MAX_COHORT_ROWS)}`,
      params: [p],
    };
  }
  if (!(RISK_BANDS as readonly string[]).includes(riskBand)) throw new Error(`Not a risk band: "${riskBand}"`);
  return {
    query: `SELECT cohort, loans_outstanding, outstanding_principal, dpd30_plus_principal, non_performing_principal, new_defaults, new_default_ead
FROM portfolio_segment_month_agg
WHERE period = ? AND dimension = ? AND segment = ?
ORDER BY cohort
${limitClause(MAX_COHORT_ROWS)}`,
    params: [p, 'riskBand', riskBand],
  };
}

export interface CohortMonthSqlRow {
  cohort: string;
  loans_outstanding: SqlCell;
  outstanding_principal: SqlCell;
  dpd30_plus_principal: SqlCell;
  non_performing_principal: SqlCell;
  new_defaults: SqlCell;
  new_default_ead: SqlCell;
}

export function parseCohortMonthRows(rows: readonly CohortMonthSqlRow[]): CohortMonthRow[] {
  if (rows.length > MAX_COHORT_ROWS) throw new TooManyRowsError('cohorts', MAX_COHORT_ROWS);
  return rows
    .map((r) => ({
      cohort: String(r.cohort),
      loansOutstanding: sqlNumber(r.loans_outstanding, 'loans_outstanding'),
      outstandingPrincipal: sqlNumber(r.outstanding_principal, 'outstanding_principal'),
      dpd30PlusPrincipal: sqlNumber(r.dpd30_plus_principal, 'dpd30_plus_principal'),
      nonPerformingPrincipal: sqlNumber(r.non_performing_principal, 'non_performing_principal'),
      newDefaults: sqlNumber(r.new_defaults, 'new_defaults'),
      newDefaultEad: sqlNumber(r.new_default_ead, 'new_default_ead'),
    }))
    .sort((a, b) => (a.cohort < b.cohort ? -1 : a.cohort > b.cohort ? 1 : 0));
}

/**
 * One cell of the CDR grid by cohort quarter: the loans of one product and risk band in a year or quarter
 * of cohorts, observed `monthsOnBook` months, by the same rules as `cdrGridQuery` and `cdrAt`.
 */
export function cdrCellQuery(group: string, monthsOnBook: number, product: string, riskBand: string): Statement {
  const cohorts = cohortsFor(group);
  if (!Number.isInteger(monthsOnBook) || monthsOnBook < 1 || monthsOnBook > 600) throw new Error('monthsOnBook must be a whole number from 1 to 600');
  if (!(PRODUCTS as readonly string[]).includes(product)) throw new Error(`Not a product: "${product}"`);
  if (!(RISK_BANDS as readonly string[]).includes(riskBand)) throw new Error(`Not a risk band: "${riskBand}"`);
  return {
    query: `SELECT o.cohort, COUNT(*) AS loans, SUM(o.original_principal) AS exposure,
  SUM(CASE WHEN u.default_loan_age IS NOT NULL AND u.default_loan_age <= ? THEN 1 ELSE 0 END) AS defaults,
  SUM(CASE WHEN u.default_loan_age IS NOT NULL AND u.default_loan_age <= ? THEN o.original_principal ELSE 0 END) AS defaulted_exposure
FROM loan_origination o
JOIN loan_outcome u ON u.loan_id = o.loan_id
WHERE o.cohort IN (${cohorts.map(() => '?').join(', ')}) AND o.product = ? AND o.risk_band = ? AND u.observed_months >= ?
GROUP BY o.cohort
ORDER BY o.cohort
${limitClause(MAX_COHORT_ROWS)}`,
    params: [monthsOnBook, monthsOnBook, ...cohorts, product, riskBand, monthsOnBook],
  };
}

export interface CohortCdrSqlRow {
  cohort: string;
  loans: SqlCell;
  exposure: SqlCell;
  defaults: SqlCell;
  defaulted_exposure: SqlCell;
}

export function parseCohortCdrRows(rows: readonly CohortCdrSqlRow[]): CohortCdrRow[] {
  if (rows.length > MAX_COHORT_ROWS) throw new TooManyRowsError('cohorts', MAX_COHORT_ROWS);
  return rows
    .map((r) => {
      const exposure = sqlNumber(r.exposure, 'exposure');
      const defaultedExposure = sqlNumber(r.defaulted_exposure, 'defaulted_exposure');
      return { cohort: String(r.cohort), loans: sqlNumber(r.loans, 'loans'), exposure, defaults: sqlNumber(r.defaults, 'defaults'), defaultedExposure, cdr: exposure === 0 ? 0 : defaultedExposure / exposure };
    })
    .sort((a, b) => (a.cohort < b.cohort ? -1 : a.cohort > b.cohort ? 1 : 0));
}

/*
 * The emerging risk signals' inputs (Phase 7, task 10).
 */

/** The most segment months the signals read: 4 months of up to 50 segments in each of three dimensions. */
export const MAX_SEGMENT_TREND_ROWS = 600;
/** The most months of roll rates the signals read. */
export const MAX_ROLL_MONTHS = 50;

function checkRange(from: string, to: string): [Period, Period] {
  const [a, b] = [checkPeriod(from), checkPeriod(to)];
  if (a > b) throw new Error(`The months run backwards: ${a} to ${b}`);
  return [a, b];
}

/** Each month's principal and 30+ DPD principal by dimension and segment, summed over cohorts, from `from` to `to`. */
export function segmentTrendQuery(from: string, to: string): Statement {
  return {
    query: `SELECT period, dimension, segment, SUM(outstanding_principal) AS outstanding_principal,
  SUM(dpd30_plus_principal) AS dpd30_plus_principal
FROM portfolio_segment_month_agg
WHERE period >= ? AND period <= ?
GROUP BY period, dimension, segment
ORDER BY period, dimension, segment
${limitClause(MAX_SEGMENT_TREND_ROWS)}`,
    params: checkRange(from, to),
  };
}

export interface SegmentTrendSqlRow {
  period: string;
  dimension: string;
  segment: string;
  outstanding_principal: SqlCell;
  dpd30_plus_principal: SqlCell;
}

export function parseSegmentTrendRows(rows: readonly SegmentTrendSqlRow[]): SegmentRateRow[] {
  if (rows.length > MAX_SEGMENT_TREND_ROWS) throw new TooManyRowsError('segment months', MAX_SEGMENT_TREND_ROWS);
  return rows.map((r) => {
    const dimension = String(r.dimension) as PortfolioSegmentDimension;
    if (!PORTFOLIO_SEGMENT_DIMENSIONS.includes(dimension)) throw new Error(`Not a portfolio dimension: "${dimension}"`);
    return {
      period: checkPeriod(String(r.period)),
      dimension,
      segment: String(r.segment),
      outstandingPrincipal: sqlNumber(r.outstanding_principal, 'outstanding_principal'),
      dpd30PlusPrincipal: sqlNumber(r.dpd30_plus_principal, 'dpd30_plus_principal'),
    };
  });
}

/** Each month's current principal the month before, and the part that rolled to 30 to 59 days past due, from `from` to `to`. */
export function rollTrendQuery(from: string, to: string): Statement {
  const [a, b] = checkRange(from, to);
  return {
    query: `SELECT period, SUM(exposure) AS exposure, SUM(to_dpd30) AS rolled
FROM roll_rate_agg
WHERE from_bucket = ? AND period >= ? AND period <= ?
GROUP BY period
ORDER BY period
${limitClause(MAX_ROLL_MONTHS)}`,
    params: [0, a, b],
  };
}

export interface RollTrendSqlRow {
  period: string;
  exposure: SqlCell;
  rolled: SqlCell;
}

export function parseRollTrendRows(rows: readonly RollTrendSqlRow[]): RollRateRow[] {
  if (rows.length > MAX_ROLL_MONTHS) throw new TooManyRowsError('roll months', MAX_ROLL_MONTHS);
  return rows.map((r) => ({ period: checkPeriod(String(r.period)), exposure: sqlNumber(r.exposure, 'exposure'), rolled: sqlNumber(r.rolled, 'rolled') }));
}
