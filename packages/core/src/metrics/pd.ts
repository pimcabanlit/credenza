import { addMonths, comparePeriods, monthsBetween } from '../period';
import type { LoanSummary, Period } from '../types';

export interface PdCell {
  performing: number;
  defaults: number;
  pd: number;
}

/** Performing at the start of `at`: on the book, not defaulted, not paid off. */
export function isPerformingAt(loan: LoanSummary, at: Period): boolean {
  if (comparePeriods(loan.origination.firstPaymentPeriod, at) > 0) return false;
  if (loan.defaultPeriod !== null && comparePeriods(loan.defaultPeriod, at) <= 0) return false;
  if (loan.terminalPeriod !== null && comparePeriods(loan.terminalPeriod, at) < 0) return false;
  return true;
}

/**
 * Observed 12-month probability of default, grouped by `key` (risk band by
 * default): loans performing at `at` that default in the next 12 months, over
 * loans performing at `at`. Needs 12 months of history after `at`.
 */
export function observedPd12(
  loans: Iterable<LoanSummary>,
  at: Period,
  asOf: Period,
  key: (loan: LoanSummary) => string = (l) => l.origination.riskBand,
): Record<string, PdCell> {
  if (monthsBetween(at, asOf) < 12) {
    throw new Error(`observedPd12 needs 12 months after ${at}; data ends ${asOf}`);
  }
  const end = addMonths(at, 12);
  const cells: Record<string, PdCell> = {};
  for (const loan of loans) {
    if (!isPerformingAt(loan, at)) continue;
    const k = key(loan);
    const cell = (cells[k] ??= { performing: 0, defaults: 0, pd: 0 });
    cell.performing += 1;
    if (
      loan.defaultPeriod !== null &&
      comparePeriods(loan.defaultPeriod, at) > 0 &&
      comparePeriods(loan.defaultPeriod, end) <= 0
    ) {
      cell.defaults += 1;
    }
  }
  for (const cell of Object.values(cells)) cell.pd = cell.performing === 0 ? 0 : cell.defaults / cell.performing;
  return cells;
}
