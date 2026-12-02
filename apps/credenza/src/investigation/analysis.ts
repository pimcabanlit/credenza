// An investigation's Analysis section (Phase 5, task 2): the drill-down for the finding's own cohorts and
// month on book, run again on the book loaded now, so the page can show the path and the steps behind the
// segment. Only the id comes from the page; the cohorts and the month are the finding's, as stored, and go
// through the drill-down's own checks. Nothing is written: the figures saved with the finding never change,
// and `asSaved` says whether this run still ends on that segment with those figures.

import { findingQuery, isFindingId, parseFinding, type Finding, type FindingRow } from '@credenza/core';
import { forgeSql } from '../db/forge-sql';
import { isSetupReady } from '../setup/service';
import type { AnalysisView, DrillDownView } from '../shared/investigation';
import { NO_BOOK, readCurves } from './curves';
import { runDrillDown, type DrillDownDeps } from './drilldown';
import { groupName } from './findings';

/** The stored figures are DECIMAL(10,6); the engine's have more decimals. */
const same = (a: number, b: number) => Math.abs(a - b) < 0.000001;

/** Whether a drill-down ends on the finding's segment, step for step, with the figures saved. */
export function endsAsSaved(f: Finding, drill: DrillDownView): boolean {
  if (drill.outcome !== 'FOUND') return false;
  const saved = Object.entries(f.segment);
  if (saved.length !== drill.steps.length) return false;
  if (!drill.steps.every((s, i) => saved[i]![0] === s.dimension && saved[i]![1] === s.segment)) return false;
  const last = drill.steps.at(-1)!;
  return same(last.baselineCdr, f.baseline) && same(last.targetCdr, f.current);
}

export async function runAnalysis(payload: unknown, deps: DrillDownDeps): Promise<AnalysisView> {
  const findingId = payload && typeof payload === 'object' ? (payload as Record<string, unknown>).findingId : undefined;
  if (!isFindingId(findingId)) return { outcome: 'NOT_FOUND' };
  const [row] = await deps.runner.read<FindingRow>(findingQuery(findingId));
  if (!row) return { outcome: 'NOT_FOUND' };
  const finding = parseFinding(row);
  if (finding.monthsOnBook === null) return { outcome: 'NOT_ANALYSED' };
  const request = { target: groupName(finding.targetCohorts), baseline: groupName(finding.baselineCohorts), monthsOnBook: finding.monthsOnBook };
  const drill = await runDrillDown(request, deps);
  // Read here, not taken from the page's own curves, which may be from a book loaded before this one.
  const curves = drill.outcome === 'NO_BOOK' ? NO_BOOK : await readCurves(deps.runner);
  return { outcome: 'READY', request, drill, curves, asSaved: endsAsSaved(finding, drill) };
}

const log = (line: string) => console.log(`[credenza-analysis] ${line}`);

/** What the resolver calls. Before setup is complete there is no table to read. */
export async function getAnalysis(payload: unknown): Promise<AnalysisView> {
  if (!(await isSetupReady())) return { outcome: 'NO_SETUP' };
  return runAnalysis(payload, { runner: forgeSql, log, now: () => performance.now() });
}
