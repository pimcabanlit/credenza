// The agent's inputs, checked on the server (REVIEW.md rule 8). Rovo's model fills them in from the
// conversation, so each is untrusted: only the forms below get through, and each is then checked
// against what exists (the book's cohorts, the aggregates' months, a saved finding) by the action.
// An empty string counts as left out, because Rovo sends one for an optional input it didn't fill.

import { AGGREGATE_MOBS, checkExplanationText, DRAFT_KINDS, isDraftKind, isFindingId, type DraftKind } from '@credenza/core';

export type Inputs = Record<string, unknown>;

/** A year (`2024`) or a quarter (`2024Q1`), as the page names them. */
const GROUP = /^\d{4}(Q[1-4])?$/;

/** The most cohorts one get-cohort-curves call takes. */
export const MAX_COHORTS = 4;

/** The input as trimmed text, or null when it was left out. A value that isn't text is kept, to be refused. */
function given(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value.trim() === '' ? null : value.trim();
  return value;
}

/** One cohort: `2024`, `2024Q1`, or `2024 q1`, written the page's way; or why not. */
export function cohortOf(value: unknown): string | { reason: string } | null {
  const v = given(value);
  if (v === null) return null;
  const text = typeof v === 'number' && Number.isInteger(v) ? String(v) : v;
  if (typeof text !== 'string' || text.length > 10) return { reason: 'A cohort is a year, such as 2024, or a quarter, such as 2024Q1.' };
  const group = text.toUpperCase().replace(/\s+/g, '');
  return GROUP.test(group) ? group : { reason: 'A cohort is a year, such as 2024, or a quarter, such as 2024Q1.' };
}

/** The same period a year before: 2023 for 2024, 2023Q1 for 2024Q1. The baseline when a target is given alone. */
export function yearBefore(cohort: string): string {
  return `${Number(cohort.slice(0, 4)) - 1}${cohort.slice(4)}`;
}

/** A list of cohorts, separated by commas or spaces, at most MAX_COHORTS, each once; or why not. */
export function cohortList(value: unknown): string[] | { reason: string } | null {
  const v = given(value);
  if (v === null) return null;
  if (typeof v !== 'string' || v.length > 60) return { reason: `Give up to ${MAX_COHORTS} cohorts, separated by commas, such as "2023, 2024".` };
  const parts = v.split(/[,;]|\s+and\s+|\s+(?=\d{4})/i).map((p) => p.trim()).filter((p) => p !== '');
  const out: string[] = [];
  for (const part of parts) {
    const group = cohortOf(part);
    if (group === null) continue;
    if (typeof group !== 'string') return group;
    if (!out.includes(group)) out.push(group);
  }
  if (out.length === 0) return null;
  if (out.length > MAX_COHORTS) return { reason: `Give at most ${MAX_COHORTS} cohorts at a time.` };
  return out;
}

/** A month on book the aggregates hold; or why not. */
export function monthsOnBookOf(value: unknown): number | { reason: string } | null {
  const v = given(value);
  if (v === null) return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,3}$/.test(v) ? Number(v) : NaN;
  if (!(AGGREGATE_MOBS as readonly number[]).includes(n)) return { reason: `Months on book must be one of ${AGGREGATE_MOBS.join(', ')}.` };
  return n;
}

/** A finding's id, as explain-cdr-change returns it; or why not. */
export function findingIdOf(value: unknown): string | { reason: string } {
  const v = given(value);
  const id = typeof v === 'string' ? v.toLowerCase() : v;
  if (!isFindingId(id)) return { reason: 'That is not a finding id. explain-cdr-change saves a finding and returns its id.' };
  return id;
}

/**
 * Follow-up kinds, as get-follow-ups names them (`EXCEPTIONS`, `POLICY_LIMIT`), separated by commas, each
 * once; written loosely (`policy limit`, `income-checks`) too. Null when left out; or why not.
 */
export function draftKindsOf(value: unknown): DraftKind[] | { reason: string } | null {
  const v = given(value);
  if (v === null) return null;
  const reason = { reason: `Follow-up kinds are ${DRAFT_KINDS.join(', ')}, separated by commas, as get-follow-ups lists them.` };
  if (typeof v !== 'string' || v.length > 100) return reason;
  const out: DraftKind[] = [];
  for (const part of v.split(/[,;]|\s+and\s+/i)) {
    const kind = part.trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (kind === '') continue;
    if (!isDraftKind(kind)) return reason;
    if (!out.includes(kind)) out.push(kind);
  }
  return out.length > 0 ? out : null;
}

/** The agent's explanation, tidied by core's rules (quotes round the whole text taken off, at most 4,000 characters). */
export function explanationOf(value: unknown): string | { reason: string } {
  const tidy = checkExplanationText(value);
  return typeof tidy === 'string' ? tidy : { reason: `${tidy.error} save-explanation takes the explanation as written for the person, with each number as an action returned it.` };
}
