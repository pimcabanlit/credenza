/**
 * The cohort curves: CDR by months on book for a year or a quarter of cohorts, read from
 * `cohort_default_agg` (the loan tables are never scanned for a curve; Forge SQL limits a SELECT to
 * 5 seconds). One query returns every cohort's whole-cohort rows, about 90 on the synthetic book,
 * and the groups the page compares are added up from them here.
 */
import { HEADLINE_MOB } from '../analysis/aggregates';
import type { CdrPoint } from '../metrics/cdr';
import type { Cohort } from '../types';
import { cohortsFor, limitClause, sqlNumber, TooManyRowsError, type Statement } from './queries';

/** The most cohort rows the curves read: 25 years of quarters at each of 6 months on book. */
export const MAX_CURVE_ROWS = 600;

/** One cohort's whole-book counts at one month on book, as stored in `cohort_default_agg`. */
export interface CohortCurveRow {
  cohort: Cohort;
  monthsOnBook: number;
  loans: number;
  exposure: number;
  defaults: number;
  defaultedExposure: number;
}

/** Every cohort's whole-cohort rows, oldest cohort and earliest month first. */
export function cohortCurveQuery(): Statement {
  return {
    query: `SELECT cohort, months_on_book, loans, exposure, defaults, defaulted_exposure
FROM cohort_default_agg
WHERE dimension = ? AND segment = ?
ORDER BY cohort, months_on_book
${limitClause(MAX_CURVE_ROWS)}`,
    params: ['all', 'all'],
  };
}

/** A row of `cohortCurveQuery`, as Forge SQL returns it (DECIMAL as text). */
export interface CurveRow {
  cohort: string;
  months_on_book: number | string;
  loans: number | string;
  exposure: number | string;
  defaults: number | string;
  defaulted_exposure: number | string;
}

export function parseCurveRows(rows: readonly CurveRow[]): CohortCurveRow[] {
  if (rows.length > MAX_CURVE_ROWS) throw new TooManyRowsError('cohort rows', MAX_CURVE_ROWS);
  return rows.map((r) => ({
    cohort: String(r.cohort),
    monthsOnBook: sqlNumber(r.months_on_book, 'months_on_book'),
    loans: sqlNumber(r.loans, 'loans'),
    exposure: sqlNumber(r.exposure, 'exposure'),
    defaults: sqlNumber(r.defaults, 'defaults'),
    defaultedExposure: sqlNumber(r.defaulted_exposure, 'defaulted_exposure'),
  }));
}

/**
 * The curve of a year (`2024`, its four quarters) or a quarter (`2024Q1`): at each month on book,
 * defaulted exposure over exposure, summed over the group's cohorts. A cohort row counts only loans
 * observed for that many months, so this is the same censored, balance-weighted CDR as `cdrAt` over
 * the group's loans. A month no loan in the group has reached has no point.
 */
export function curveFor(rows: readonly CohortCurveRow[], group: string): CdrPoint[] {
  const cohorts = new Set(cohortsFor(group));
  const byMonth = new Map<number, CdrPoint>();
  for (const r of rows) {
    if (!cohorts.has(r.cohort)) continue;
    const p = byMonth.get(r.monthsOnBook) ?? { monthsOnBook: r.monthsOnBook, cdr: 0, loans: 0, exposure: 0, defaults: 0, defaultedExposure: 0 };
    p.loans += r.loans;
    p.exposure += r.exposure;
    p.defaults += r.defaults;
    p.defaultedExposure += r.defaultedExposure;
    byMonth.set(r.monthsOnBook, p);
  }
  return [...byMonth.values()]
    .filter((p) => p.exposure > 0)
    .map((p) => ({ ...p, cdr: p.defaultedExposure / p.exposure }))
    .sort((a, b) => a.monthsOnBook - b.monthsOnBook);
}

/** The point of a curve at one month on book, or null when the group has not reached it. */
export function pointAt(curve: readonly CdrPoint[], monthsOnBook: number): CdrPoint | null {
  return curve.find((p) => p.monthsOnBook === monthsOnBook) ?? null;
}

/** The years and quarters the book has, oldest first, for the pickers. */
export function cohortGroups(rows: readonly CohortCurveRow[]): { years: string[]; quarters: string[] } {
  const quarters = [...new Set(rows.map((r) => r.cohort))].sort();
  const years = [...new Set(quarters.map((q) => q.slice(0, 4)))].sort();
  return { years, quarters };
}

/** Two groups of cohorts compared at one month on book. */
export interface Comparison {
  target: string;
  baseline: string;
  monthsOnBook: number;
}

/**
 * The comparison the page opens on, taken from the data: the latest year with loans observed for
 * `monthsOnBook` months, against the latest year before it that has them too. Null when fewer than
 * two years have reached that month.
 */
export function defaultComparison(rows: readonly CohortCurveRow[], monthsOnBook: number = HEADLINE_MOB): Comparison | null {
  const observed = cohortGroups(rows).years.filter((y) => pointAt(curveFor(rows, y), monthsOnBook) !== null);
  const target = observed.at(-1);
  const baseline = observed.at(-2);
  return target && baseline ? { target, baseline, monthsOnBook } : null;
}
