import { monthsBetween } from '../period';
import type { LoanPerformanceMonth, LoanSummary, Period } from '../types';

export interface NplResult {
  period: Period;
  nplRatio: number;
  nonPerformingPrincipal: number;
  outstandingPrincipal: number;
}

/**
 * Non-performing loan ratio for one month: principal of loans 90+ days past due
 * or in default, over all principal outstanding that month.
 */
export function nplRatio(rows: Iterable<LoanPerformanceMonth>, period: Period): NplResult {
  let outstanding = 0;
  let nonPerforming = 0;
  for (const row of rows) {
    if (row.period !== period || row.currentPrincipal <= 0) continue;
    outstanding += row.currentPrincipal;
    if (row.accountStatus === 'DFLT' || row.dpdBucket >= 3) nonPerforming += row.currentPrincipal;
  }
  return {
    period,
    nplRatio: outstanding === 0 ? 0 : nonPerforming / outstanding,
    nonPerformingPrincipal: nonPerforming,
    outstandingPrincipal: outstanding,
  };
}

export interface DelinquencyResult {
  period: Period;
  rate: number;
  delinquentPrincipal: number;
  outstandingPrincipal: number;
}

/**
 * The 30+ DPD rate for one month: principal 30 or more days past due, or in default, over all
 * principal outstanding that month. The same rows as `nplRatio`; only the threshold differs.
 */
export function delinquencyRate(rows: Iterable<LoanPerformanceMonth>, period: Period): DelinquencyResult {
  let outstanding = 0;
  let delinquent = 0;
  for (const row of rows) {
    if (row.period !== period || row.currentPrincipal <= 0) continue;
    outstanding += row.currentPrincipal;
    if (row.accountStatus === 'DFLT' || row.dpdBucket >= 1) delinquent += row.currentPrincipal;
  }
  return { period, rate: outstanding === 0 ? 0 : delinquent / outstanding, delinquentPrincipal: delinquent, outstandingPrincipal: outstanding };
}

export interface RecoveryResult {
  windowMonths: number;
  defaults: number;
  ead: number;
  recovered: number;
  recoveryRate: number;
  lgd: number;
}

/**
 * Recovery rate over a fixed workout window: cash recovered (collections plus
 * debt-sale proceeds) in the `windowMonths` after default, over exposure at
 * default. Only defaults with the full window observed are counted.
 */
export function recoveryRate(loans: Iterable<LoanSummary>, windowMonths: number, asOf: Period): RecoveryResult {
  let ead = 0;
  let recovered = 0;
  let defaults = 0;
  for (const loan of loans) {
    if (loan.defaultPeriod === null || monthsBetween(loan.defaultPeriod, asOf) < windowMonths) continue;
    defaults += 1;
    ead += loan.ead;
    for (let i = 0; i < windowMonths; i++) recovered += loan.recoveriesByMonth[i] ?? 0;
  }
  const rate = ead === 0 ? 0 : recovered / ead;
  return { windowMonths, defaults, ead, recovered, recoveryRate: rate, lgd: 1 - rate };
}

/** Exposure at default for loans that defaulted in [from, to]. */
export function exposureAtDefault(loans: Iterable<LoanSummary>, from: Period, to: Period): { defaults: number; ead: number } {
  let ead = 0;
  let defaults = 0;
  for (const loan of loans) {
    if (loan.defaultPeriod === null) continue;
    if (monthsBetween(from, loan.defaultPeriod) < 0 || monthsBetween(loan.defaultPeriod, to) < 0) continue;
    defaults += 1;
    ead += loan.ead;
  }
  return { defaults, ead };
}

export type RollTarget = '0' | '1' | '2' | 'default' | 'paidOff';
export type RollFrom = '0' | '1' | '2';
export type RollMatrix = Record<RollFrom, Record<RollTarget, number>>;

/** Principal by starting bucket, and where it went the next month. Rates are these over `exposure`. */
export interface RollFlows {
  flows: RollMatrix;
  exposure: Record<RollFrom, number>;
}

export const ROLL_FROM: readonly RollFrom[] = ['0', '1', '2'];
export const ROLL_TARGETS: readonly RollTarget[] = ['0', '1', '2', 'default', 'paidOff'];

const emptyTargets = (): Record<RollTarget, number> => ({ '0': 0, '1': 0, '2': 0, default: 0, paidOff: 0 });
export const emptyRollFlows = (): RollFlows => ({
  flows: { '0': emptyTargets(), '1': emptyTargets(), '2': emptyTargets() },
  exposure: { '0': 0, '1': 0, '2': 0 },
});

/** The bucket a month's row rolls from, or null when the loan is already out (defaulted, paid off or 90+). */
export function rollFrom(row: LoanPerformanceMonth): RollFrom | null {
  if (row.accountStatus === 'DFLT' || row.zeroBalanceCode !== null || row.dpdBucket > 2) return null;
  return String(row.dpdBucket) as RollFrom;
}

/** Where a loan is in the month after: default, paid off, or its delinquency bucket. */
export function rollTarget(next: LoanPerformanceMonth): RollTarget {
  if (next.accountStatus === 'DFLT') return 'default';
  if (next.zeroBalanceCode === 'PREPAID' || next.zeroBalanceCode === 'MATURED') return 'paidOff';
  return String(next.dpdBucket) as RollTarget;
}

/** Add one loan's move from `prev` to `next` (the month after) to the flows. */
export function addRoll(acc: RollFlows, prev: LoanPerformanceMonth, next: LoanPerformanceMonth): void {
  const from = rollFrom(prev);
  if (from === null) return;
  acc.flows[from][rollTarget(next)] += prev.currentPrincipal;
  acc.exposure[from] += prev.currentPrincipal;
}

/** Flows to rates: the share of each bucket's principal that moved to each state. A bucket with no principal gives zeros. */
export function rollMatrix(acc: RollFlows): { matrix: RollMatrix; exposure: Record<RollFrom, number> } {
  const matrix: RollMatrix = { '0': emptyTargets(), '1': emptyTargets(), '2': emptyTargets() };
  for (const from of ROLL_FROM) {
    const total = acc.exposure[from];
    for (const to of ROLL_TARGETS) matrix[from][to] = total === 0 ? 0 : acc.flows[from][to] / total;
  }
  return { matrix, exposure: { ...acc.exposure } };
}

/**
 * Balance-weighted delinquency roll rates between two consecutive months:
 * the share of last month's principal in each bucket that moved to each state.
 */
export function rollRates(
  previous: Iterable<LoanPerformanceMonth>,
  current: Iterable<LoanPerformanceMonth>,
): { matrix: RollMatrix; exposure: Record<RollFrom, number> } {
  const now = new Map<string, LoanPerformanceMonth>();
  for (const row of current) now.set(row.loanId, row);
  const acc = emptyRollFlows();
  for (const prev of previous) {
    const next = now.get(prev.loanId);
    if (next) addRoll(acc, prev, next);
  }
  return rollMatrix(acc);
}
