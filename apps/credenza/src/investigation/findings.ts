// Save a finding (Phase 3, task 4). "Start investigation" sends only the picks; the server checks them,
// runs the drill-down again on the book loaded now and saves the segment it ends on, with every figure
// from the engine (REVIEW.md rules 2 and 8). A finding is read back as saved and never recomputed;
// opening it only checks whether the book loaded now still has its segment.

import { createHash } from 'node:crypto';
import {
  cohortsFor,
  findingKey,
  findingQuery,
  insertFindingStatement,
  isFindingId,
  listFindingsQuery,
  parseFinding,
  parseFindingList,
  parseSegmentLoans,
  readLatestSeedRun,
  segmentLoansQuery,
  settle,
  sqlDateTime,
  type Finding,
  type FindingInput,
  type FindingRow,
  type SegmentFilter,
  type SqlRunner,
} from '@credenza/core';
import { forgeSql } from '../db/forge-sql';
import { isSetupReady } from '../setup/service';
import type { DrillDownView, FindingBookCheck, FindingPage, FindingsList, FindingView, SaveFindingResult } from '../shared/investigation';
import { drillDownOn, type DrillDownDeps } from './drilldown';

/**
 * A finding's id: its key hashed with SHA-256 and written as a UUID (version 8, made by the app), so
 * the same finding saved twice has the same id and is stored once, with no transaction needed.
 */
export function findingIdFor(input: FindingInput): string {
  return uuidFor(findingKey(input));
}

/** Text hashed with SHA-256 and written as a version 8 UUID: the same text always gives the same id. */
export function uuidFor(text: string): string {
  const h = createHash('sha256').update(text).digest('hex');
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** A group of cohort quarters as the page names it: a year, one quarter, or the quarters listed. */
export function groupName(cohorts: readonly string[]): string {
  const year = cohorts[0]?.slice(0, 4);
  if (year && cohorts.length === 4 && cohortsFor(year).every((c, i) => cohorts[i] === c)) return year;
  return cohorts.join(', ');
}

export function findingView(f: Finding): FindingView {
  return {
    findingId: f.findingId,
    target: groupName(f.targetCohorts),
    baseline: groupName(f.baselineCohorts),
    targetCohorts: f.targetCohorts,
    baselineCohorts: f.baselineCohorts,
    asOfPeriod: f.asOfPeriod,
    segment: Object.entries(f.segment).map(([dimension, segment]) => ({ dimension, segment: segment! })),
    metric: f.metric,
    monthsOnBook: f.monthsOnBook,
    baselineValue: f.baseline,
    currentValue: f.current,
    delta: f.delta,
    createdAt: f.createdAt,
    status: f.status,
    ownerAccountId: f.ownerAccountId,
    openedBy: f.createdBy,
    statusChangedBy: f.statusChangedBy,
    statusChangedAt: f.statusChangedAt,
  };
}

/** Why a drill-down that found no segment has nothing to save. */
function notSaved(view: Exclude<DrillDownView, { outcome: 'FOUND' }>): SaveFindingResult {
  switch (view.outcome) {
    case 'NO_BOOK':
      return { outcome: 'NO_BOOK' };
    case 'INVALID':
      return { outcome: 'NOT_SAVED', reason: view.reason };
    case 'NOT_OBSERVED':
      return { outcome: 'NOT_SAVED', reason: `Nothing to save: ${view.missing.join(' and ')} ${view.missing.length > 1 ? 'have' : 'has'} no loans observed for ${view.monthsOnBook} months yet.` };
    case 'NO_RISE':
      return { outcome: 'NOT_SAVED', reason: `Nothing to save: ${view.headline.target}'s CDR is not above ${view.headline.baseline}'s.` };
    case 'SPREAD':
      return { outcome: 'NOT_SAVED', reason: 'Nothing to save: no segment explains the rise on its own.' };
  }
}

export interface FindingDeps extends DrillDownDeps {
  /** The current time, for created_at. */
  clock: () => Date;
}

export async function runSaveFinding(payload: unknown, deps: FindingDeps, accountId: string | null = null): Promise<SaveFindingResult> {
  return (await saveFindingFrom(payload, deps, accountId)).result;
}

/**
 * Saves the finding the drill-down ends on, and hands back that drill-down too, so the agent's
 * explain-cdr-change (src/rovo/) can show the figures it saved without running it twice. `accountId` is
 * who opened the investigation, from the platform's context, never the payload; a finding saved again keeps
 * who saved it first.
 */
export async function saveFindingFrom(payload: unknown, deps: FindingDeps, accountId: string | null = null): Promise<{ result: SaveFindingResult; view: DrillDownView }> {
  const run = await readLatestSeedRun(deps.runner);
  if (!run || run.status !== 'DONE') return { result: { outcome: 'NO_BOOK' }, view: { outcome: 'NO_BOOK' } };
  const view = await drillDownOn(payload, deps);
  if (view.outcome !== 'FOUND') return { result: notSaved(view), view };

  const last = view.steps.at(-1)!;
  const segment: SegmentFilter = Object.fromEntries(view.steps.map((s) => [s.dimension, s.segment]));
  const input: FindingInput = {
    targetCohorts: cohortsFor(view.headline.target),
    baselineCohorts: cohortsFor(view.headline.baseline),
    asOfPeriod: run.asOfPeriod,
    segment,
    metric: 'CDR',
    monthsOnBook: view.headline.monthsOnBook,
    baseline: last.baselineCdr,
    current: last.targetCdr,
  };
  const findingId = findingIdFor(input);
  const createdAt = sqlDateTime(deps.clock());
  await deps.runner.write(insertFindingStatement(findingId, input, createdAt, accountId));
  // The row says whether this save made it: a finding saved before keeps its first time.
  const [row] = await deps.runner.read<FindingRow>(findingQuery(findingId));
  if (!row) throw new Error(`Finding ${findingId} was not stored`);
  const alreadySaved = parseFinding(row).createdAt !== createdAt;
  deps.log(`Finding ${findingId} ${alreadySaved ? 'was already saved' : 'saved'}: ${view.headline.target} vs ${view.headline.baseline} at ${view.headline.monthsOnBook} months, ${view.steps.length} steps`);
  return { result: { outcome: 'SAVED', findingId, alreadySaved }, view };
}

export async function readFindings(runner: SqlRunner): Promise<FindingsList> {
  const { findings, more } = parseFindingList(await runner.read<FindingRow>(listFindingsQuery()));
  return { state: 'READY', findings: findings.map(findingView), more };
}

/** The book loaded now against the finding: whether it was loaded again since, and the segment's loans. */
async function checkBook(runner: SqlRunner, f: Finding): Promise<FindingBookCheck> {
  const run = await readLatestSeedRun(runner);
  if (!run) return { state: 'NONE' };
  if (run.status !== 'DONE') return { state: 'NOT_READY', status: run.status };
  const count = async (cohorts: string[]) =>
    f.monthsOnBook === null ? null : parseSegmentLoans(await runner.read<{ loans: number | string }>(segmentLoansQuery(cohorts, f.segment, f.monthsOnBook)));
  return {
    state: 'LOADED',
    asOfPeriod: run.asOfPeriod,
    // Both are UTC `YYYY-MM-DD HH:MM:SS`, so they compare as text.
    loadedAfterSaving: run.finishedAt !== null && run.finishedAt > f.createdAt,
    targetLoans: await count(f.targetCohorts),
    baselineLoans: await count(f.baselineCohorts),
  };
}

export async function readFinding(payload: unknown, runner: SqlRunner): Promise<FindingPage> {
  const findingId = payload && typeof payload === 'object' ? (payload as Record<string, unknown>).findingId : undefined;
  if (!isFindingId(findingId)) return { outcome: 'NOT_FOUND' };
  // A status or owner change that stopped between its event and its row is finished here, before it is shown.
  const finding = await settle(runner, findingId, uuidFor);
  if (!finding) return { outcome: 'NOT_FOUND' };
  return { outcome: 'FOUND', finding: findingView(finding), book: await checkBook(runner, finding) };
}

const log = (line: string) => console.log(`[credenza-findings] ${line}`);

/** What the resolvers call. Before setup is complete there is no table to read or write. */
export async function saveFinding(payload: unknown, accountId: string | null = null): Promise<SaveFindingResult> {
  if (!(await isSetupReady())) return { outcome: 'NO_BOOK' };
  return runSaveFinding(payload, { runner: forgeSql, log, now: () => performance.now(), clock: () => new Date() }, accountId);
}

export async function listFindings(): Promise<FindingsList> {
  if (!(await isSetupReady())) return { state: 'NO_SETUP' };
  return readFindings(forgeSql);
}

export async function getFinding(payload: unknown): Promise<FindingPage> {
  if (!(await isSetupReady())) return { outcome: 'NO_SETUP' };
  return readFinding(payload, forgeSql);
}
