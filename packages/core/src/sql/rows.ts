/**
 * Rows for the Forge SQL tables in `schema.ts`, built from the generated book.
 *
 * Each builder returns one row as an object keyed by column name, in the
 * table's column order. The seed job writes these with bound parameters; the
 * tests check every key against the migrations and against docs/data-model.md.
 */
import type { CohortDefaultAggregate } from '../analysis/aggregates';
import { dtiBand } from '../analysis/segments';
import { observedMonths } from '../metrics/cdr';
import { addRoll, emptyRollFlows, ROLL_FROM, type RollFlows } from '../metrics/portfolio';
import { monthsBetween } from '../period';
import type { Cohort, LoanOrigination, LoanPerformanceMonth, LoanSummary, Period } from '../types';

/** A value bound to a `?` placeholder. */
export type SqlValue = string | number | null;

/** One table row, keyed by column. */
export type Row<C extends readonly string[]> = { [K in C[number]]: SqlValue };

const round2 = (x: number): number => Math.round(x * 100) / 100;

export const ORIGINATION_COLUMNS = [
  'loan_id',
  'cohort',
  'origination_date',
  'first_payment_period',
  'maturity_period',
  'product',
  'original_principal',
  'interest_rate',
  'term_months',
  'risk_band',
  'pd_at_origination',
  'credit_score',
  'dti',
  'dti_band',
  'monthly_income',
  'income_verified',
  'employment_status',
  'channel',
  'region',
  'customer_type',
  'policy_version',
  'exception_ref',
] as const;

/** `loan_origination`: the loan as booked, plus its DTI band so SQL can group by it. */
export function originationRow(o: LoanOrigination): Row<typeof ORIGINATION_COLUMNS> {
  return {
    loan_id: o.loanId,
    cohort: o.cohort,
    origination_date: o.originationDate,
    first_payment_period: o.firstPaymentPeriod,
    maturity_period: o.maturityPeriod,
    product: o.product,
    original_principal: o.originalPrincipal,
    interest_rate: o.interestRate,
    term_months: o.termMonths,
    risk_band: o.riskBand,
    pd_at_origination: o.pdAtOrigination,
    credit_score: o.creditScore,
    dti: o.dti,
    dti_band: dtiBand(o.dti),
    monthly_income: o.monthlyIncome,
    income_verified: o.incomeVerified,
    employment_status: o.employmentStatus,
    channel: o.channel,
    region: o.region,
    customer_type: o.customerType,
    policy_version: o.policyVersion,
    exception_ref: o.exceptionRef,
  };
}

export const OUTCOME_COLUMNS = [
  'loan_id',
  'cohort',
  'observed_months',
  'last_observed_period',
  'default_period',
  'default_loan_age',
  'ead',
  'recovered_12m',
  'recovery_window_complete',
  'terminal_code',
  'terminal_period',
] as const;

/** Months after default that `loan_outcome.recovered_12m` covers. */
export const RECOVERY_WINDOW_MONTHS = 12;

/** `loan_outcome`: what happened to the loan by the data cut-off `asOf`. */
export function outcomeRow(s: LoanSummary, asOf: Period): Row<typeof OUTCOME_COLUMNS> {
  let recovered = 0;
  for (let i = 0; i < RECOVERY_WINDOW_MONTHS; i++) recovered += s.recoveriesByMonth[i] ?? 0;
  const complete = s.defaultPeriod !== null && monthsBetween(s.defaultPeriod, asOf) >= RECOVERY_WINDOW_MONTHS;
  return {
    loan_id: s.origination.loanId,
    cohort: s.origination.cohort,
    observed_months: observedMonths(s, asOf),
    last_observed_period: s.lastObservedPeriod,
    default_period: s.defaultPeriod,
    default_loan_age: s.defaultLoanAge,
    ead: round2(s.ead),
    recovered_12m: round2(recovered),
    recovery_window_complete: complete ? 1 : 0,
    terminal_code: s.terminalCode,
    terminal_period: s.terminalPeriod,
  };
}

export const AGGREGATE_COLUMNS = [
  'cohort',
  'dimension',
  'segment',
  'months_on_book',
  'loans',
  'exposure',
  'defaults',
  'defaulted_exposure',
  'cdr',
] as const;

/** `cohort_default_agg`: one aggregate from `buildCohortAggregates`. */
export function aggregateRow(a: CohortDefaultAggregate): Row<typeof AGGREGATE_COLUMNS> {
  return {
    cohort: a.cohort,
    dimension: a.dimension,
    segment: a.segment,
    months_on_book: a.monthsOnBook,
    loans: a.loans,
    exposure: round2(a.exposure),
    defaults: a.defaults,
    defaulted_exposure: round2(a.defaultedExposure),
    cdr: Math.round(a.cdr * 1e6) / 1e6,
  };
}

/** Portfolio totals for one cohort in one reporting month. Sum over cohorts for the whole book. */
export interface PortfolioMonth {
  cohort: Cohort;
  period: Period;
  loansOutstanding: number;
  outstandingPrincipal: number;
  /** Principal 30 to 59 days past due (bucket 1). */
  dpd30Principal: number;
  /** Principal 60 to 89 days past due (bucket 2). */
  dpd60Principal: number;
  /** Principal 90+ days past due or defaulted, still on the book: the NPL ratio's numerator. */
  nonPerformingPrincipal: number;
  /** Loans that defaulted this month, and their exposure at default. */
  newDefaults: number;
  newDefaultEad: number;
  /** Cash recovered after default this month: collections plus debt-sale proceeds. */
  recovered: number;
}

type LoanMonths = { origination: LoanOrigination; months: readonly LoanPerformanceMonth[] };

const cohortPeriodKey = (cohort: Cohort, period: Period): string => `${cohort}|${period}`;
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Fold the monthly rows of a set of loans into per-cohort, per-month totals, oldest cohort and month first. */
export function portfolioMonths(loans: Iterable<LoanMonths>): PortfolioMonth[] {
  const acc = new Map<string, PortfolioMonth>();
  for (const { origination, months } of loans) {
    let defaulted = false;
    for (const row of months) {
      const key = cohortPeriodKey(origination.cohort, row.period);
      let m = acc.get(key);
      if (!m) {
        m = {
          cohort: origination.cohort,
          period: row.period,
          loansOutstanding: 0,
          outstandingPrincipal: 0,
          dpd30Principal: 0,
          dpd60Principal: 0,
          nonPerformingPrincipal: 0,
          newDefaults: 0,
          newDefaultEad: 0,
          recovered: 0,
        };
        acc.set(key, m);
      }
      if (row.accountStatus === 'DFLT' && !defaulted) {
        defaulted = true;
        m.newDefaults += 1;
        m.newDefaultEad += row.currentPrincipal;
      }
      m.recovered += row.recoveredAmount + (row.saleProceeds ?? 0);
      // The same rule as nplRatio: only principal still on the book counts.
      if (row.currentPrincipal <= 0) continue;
      m.loansOutstanding += 1;
      m.outstandingPrincipal += row.currentPrincipal;
      if (row.accountStatus === 'DFLT' || row.dpdBucket >= 3) m.nonPerformingPrincipal += row.currentPrincipal;
      else if (row.dpdBucket === 2) m.dpd60Principal += row.currentPrincipal;
      else if (row.dpdBucket === 1) m.dpd30Principal += row.currentPrincipal;
    }
  }
  return [...acc.values()].sort((a, b) => compareText(a.cohort, b.cohort) || compareText(a.period, b.period));
}

export const PORTFOLIO_COLUMNS = [
  'cohort',
  'period',
  'loans_outstanding',
  'outstanding_principal',
  'dpd30_principal',
  'dpd60_principal',
  'non_performing_principal',
  'new_defaults',
  'new_default_ead',
  'recovered',
] as const;

/** `portfolio_month_agg`: one cohort's totals for one month. */
export function portfolioRow(m: PortfolioMonth): Row<typeof PORTFOLIO_COLUMNS> {
  return {
    cohort: m.cohort,
    period: m.period,
    loans_outstanding: m.loansOutstanding,
    outstanding_principal: round2(m.outstandingPrincipal),
    dpd30_principal: round2(m.dpd30Principal),
    dpd60_principal: round2(m.dpd60Principal),
    non_performing_principal: round2(m.nonPerformingPrincipal),
    new_defaults: m.newDefaults,
    new_default_ead: round2(m.newDefaultEad),
    recovered: round2(m.recovered),
  };
}

/** The dimensions `portfolio_segment_month_agg` splits each month by, named as in `cohort_default_agg`. */
export const PORTFOLIO_SEGMENT_DIMENSIONS = ['riskBand', 'product', 'channel'] as const;
export type PortfolioSegmentDimension = (typeof PORTFOLIO_SEGMENT_DIMENSIONS)[number];

/** One cohort's month for one segment: the figures the overview and its signals read by segment. */
export interface PortfolioSegmentMonth {
  cohort: Cohort;
  period: Period;
  dimension: PortfolioSegmentDimension;
  segment: string;
  loansOutstanding: number;
  outstandingPrincipal: number;
  /** Principal 30 or more days past due, or defaulted, still on the book: the 30+ DPD rate's numerator. */
  dpd30PlusPrincipal: number;
  nonPerformingPrincipal: number;
  newDefaults: number;
  newDefaultEad: number;
}

/**
 * Fold the monthly rows of a set of loans into per-cohort, per-month totals for each segment of each
 * dimension, by the same rules as `portfolioMonths`: each dimension's segments add up to its totals.
 * Oldest cohort, month, then dimension and segment first.
 */
export function portfolioSegmentMonths(loans: Iterable<LoanMonths>): PortfolioSegmentMonth[] {
  const acc = new Map<string, PortfolioSegmentMonth>();
  for (const { origination, months } of loans) {
    const segments = PORTFOLIO_SEGMENT_DIMENSIONS.map((dimension) => ({ dimension, segment: String(origination[dimension]) }));
    let defaulted = false;
    for (const row of months) {
      const newDefault = row.accountStatus === 'DFLT' && !defaulted;
      if (newDefault) defaulted = true;
      const onBook = row.currentPrincipal > 0;
      const delinquent = onBook && (row.accountStatus === 'DFLT' || row.dpdBucket >= 1);
      const nonPerforming = onBook && (row.accountStatus === 'DFLT' || row.dpdBucket >= 3);
      for (const { dimension, segment } of segments) {
        const key = `${origination.cohort}|${row.period}|${dimension}|${segment}`;
        let m = acc.get(key);
        if (!m) {
          m = { cohort: origination.cohort, period: row.period, dimension, segment, loansOutstanding: 0, outstandingPrincipal: 0, dpd30PlusPrincipal: 0, nonPerformingPrincipal: 0, newDefaults: 0, newDefaultEad: 0 };
          acc.set(key, m);
        }
        if (newDefault) {
          m.newDefaults += 1;
          m.newDefaultEad += row.currentPrincipal;
        }
        if (!onBook) continue;
        m.loansOutstanding += 1;
        m.outstandingPrincipal += row.currentPrincipal;
        if (delinquent) m.dpd30PlusPrincipal += row.currentPrincipal;
        if (nonPerforming) m.nonPerformingPrincipal += row.currentPrincipal;
      }
    }
  }
  return [...acc.values()].sort(
    (a, b) => compareText(a.cohort, b.cohort) || compareText(a.period, b.period) || compareText(a.dimension, b.dimension) || compareText(a.segment, b.segment),
  );
}

export const PORTFOLIO_SEGMENT_COLUMNS = [
  'cohort',
  'period',
  'dimension',
  'segment',
  'loans_outstanding',
  'outstanding_principal',
  'dpd30_plus_principal',
  'non_performing_principal',
  'new_defaults',
  'new_default_ead',
] as const;

/** `portfolio_segment_month_agg`: one cohort's month for one segment. */
export function portfolioSegmentRow(m: PortfolioSegmentMonth): Row<typeof PORTFOLIO_SEGMENT_COLUMNS> {
  return {
    cohort: m.cohort,
    period: m.period,
    dimension: m.dimension,
    segment: m.segment,
    loans_outstanding: m.loansOutstanding,
    outstanding_principal: round2(m.outstandingPrincipal),
    dpd30_plus_principal: round2(m.dpd30PlusPrincipal),
    non_performing_principal: round2(m.nonPerformingPrincipal),
    new_defaults: m.newDefaults,
    new_default_ead: round2(m.newDefaultEad),
  };
}

/** Roll-rate flows for one cohort into one month: from each bucket last month to each state this month. */
export interface RollMonth extends RollFlows {
  cohort: Cohort;
  /** The month the loans rolled into; they started in the month before. */
  period: Period;
}

/** Fold each loan's consecutive monthly rows into roll flows by cohort and month, oldest first. */
export function rollMonths(loans: Iterable<LoanMonths>): RollMonth[] {
  const acc = new Map<string, RollMonth>();
  for (const { origination, months } of loans) {
    for (let i = 1; i < months.length; i++) {
      const prev = months[i - 1]!;
      const next = months[i]!;
      const key = cohortPeriodKey(origination.cohort, next.period);
      let m = acc.get(key);
      if (!m) {
        m = { cohort: origination.cohort, period: next.period, ...emptyRollFlows() };
        acc.set(key, m);
      }
      addRoll(m, prev, next);
    }
  }
  return [...acc.values()].sort((a, b) => compareText(a.cohort, b.cohort) || compareText(a.period, b.period));
}

export const ROLL_COLUMNS = [
  'cohort',
  'period',
  'from_bucket',
  'exposure',
  'to_current',
  'to_dpd30',
  'to_dpd60',
  'to_default',
  'to_paid_off',
] as const;

/** `roll_rate_agg`: a month's flows as one row per starting bucket (0 current, 1 = 30-59, 2 = 60-89), empty buckets left out. */
export function rollRows(m: RollMonth): Row<typeof ROLL_COLUMNS>[] {
  const rows: Row<typeof ROLL_COLUMNS>[] = [];
  for (const from of ROLL_FROM) {
    if (m.exposure[from] === 0) continue;
    const f = m.flows[from];
    rows.push({
      cohort: m.cohort,
      period: m.period,
      from_bucket: Number(from),
      exposure: round2(m.exposure[from]),
      to_current: round2(f['0']),
      to_dpd30: round2(f['1']),
      to_dpd60: round2(f['2']),
      to_default: round2(f.default),
      to_paid_off: round2(f.paidOff),
    });
  }
  return rows;
}
