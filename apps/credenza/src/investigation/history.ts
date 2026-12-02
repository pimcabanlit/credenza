// Decision history (docs/build-plan.md, Phase 6 task 6; docs/architecture.md, "Govern"): who decided what,
// when and why, across investigations, newest first. It adds and changes no decision, and the log it reads is
// append-only (core's `decisions.ts`). For one investigation it reads as Activity does, so, like Activity, it
// first finishes a status or owner change that stopped between its event and its row (`settle`).
//
// For one investigation it is exactly its Activity (`readActivity`, the same function), newest first. For
// every investigation it is each one's activity merged by core's `historyOf`: the newest events across the
// log, the newest investigations and those the events belong to, and their follow-ups. When the log or the
// investigations hold more than is read, nothing older than the cutoff is shown, and the page says so.

import {
  actionsForFindingsQuery,
  findingsByIdQuery,
  historyCutoff,
  historyOf,
  isFindingId,
  listFindingsQuery,
  MAX_FINDINGS_BY_ID,
  MAX_ACTIONS,
  MAX_FINDINGS_FOR_ACTIONS,
  parseAction,
  parseFinding,
  parseFindingList,
  parseRecentEvents,
  recentEventsQuery,
  type ActionRow,
  type EventRow,
  type Finding,
  type FindingAction,
  type FindingRow,
  type SqlRunner,
} from '@credenza/core';
import { forgeSql } from '../db/forge-sql';
import { comparisonWords, segmentWords } from '../frontend/findings-text';
import { isSetupReady } from '../setup/service';
import type { DecisionHistoryView, HistoryInvestigation } from '../shared/decisions';
import { activityLine, readActivity } from './decisions';
import { findingView } from './findings';

export interface HistoryDeps {
  runner: SqlRunner;
  log: (line: string) => void;
}

const chunks = <T>(items: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

const nameOf = (f: Finding): HistoryInvestigation => {
  const view = findingView(f);
  return { findingId: f.findingId, name: segmentWords(view.segment), cohorts: comparisonWords(view) };
};

/** `{ findingId? }`: one investigation's history, or every one's. */
export async function readDecisionHistory(payload: unknown, deps: HistoryDeps): Promise<DecisionHistoryView> {
  const asked = payload && typeof payload === 'object' ? (payload as { findingId?: unknown }).findingId : undefined;
  const listed = parseFindingList(await deps.runner.read<FindingRow>(listFindingsQuery()));
  const investigations = listed.findings.map(nameOf);

  if (asked !== undefined && asked !== null && asked !== '') {
    if (!isFindingId(asked)) return { outcome: 'NOT_FOUND' };
    const activity = await readActivity({ findingId: asked }, deps);
    if (activity.outcome !== 'READY') return { outcome: activity.outcome };
    let named = investigations.find((i) => i.findingId === asked);
    if (!named) {
      const [row] = await deps.runner.read<FindingRow>(findingsByIdQuery([asked]));
      named = row ? nameOf(parseFinding(row)) : { findingId: asked, name: 'An investigation not listed', cohorts: '' };
      investigations.push(named);
    }
    const name = named.name;
    deps.log(`Decision history for ${asked}: ${activity.lines.length} lines`);
    return {
      outcome: 'READY',
      findingId: asked,
      lines: [...activity.lines].reverse().map((l) => ({ ...l, findingId: asked, investigation: name })),
      investigations,
      cutoff: null,
      more: activity.more,
    };
  }

  const { events, more: eventsMore } = parseRecentEvents(await deps.runner.read<EventRow>(recentEventsQuery()));
  const findings = new Map(listed.findings.map((f) => [f.findingId, f]));
  const missing = [...new Set(events.map((e) => e.findingId))].filter((id) => !findings.has(id));
  for (const ids of chunks(missing, MAX_FINDINGS_BY_ID)) {
    for (const row of await deps.runner.read<FindingRow>(findingsByIdQuery(ids))) findings.set(String(row.finding_id), parseFinding(row));
  }
  const actions: FindingAction[] = [];
  let actionsMore = false;
  for (const ids of chunks([...findings.keys()], MAX_FINDINGS_FOR_ACTIONS)) {
    const rows = await deps.runner.read<ActionRow>(actionsForFindingsQuery(ids));
    // Past the cap, some follow-ups read from their rows may be left out: the page says the newest are listed.
    actionsMore ||= rows.length > ids.length * MAX_ACTIONS;
    actions.push(...rows.slice(0, ids.length * MAX_ACTIONS).map(parseAction));
  }
  const cutoff = historyCutoff(events, eventsMore, listed.findings, listed.more);
  const names = new Map([...findings.values()].map((f) => [f.findingId, nameOf(f).name]));
  const byId = new Map(actions.map((a) => [a.actionId, a]));
  const lines = historyOf([...findings.values()], actions, events, cutoff).map((e) => ({ ...activityLine(e, byId), findingId: e.findingId, investigation: names.get(e.findingId) ?? 'An investigation not listed' }));
  deps.log(`Decision history: ${lines.length} lines from ${events.length} events, ${findings.size} investigations, ${actions.length} follow-ups${cutoff ? `, cut at ${cutoff}` : ''}`);
  return { outcome: 'READY', findingId: null, lines, investigations, cutoff, more: eventsMore || listed.more || actionsMore };
}

/** What the resolver calls, as the viewer. */
export async function getDecisionHistory(payload: unknown): Promise<DecisionHistoryView> {
  if (!(await isSetupReady())) return { outcome: 'NO_SETUP' };
  return readDecisionHistory(payload, { runner: forgeSql, log: (line) => console.log(`[credenza-history] ${line}`) });
}
