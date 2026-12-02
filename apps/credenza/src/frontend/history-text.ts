// Decision history's words (Phase 6, task 6), pure so they are unit tested (test/history.test.ts). Each line
// is worded as the investigation's Activity words it (`activityWords`), with the investigation it belongs to,
// the result as a lozenge, and the evidence on record then as links.

import type { DecisionHistoryView, HistoryLine } from '../shared/decisions';
import { whenText } from './book-text';
import { STATUS as FOLLOW_UP_STATUS } from './follow-ups-text';
import { activityWords, STATUS, type ActivityWords } from './workspace-text';

type Appearance = 'default' | 'inprogress' | 'removed' | 'success' | 'moved' | 'new';
type Ready = Extract<DecisionHistoryView, { outcome: 'READY' }>;

export const HISTORY_LEAD = 'Who decided what, when and why, across investigations, newest first, from the decision log.';
export const APPEND_ONLY = 'The decision log is only ever added to: nothing here can be edited or deleted.';
export const EVERY_INVESTIGATION = 'Every investigation';

/** The most Jira keys a line links before it says how many more. */
export const MAX_KEYS_SHOWN = 5;

export interface HistoryWords extends ActivityWords {
  findingId: string;
  investigation: string;
  /** What the change came to, as a lozenge; null for an owner change. */
  result: { text: string; appearance: Appearance } | null;
  /** The evidence on record then, as links: the pages, the first Jira keys and how many more, the agent's explanation. */
  links: { pages: number; issues: string[]; moreIssues: number; explanation: boolean } | null;
}

function resultOf(line: HistoryLine): HistoryWords['result'] {
  switch (line.kind) {
    case 'OPENED':
      return STATUS.OPEN;
    case 'STATUS':
      return line.to !== null && line.to in STATUS ? STATUS[line.to as keyof typeof STATUS] : null;
    case 'OWNER':
      return null;
    case 'FOLLOW_UP':
      return line.to !== null && line.to in FOLLOW_UP_STATUS ? FOLLOW_UP_STATUS[line.to as keyof typeof FOLLOW_UP_STATUS] : null;
  }
}

/** The lines, newest first, as the page words them. */
export function historyWords(lines: readonly HistoryLine[], timeZone?: string): HistoryWords[] {
  // `activityWords` takes a list oldest first and gives it back newest first.
  const words = activityWords([...lines].reverse(), timeZone);
  return lines.map((line, i) => ({
    ...words[i]!,
    key: `${i}`,
    findingId: line.findingId,
    investigation: line.investigation,
    result: resultOf(line),
    links: line.evidence
      ? {
          pages: line.evidence.pages.length,
          issues: line.evidence.issues.slice(0, MAX_KEYS_SHOWN),
          moreIssues: Math.max(0, line.evidence.issues.length - MAX_KEYS_SHOWN),
          explanation: line.evidence.explanationStepId !== null,
        }
      : null,
  }));
}

/** A Jira issue's address on this site. */
export const issuePath = (key: string) => `/browse/${encodeURIComponent(key)}`;

/** What is said under the lines. */
export function historyNotes(view: Ready, timeZone?: string): string[] {
  return [
    ...(view.lines.some((l) => l.kind === 'FOLLOW_UP' && !l.logged) ? ['Changes made before the decision log existed are read from the follow-ups themselves.'] : []),
    ...(view.cutoff ? [`The newest decisions are listed, back to ${whenText(view.cutoff, timeZone)}. Pick an investigation to see all of its own.`] : view.more ? ['The newest changes are listed.'] : []),
    APPEND_ONLY,
  ];
}

/** When there is nothing to show yet. */
export const emptyWords = (view: Ready) => (view.findingId ? 'Nothing has been decided on this investigation yet.' : 'No investigation has been saved yet. Decisions show here once one is.');

/** The picker's options: every investigation, then each by name and cohorts. */
export function pickerOptions(view: Ready): Array<{ label: string; value: string }> {
  return [{ label: EVERY_INVESTIGATION, value: '' }, ...view.investigations.map((i) => ({ label: i.cohorts ? `${i.name} (${i.cohorts})` : i.name, value: i.findingId }))];
}
