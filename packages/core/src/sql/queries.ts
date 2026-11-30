/**
 * Read queries over the tables in `schema.ts`, as statements with bound
 * parameters. This file has no database import: the Forge app runs a
 * statement with `sql.prepare(query).bindParams(...params).execute()`, and the
 * integration tests run the same statement on a local TiDB.
 */
import type { BucketSource, SegmentBuckets } from '../analysis/drilldown';
import type { SegmentFilter } from '../analysis/segments';
import { SEGMENT_DIMENSIONS, type SegmentDimension } from '../types';
import type { SqlValue } from './rows';

/** A parameterised statement, ready for `sql.prepare(query).bindParams(...params)`. */
export interface Statement {
  query: string;
  params: SqlValue[];
}

/**
 * `loan_origination`'s column for each segment dimension. Column names never
 * come from input: a caller passes a dimension, and only these names reach the
 * SQL text. Values are always bound as parameters.
 */
export const DIMENSION_COLUMNS: Readonly<Record<SegmentDimension, string>> = {
  riskBand: 'risk_band',
  channel: 'channel',
  product: 'product',
  policyVersion: 'policy_version',
  incomeVerified: 'income_verified',
  dtiBand: 'dti_band',
  region: 'region',
  customerType: 'customer_type',
};

function column(dimension: string): string {
  if (!(SEGMENT_DIMENSIONS as readonly string[]).includes(dimension)) throw new Error(`Unknown dimension "${dimension}"`);
  return DIMENSION_COLUMNS[dimension as SegmentDimension];
}

const placeholders = (n: number): string => Array.from({ length: n }, () => '?').join(', ');

/**
 * The most segments one dimension may have. The grouped queries ask for one row more, so a result
 * the limit cut short is refused instead of splitting the change over part of the segments. The
 * synthetic book's largest dimension has 8.
 */
export const MAX_SEGMENTS = 64;

/**
 * `LIMIT n` for a cap that is a constant in this code, never an input. It is written into the text
 * rather than bound, because drivers send a bound number as a DOUBLE and TiDB refuses one in LIMIT
 * ("Incorrect arguments to LIMIT").
 */
export function limitClause(cap: number): string {
  if (!Number.isSafeInteger(cap) || cap < 1) throw new Error('A limit must be a positive whole number');
  return `LIMIT ${cap + 1}`;
}

/** Too many rows for one of the read queries: the result would be cut short. */
export class TooManyRowsError extends Error {
  constructor(what: string, limit: number) {
    super(`More than ${limit} ${what}: the result would be cut short`);
    this.name = 'TooManyRowsError';
  }
}

/** The filter's `AND` clauses on `loan_origination o`, with their values to bind. */
function filterClauses(filter: SegmentFilter): { where: string[]; params: SqlValue[] } {
  const where: string[] = [];
  const params: SqlValue[] = [];
  for (const [d, value] of Object.entries(filter) as [SegmentDimension, string][]) {
    where.push(`o.${column(d)} = ?`);
    params.push(value);
  }
  return { where, params };
}

function checkMonthsOnBook(monthsOnBook: number): void {
  if (!Number.isInteger(monthsOnBook) || monthsOnBook < 1) throw new Error('monthsOnBook must be a positive integer');
}

/** A group of cohort quarters (such as the four of 2024), checked. */
export function validCohorts(cohorts: readonly string[]): string[] {
  if (cohorts.length === 0) throw new Error('A group needs at least one cohort');
  for (const c of cohorts) if (!/^\d{4}Q[1-4]$/.test(c)) throw new Error(`Invalid cohort "${c}", expected YYYYQn`);
  return [...new Set(cohorts)].sort();
}

/** The four quarters of a year (`2024`), or one quarter as given (`2024Q2`). */
export function cohortsFor(group: string): string[] {
  if (/^\d{4}$/.test(group)) return [1, 2, 3, 4].map((q) => `${group}Q${q}`);
  return validCohorts([group]);
}

/**
 * The drill-down's grouped counts: loans, original principal, defaults and
 * defaulted principal by segment of `dimension`, for loans in `cohorts`
 * observed for at least `monthsOnBook` months and matching `filter`. The same
 * counts as `bucketLoans` in memory.
 */
export function bucketQuery(
  cohorts: readonly string[],
  dimension: SegmentDimension,
  filter: SegmentFilter,
  monthsOnBook: number,
): Statement {
  checkMonthsOnBook(monthsOnBook);
  const cs = validCohorts(cohorts);
  const segment = column(dimension);
  const filters = filterClauses(filter);
  const where = [`o.cohort IN (${placeholders(cs.length)})`, 'r.observed_months >= ?', ...filters.where];
  const params: SqlValue[] = [monthsOnBook, monthsOnBook, ...cs, monthsOnBook, ...filters.params];
  const defaulted = 'r.default_loan_age IS NOT NULL AND r.default_loan_age <= ?';
  return {
    query: `SELECT o.${segment} AS segment, COUNT(*) AS loans, SUM(o.original_principal) AS exposure,
  SUM(CASE WHEN ${defaulted} THEN 1 ELSE 0 END) AS defaults,
  SUM(CASE WHEN ${defaulted} THEN o.original_principal ELSE 0 END) AS defaulted
FROM loan_origination o JOIN loan_outcome r ON r.loan_id = o.loan_id
WHERE ${where.join(' AND ')}
GROUP BY o.${segment}
ORDER BY o.${segment}
${limitClause(MAX_SEGMENTS)}`,
    params,
  };
}

/** A row of `bucketQuery`. Forge SQL returns DECIMAL sums (and TiDB's COUNT and SUM) as strings. */
export interface BucketRow {
  segment: string;
  loans: number | string;
  exposure: number | string;
  defaults: number | string;
  defaulted: number | string;
}

/**
 * A number from SQL. Forge SQL returns DECIMAL, and TiDB returns COUNT and SUM, as text. Anything
 * that is not a finite number is refused, so a bad row never becomes NaN in a figure.
 */
export function sqlNumber(value: number | string, what: string): number {
  // Number(null) and Number('') are 0, so a missing value would pass as a zero without this check.
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) throw new Error(`${what} is not a number: "${value}"`);
  return n;
}

/** `bucketQuery` rows to the drill-down's buckets. */
export function parseBuckets(rows: readonly BucketRow[]): SegmentBuckets {
  if (rows.length > MAX_SEGMENTS) throw new TooManyRowsError('segments in one dimension', MAX_SEGMENTS);
  const out: SegmentBuckets = new Map();
  for (const r of rows) {
    out.set(String(r.segment), {
      loans: sqlNumber(r.loans, 'loans'),
      exposure: sqlNumber(r.exposure, 'exposure'),
      defaults: sqlNumber(r.defaults, 'defaults'),
      defaulted: sqlNumber(r.defaulted, 'defaulted'),
    });
  }
  return out;
}

/** Runs one statement and returns its rows; in the app, `sql.prepare(...).bindParams(...).execute()`. */
export type RunQuery = (statement: Statement) => Promise<readonly BucketRow[]>;

/** The drill-down's counts from the database, for two groups of cohorts at one month on book. */
export function queryBucketSource(
  run: RunQuery,
  targetCohorts: readonly string[],
  baselineCohorts: readonly string[],
  monthsOnBook: number,
): BucketSource {
  const groups = { target: validCohorts(targetCohorts), baseline: validCohorts(baselineCohorts) };
  return {
    async buckets(side, dimension, filter) {
      return parseBuckets(await run(bucketQuery(groups[side], dimension, filter, monthsOnBook)));
    },
  };
}

/** Loans in one policy version: how many, their original principal, and how many carry an exception. */
export interface PolicyMix {
  policyVersion: string;
  loans: number;
  exposure: number;
  exceptions: number;
}

/**
 * Which policy versions a segment's loans were booked under, and how many carry an exception
 * reference: the loans in `cohorts` that match `filter` and were observed for at least
 * `monthsOnBook` months, the same loans a drill-down step counts. The investigation's Explain step
 * reads it to find the policy pages and exception tickets.
 */
export function policyMixQuery(cohorts: readonly string[], filter: SegmentFilter, monthsOnBook: number): Statement {
  checkMonthsOnBook(monthsOnBook);
  const cs = validCohorts(cohorts);
  const filters = filterClauses(filter);
  return {
    query: `SELECT o.policy_version AS policy_version, COUNT(*) AS loans, SUM(o.original_principal) AS exposure,
  SUM(CASE WHEN o.exception_ref IS NOT NULL THEN 1 ELSE 0 END) AS exceptions
FROM loan_origination o JOIN loan_outcome r ON r.loan_id = o.loan_id
WHERE ${[`o.cohort IN (${placeholders(cs.length)})`, 'r.observed_months >= ?', ...filters.where].join(' AND ')}
GROUP BY o.policy_version
ORDER BY o.policy_version
${limitClause(MAX_SEGMENTS)}`,
    params: [...cs, monthsOnBook, ...filters.params],
  };
}

/** A row of `policyMixQuery`, as Forge SQL returns it. */
export interface PolicyMixRow {
  policy_version: string;
  loans: number | string;
  exposure: number | string;
  exceptions: number | string;
}

export function parsePolicyMix(rows: readonly PolicyMixRow[]): PolicyMix[] {
  if (rows.length > MAX_SEGMENTS) throw new TooManyRowsError('policy versions', MAX_SEGMENTS);
  return rows.map((r) => ({
    policyVersion: String(r.policy_version),
    loans: sqlNumber(r.loans, 'loans'),
    exposure: sqlNumber(r.exposure, 'exposure'),
    exceptions: sqlNumber(r.exceptions, 'exceptions'),
  }));
}

/** An exception number as the generator makes them since unique numbers: `CRX-24Q2-0000153`. */
export const EXCEPTION_REF = /^CRX-\d{2}Q[1-4]-\d{7}$/;

/** The most exception numbers the Explain step reads for one segment; it says when there are more. */
export const MAX_EXCEPTION_REFS = 50;

/**
 * The exception numbers on a segment's loans: the loans in `cohorts` that match `filter` and were
 * observed for at least `monthsOnBook` months, the same loans `policyMixQuery` counts. Ordered and
 * capped; one row past the cap tells the caller there are more, and the policy mix has the full count.
 */
export function exceptionRefsQuery(cohorts: readonly string[], filter: SegmentFilter, monthsOnBook: number): Statement {
  checkMonthsOnBook(monthsOnBook);
  const cs = validCohorts(cohorts);
  const filters = filterClauses(filter);
  return {
    query: `SELECT DISTINCT o.exception_ref AS exception_ref
FROM loan_origination o JOIN loan_outcome r ON r.loan_id = o.loan_id
WHERE ${[`o.cohort IN (${placeholders(cs.length)})`, 'r.observed_months >= ?', 'o.exception_ref IS NOT NULL', ...filters.where].join(' AND ')}
ORDER BY o.exception_ref
${limitClause(MAX_EXCEPTION_REFS)}`,
    params: [...cs, monthsOnBook, ...filters.params],
  };
}

/**
 * `exceptionRefsQuery`'s rows: at most the cap, and whether there were more. A number in the old,
 * repeating form (a book loaded before unique numbers) is left out, and `old` counts it, because no
 * ticket can carry it as its own label.
 */
export function parseExceptionRefs(rows: readonly { exception_ref: string | null }[]): { refs: string[]; more: boolean; old: number } {
  const all = rows.slice(0, MAX_EXCEPTION_REFS).map((r) => String(r.exception_ref ?? ''));
  const refs = all.filter((r) => EXCEPTION_REF.test(r));
  return { refs, more: rows.length > MAX_EXCEPTION_REFS, old: all.length - refs.length };
}
