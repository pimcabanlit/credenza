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
export type RollMatrix = Record<'0' | '1' | '2', Record<RollTarget, number>>;

/**
 * Balance-weighted delinquency roll rates between two consecutive months:
 * the share of last month's principal in each bucket that moved to each state.
 */
export function rollRates(
  previous: Iterable<LoanPerformanceMonth>,
  current: Iterable<LoanPerformanceMonth>,
): { matrix: RollMatrix; exposure: Record<'0' | '1' | '2', number> } {
  const now = new Map<string, LoanPerformanceMonth>();
  for (const row of current) now.set(row.loanId, row);

  const empty = (): Record<RollTarget, number> => ({ '0': 0, '1': 0, '2': 0, default: 0, paidOff: 0 });
  const flows: RollMatrix = { '0': empty(), '1': empty(), '2': empty() };
  const exposure = { '0': 0, '1': 0, '2': 0 };

  for (const prev of previous) {
    if (prev.accountStatus === 'DFLT' || prev.zeroBalanceCode !== null || prev.dpdBucket > 2) continue;
    const next = now.get(prev.loanId);
    if (!next) continue;
    const from = String(prev.dpdBucket) as '0' | '1' | '2';
    const to: RollTarget =
      next.accountStatus === 'DFLT'
        ? 'default'
        : next.zeroBalanceCode === 'PREPAID' || next.zeroBalanceCode === 'MATURED'
          ? 'paidOff'
          : (String(next.dpdBucket) as '0' | '1' | '2');
    flows[from][to] += prev.currentPrincipal;
    exposure[from] += prev.currentPrincipal;
  }
  for (const from of ['0', '1', '2'] as const) {
    const total = exposure[from];
    for (const to of Object.keys(flows[from]) as RollTarget[]) {
      flows[from][to] = total === 0 ? 0 : flows[from][to] / total;
    }
  }
  return { matrix: flows, exposure };
}
