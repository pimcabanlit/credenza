import { monthsBetween } from '../period';
import type { LoanSummary, Period } from '../types';

export type Weighting = 'balance' | 'count';

export interface CdrPoint {
  monthsOnBook: number;
  /** Cumulative default rate as a decimal. */
  cdr: number;
  /** Loans observed for at least this many months. */
  loans: number;
  /** Original principal (or loan count) of those loans. */
  exposure: number;
  defaults: number;
  defaultedExposure: number;
}

/** Months of performance observed by the cut-off (1 in the first payment month). */
export function observedMonths(loan: LoanSummary, asOf: Period): number {
  return Math.max(0, monthsBetween(loan.origination.firstPaymentPeriod, asOf) + 1);
}

const weightOf = (loan: LoanSummary, weighting: Weighting): number =>
  weighting === 'balance' ? loan.origination.originalPrincipal : 1;

/**
 * Cumulative default rate at `monthsOnBook`: original principal of loans that
 * defaulted by that month, over the original principal of loans observed that
 * long. Loans too young to have reached the month are left out (censoring).
 * Returns null when no loan has been observed that long.
 */
export function cdrAt(
  loans: Iterable<LoanSummary>,
  monthsOnBook: number,
  asOf: Period,
  weighting: Weighting = 'balance',
): CdrPoint | null {
  let exposure = 0;
  let defaultedExposure = 0;
  let count = 0;
  let defaults = 0;
  for (const loan of loans) {
    if (observedMonths(loan, asOf) < monthsOnBook) continue;
    const w = weightOf(loan, weighting);
    exposure += w;
    count += 1;
    if (loan.defaultLoanAge !== null && loan.defaultLoanAge <= monthsOnBook) {
      defaultedExposure += w;
      defaults += 1;
    }
  }
  if (exposure === 0) return null;
  return { monthsOnBook, cdr: defaultedExposure / exposure, loans: count, exposure, defaults, defaultedExposure };
}

/** CDR by months on book, from 1 up to the longest observed history (or `maxMonths`). */
export function cdrCurve(
  loans: readonly LoanSummary[],
  asOf: Period,
  options: { weighting?: Weighting; maxMonths?: number } = {},
): CdrPoint[] {
  const longest = loans.reduce((max, l) => Math.max(max, observedMonths(l, asOf)), 0);
  const limit = Math.min(longest, options.maxMonths ?? longest);
  const out: CdrPoint[] = [];
  for (let m = 1; m <= limit; m++) {
    const point = cdrAt(loans, m, asOf, options.weighting ?? 'balance');
    if (point) out.push(point);
  }
  return out;
}
