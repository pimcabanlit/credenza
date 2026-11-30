// The cohort curves for the global page (Phase 3, task 2): one read of cohort_default_agg, and
// every year's and quarter's curve added up from it by @credenza/core. Shown only once the latest
// load is DONE, because a book that is loading or failed half way would chart the wrong curves.

import { AGGREGATE_MOBS, cohortCurveQuery, cohortGroups, curveFor, defaultComparison, HEADLINE_MOB, parseCurveRows, readLatestSeedRun, type CurveRow, type SqlRunner } from '@credenza/core';
import { isJiraAdmin } from '../atlassian/admin';
import { forgeSql } from '../db/forge-sql';
import { isSetupReady } from '../setup/service';
import type { CurvesView, Viewer } from '../shared/investigation';

export const NO_BOOK: CurvesView = { state: 'NO_BOOK' };

/** The curves of the latest load, or NO_BOOK unless it is DONE. Two reads: the run, then the curves. */
export async function readCurves(runner: SqlRunner): Promise<CurvesView> {
  const run = await readLatestSeedRun(runner);
  if (!run || run.status !== 'DONE') return NO_BOOK;
  const rows = parseCurveRows(await runner.read<CurveRow>(cohortCurveQuery()));
  const { years, quarters } = cohortGroups(rows);
  const curves = [...years, ...quarters].map((group) => ({
    group,
    points: curveFor(rows, group).map((p) => ({ monthsOnBook: p.monthsOnBook, cdr: p.cdr, loans: p.loans })),
  }));
  return { state: 'READY', asOfPeriod: run.asOfPeriod, years, quarters, curves, monthsOnBook: [...AGGREGATE_MOBS], headlineMonthsOnBook: HEADLINE_MOB, defaults: defaultComparison(rows) };
}

/** Before setup is complete there are no tables to read. */
export async function getCurves(): Promise<CurvesView> {
  if (!(await isSetupReady())) return NO_BOOK;
  return readCurves(forgeSql);
}

/** Whether to offer a Jira admin the way to the admin page. It opens a page and writes nothing. */
export async function getViewer(): Promise<Viewer> {
  return { isAdmin: await isJiraAdmin() };
}
