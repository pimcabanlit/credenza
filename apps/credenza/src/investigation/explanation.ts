// The finding page's Explanation tab (Phase 4, task 3; docs/architecture.md, "The checked explanation"):
// the agent's newest saved explanation of a finding, with every number in it checked by core's
// `checkExplanation` against the steps it may draw on: every agent step about the finding, and the
// curves the person who saved it read in the 2 hours before. The check runs each time the tab is read,
// never trusting a verdict stored at save time; the steps it reads never change once written.
//
// The `save-explanation` action (src/rovo/explanation.ts) gives the agent the same verdict when it saves.

import {
  checkExplanation,
  explanationStepsQuery,
  findingQuery,
  isFindingId,
  latestExplanationQuery,
  parseExplanation,
  parseSteps,
  type CheckedText,
  type ExplanationRow,
  type FindingRow,
  type NumberOrigin,
  type SavedExplanation,
  type SqlRunner,
  type StepRow,
} from '@credenza/core';
import { forgeSql } from '../db/forge-sql';
import { isSetupReady } from '../setup/service';
import type { ExplanationView, NumberOriginView } from '../shared/explanation';

/** The explanation checked against the steps it may draw on, and whether there were more steps than the check reads. */
export async function checkSaved(runner: SqlRunner, saved: Pick<SavedExplanation, 'findingId' | 'accountId' | 'savedAt'>, text: string): Promise<{ result: CheckedText<NumberOrigin>; more: boolean }> {
  const { steps, more } = parseSteps(await runner.read<StepRow>(explanationStepsQuery(saved)));
  return { result: checkExplanation(text, steps), more };
}

/** Each number that matched, once (as written), with the first place it matched. */
export function originsOf(result: CheckedText<NumberOrigin>): NumberOriginView[] {
  const seen = new Set<string>();
  const out: NumberOriginView[] = [];
  for (const n of result.checked) {
    if (!n.ref || seen.has(n.raw)) continue;
    seen.add(n.raw);
    out.push({ number: n.raw, figure: n.ref.figure ?? null, part: n.ref.in, actionKey: n.ref.actionKey, at: n.ref.at });
  }
  return out;
}

export async function readExplanation(payload: unknown, runner: SqlRunner): Promise<ExplanationView> {
  const findingId = payload && typeof payload === 'object' ? (payload as { findingId?: unknown }).findingId : undefined;
  if (!isFindingId(findingId)) return { outcome: 'NOT_FOUND' };
  const [finding] = await runner.read<FindingRow>(findingQuery(findingId));
  if (!finding) return { outcome: 'NOT_FOUND' };
  const [row] = await runner.read<ExplanationRow>(latestExplanationQuery(findingId));
  if (!row) return { outcome: 'NONE' };
  const saved = parseExplanation(row);
  const { result, more } = await checkSaved(runner, saved, saved.text);
  return {
    outcome: 'READY',
    savedBy: saved.accountId,
    savedAt: saved.savedAt,
    segments: result.segments.map((s) => (s.number ? { text: s.text, checked: s.number.ref !== undefined } : { text: s.text })),
    origins: originsOf(result),
    unchecked: result.unchecked,
    more,
  };
}

export async function getExplanation(payload: unknown): Promise<ExplanationView> {
  return (await isSetupReady()) ? readExplanation(payload, forgeSql) : { outcome: 'NO_SETUP' };
}
