/**
 * The book's exceptions under one policy version, for the sample exception tickets
 * (src/generator/sample-content.ts). One read with a bound version, ordered by exception number and
 * capped: past the cap it is refused rather than cut short.
 */
import type { ExceptionLoan } from '../generator/sample-content';
import { CHANNELS, INCOME_VERIFICATIONS, RISK_BANDS, type Channel, type IncomeVerification, type RiskBand } from '../types';
import { EXCEPTION_REF, limitClause, sqlNumber, TooManyRowsError, type Statement } from './queries';

/** The most sample tickets one run makes. The default book has 339 under its newest policy. */
export const MAX_SAMPLE_EXCEPTIONS = 1000;

const VERSION = /^[A-Za-z0-9._-]{1,16}$/;

export function exceptionLoansQuery(policyVersion: string): Statement {
  if (!VERSION.test(policyVersion)) throw new Error(`Not a policy version: "${policyVersion}"`);
  return {
    query: `SELECT loan_id, DATE_FORMAT(origination_date, '%Y-%m-%d') AS origination_date, risk_band, channel, dti, income_verified,
  original_principal, policy_version, exception_ref
FROM loan_origination
WHERE policy_version = ? AND exception_ref IS NOT NULL
ORDER BY exception_ref
${limitClause(MAX_SAMPLE_EXCEPTIONS)}`,
    params: [policyVersion],
  };
}

/** A row of `exceptionLoansQuery`, as Forge SQL returns it (DECIMAL as a string). */
export interface ExceptionLoanRow {
  loan_id: string;
  origination_date: string;
  risk_band: string;
  channel: string;
  dti: number | string;
  income_verified: string;
  original_principal: number | string;
  policy_version: string;
  exception_ref: string | null;
}

/**
 * An exception number not in today's `CRX-24Q2-0000153` form: the book was loaded by a version from
 * before the numbers were made unique, and has to be loaded again before tickets can be made.
 */
export class OldExceptionRefError extends Error {
  constructor(value: unknown) {
    super(`exception_ref is not valid: "${String(value)}"`);
    this.name = 'OldExceptionRefError';
  }
}

function oneOf<T extends string>(values: readonly T[], value: unknown, what: string): T {
  if (typeof value !== 'string' || !(values as readonly string[]).includes(value)) throw new Error(`${what} is not one of ${values.join(', ')}: "${String(value)}"`);
  return value as T;
}

function text(value: unknown, pattern: RegExp, what: string): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error(`${what} is not valid: "${String(value)}"`);
  return value;
}

function exceptionRef(value: unknown): string {
  if (typeof value !== 'string' || !EXCEPTION_REF.test(value)) throw new OldExceptionRefError(value);
  return value;
}

export function parseExceptionLoans(rows: readonly ExceptionLoanRow[]): ExceptionLoan[] {
  if (rows.length > MAX_SAMPLE_EXCEPTIONS) throw new TooManyRowsError('exceptions', MAX_SAMPLE_EXCEPTIONS);
  return rows.map((r) => ({
    loanId: text(r.loan_id, /^C\d{2}Q[1-4]\d{7}$/, 'loan_id'),
    originationDate: text(r.origination_date, /^\d{4}-\d{2}-\d{2}$/, 'origination_date'),
    riskBand: oneOf<RiskBand>(RISK_BANDS, r.risk_band, 'risk_band'),
    channel: oneOf<Channel>(CHANNELS, r.channel, 'channel'),
    dti: sqlNumber(r.dti, 'dti'),
    incomeVerified: oneOf<IncomeVerification>(INCOME_VERIFICATIONS, r.income_verified, 'income_verified'),
    originalPrincipal: sqlNumber(r.original_principal, 'original_principal'),
    policyVersion: text(r.policy_version, VERSION, 'policy_version'),
    exceptionRef: exceptionRef(r.exception_ref),
  }));
}
