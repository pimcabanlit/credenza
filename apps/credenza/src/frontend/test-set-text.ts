// The words of the agent test set on Credenza admin (components/AgentTestSet.tsx). Pure, so the tests
// read them.

import type { ReadyTestSet, TestCaseView } from '../shared/test-set';
import { whenText } from './book-text';

export const TEST_SET_INTRO =
  "Fourteen fixed questions about the synthetic book. Open a question, ask it in Rovo, copy the agent's whole answer, paste it here and score it. Each score uses the calls the agent recorded for you after you asked, not what the answer says it did.";
export const ASK_ONE_AT_A_TIME = 'Ask one question at a time: a question is scored with the calls made until you ask the next one.';
export const ROVO_OFF = "Rovo isn't on for this site, so the questions can't be asked here.";
export const ROVO_FAILED = 'Rovo chat did not open. Open Rovo from the top bar, pick the Credenza agent and paste the question.';
export const PICK_A_QUESTION = 'Open a question to ask it.';
export const ANSWER_LABEL = "The agent's answer, copied from Rovo";
export const LOAD_FAILED = 'Credenza could not read the agent test set. Reload the page to try again.';
export const failed = (what: string) => `Credenza could not ${what}. Reload the page and try again.`;

/** "7 of 14 passed, 2 failed, 5 not scored yet. At least 13 must pass." */
export function scoreLine(view: Pick<ReadyTestSet, 'passed' | 'scored' | 'total' | 'passMark'>): string {
  const failedCount = view.scored - view.passed;
  const left = view.total - view.scored;
  const parts = [`${view.passed} of ${view.total} passed`];
  if (failedCount > 0) parts.push(`${failedCount} failed`);
  if (left > 0) parts.push(`${left} not scored yet`);
  return `${parts.join(', ')}. At least ${view.passMark} must pass.`;
}

/** Whether the set has passed, failed for good, or is still being run. */
export function scoreAppearance(view: Pick<ReadyTestSet, 'passed' | 'scored' | 'total' | 'passMark'>): 'success' | 'error' | 'information' {
  if (view.passed >= view.passMark) return 'success';
  if (view.total - (view.scored - view.passed) < view.passMark) return 'error';
  return 'information';
}

export type ResultWord = { text: string; appearance: 'success' | 'removed' | 'inprogress' | 'default' };

export function resultWord(c: Pick<TestCaseView, 'pass' | 'askedAt'>): ResultWord {
  if (c.pass === true) return { text: 'Passed', appearance: 'success' };
  if (c.pass === false) return { text: 'Failed', appearance: 'removed' };
  if (c.askedAt) return { text: 'Asked', appearance: 'inprogress' };
  return { text: 'Not asked', appearance: 'default' };
}

/** Who asked, and when, as people read it. */
export function askedLine(c: Pick<TestCaseView, 'askedAt' | 'askedByYou'>, timeZone?: string): string | null {
  if (!c.askedAt) return null;
  return `${c.askedByYou ? 'You asked it' : 'Another admin asked it'} on ${whenText(c.askedAt, timeZone)}.${c.askedByYou ? '' : " Its calls are theirs, so ask it again to score your own."}`;
}

export function callsLine(calls: readonly string[]): string {
  return calls.length === 0 ? 'The agent made no action calls.' : `The agent called ${calls.join(', ')}.`;
}
