// Locate (Phase 3, task 3): the drill-down for two groups of cohorts at one month on book, run on
// the server when the page asks, over the database's grouped counts (core's queryBucketSource).
// Every input is checked here, whatever the page sends (REVIEW.md rule 8), and the run stops with a
// plain answer at the first check that fails.

import {
  AGGREGATE_MOBS,
  cohortCurveQuery,
  cohortGroups,
  cohortsFor,
  curveFor,
  DRILL_DEFAULTS,
  drillDownFrom,
  parseCurveRows,
  pointAt,
  queryBucketSource,
  readLatestSeedRun,
  type BucketRow,
  type CurveRow,
  type SqlRunner,
  type Statement,
} from '@credenza/core';
import { forgeSql } from '../db/forge-sql';
import { isSetupReady } from '../setup/service';
import type { DrillDownView, DrillHeadline } from '../shared/investigation';

const GROUP = /^\d{4}(Q[1-4])?$/;

/** The request's fields, or the reason it is refused. */
function checkRequest(payload: unknown): { target: string; baseline: string; monthsOnBook: number } | { reason: string } {
  if (!payload || typeof payload !== 'object') return { reason: 'Pick two cohorts and a month on book.' };
  const { target, baseline, monthsOnBook } = payload as Record<string, unknown>;
  for (const group of [target, baseline]) {
    if (typeof group !== 'string' || !GROUP.test(group)) return { reason: 'Each cohort must be a year, such as 2024, or a quarter, such as 2024Q1.' };
  }
  if (typeof monthsOnBook !== 'number' || !(AGGREGATE_MOBS as readonly number[]).includes(monthsOnBook)) {
    return { reason: `Months on book must be one of ${AGGREGATE_MOBS.join(', ')}.` };
  }
  return { target: target as string, baseline: baseline as string, monthsOnBook };
}

export interface DrillDownDeps {
  runner: SqlRunner;
  log: (line: string) => void;
  /** Milliseconds, for the log line's timing. */
  now: () => number;
}

export async function runDrillDown(payload: unknown, deps: DrillDownDeps): Promise<DrillDownView> {
  const run = await readLatestSeedRun(deps.runner);
  if (!run || run.status !== 'DONE') return { outcome: 'NO_BOOK' };
  return drillDownOn(payload, deps);
}

/** The drill-down on the book loaded now, once the caller has read that its latest load is DONE. */
export async function drillDownOn(payload: unknown, { runner, log, now }: DrillDownDeps): Promise<DrillDownView> {
  const request = checkRequest(payload);
  if ('reason' in request) return { outcome: 'INVALID', reason: request.reason };
  const { target, baseline, monthsOnBook } = request;
  if (target === baseline) return { outcome: 'INVALID', reason: 'Pick two different cohorts.' };
  const targetCohorts = cohortsFor(target);
  const baselineCohorts = cohortsFor(baseline);
  if (targetCohorts.some((c) => baselineCohorts.includes(c))) {
    return { outcome: 'INVALID', reason: `${target} and ${baseline} share loans. Pick two cohorts that don't overlap.` };
  }

  const rows = parseCurveRows(await runner.read<CurveRow>(cohortCurveQuery()));
  const { years, quarters } = cohortGroups(rows);
  const missingGroup = [target, baseline].find((g) => !years.includes(g) && !quarters.includes(g));
  if (missingGroup) return { outcome: 'INVALID', reason: `The book has no ${missingGroup} cohort.` };

  const targetPoint = pointAt(curveFor(rows, target), monthsOnBook);
  const baselinePoint = pointAt(curveFor(rows, baseline), monthsOnBook);
  if (!targetPoint || !baselinePoint) {
    const missing = [targetPoint ? null : target, baselinePoint ? null : baseline].filter((g): g is string => g !== null);
    return { outcome: 'NOT_OBSERVED', monthsOnBook, missing };
  }
  const headline: DrillHeadline = { target, baseline, monthsOnBook, targetCdr: targetPoint.cdr, baselineCdr: baselinePoint.cdr };
  if (targetPoint.cdr <= baselinePoint.cdr) return { outcome: 'NO_RISE', headline };

  let queries = 0;
  const read = (s: Statement) => {
    queries += 1;
    return runner.read<BucketRow>(s);
  };
  const started = now();
  const steps = await drillDownFrom(queryBucketSource(read, targetCohorts, baselineCohorts, monthsOnBook), monthsOnBook);
  const ms = Math.round(now() - started);
  const path = steps.map((s) => `${s.driver.dimension}=${s.driver.segment}`).join(' > ') || 'none';
  log(`${target} vs ${baseline} at ${monthsOnBook} months: ${steps.length} steps (${path}), ${queries} grouped queries, ${ms} ms`);

  const thresholds = { ...DRILL_DEFAULTS };
  if (steps.length === 0) return { outcome: 'SPREAD', headline, thresholds };
  return {
    outcome: 'FOUND',
    headline,
    thresholds,
    steps: steps.map(({ driver: d }) => ({
      dimension: d.dimension,
      segment: d.segment,
      baselineCdr: d.baselineCdr,
      targetCdr: d.targetCdr,
      baselineWeight: d.baselineWeight,
      targetWeight: d.targetWeight,
      rateEffect: d.rateEffect,
      mixEffect: d.mixEffect,
      shareOfChange: d.shareOfChange,
      lift: d.lift,
      zScore: d.zScore,
    })),
  };
}

const log = (line: string) => console.log(`[credenza-drilldown] ${line}`);

/** What the resolver calls. Before setup is complete there are no tables to read. */
export async function drillDown(payload: unknown): Promise<DrillDownView> {
  if (!(await isSetupReady())) return { outcome: 'NO_BOOK' };
  return runDrillDown(payload, { runner: forgeSql, log, now: () => performance.now() });
}
