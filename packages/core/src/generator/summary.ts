import { monthsBetween } from '../period';
import type { LoanOrigination, LoanPerformanceMonth, LoanSummary } from '../types';

/** Fold a loan's monthly rows into the per-loan facts the metrics use. */
export function summarizeLoan(origination: LoanOrigination, months: readonly LoanPerformanceMonth[]): LoanSummary {
  let defaultPeriod: string | null = null;
  let defaultLoanAge: number | null = null;
  let ead = 0;
  const recoveriesByMonth: number[] = [];
  let terminalCode: LoanSummary['terminalCode'] = null;
  let terminalPeriod: string | null = null;

  for (const row of months) {
    if (row.accountStatus === 'DFLT' && defaultPeriod === null) {
      defaultPeriod = row.period;
      defaultLoanAge = row.loanAge;
      ead = row.currentPrincipal;
    }
    if (defaultPeriod !== null) {
      const sinceDefault = monthsBetween(defaultPeriod, row.period);
      if (sinceDefault > 0) {
        const cash = row.recoveredAmount + (row.saleProceeds ?? 0);
        recoveriesByMonth[sinceDefault - 1] = (recoveriesByMonth[sinceDefault - 1] ?? 0) + cash;
      }
    }
    if (row.zeroBalanceCode) {
      terminalCode = row.zeroBalanceCode;
      terminalPeriod = row.period;
    }
  }
  for (let i = 0; i < recoveriesByMonth.length; i++) recoveriesByMonth[i] ??= 0;

  const last = months[months.length - 1];
  return {
    origination,
    lastObservedPeriod: last ? last.period : origination.firstPaymentPeriod,
    defaultPeriod,
    defaultLoanAge,
    ead,
    recoveriesByMonth,
    terminalCode,
    terminalPeriod,
  };
}
