// Decision history's words (src/frontend/history-text.ts, Phase 6 task 6): each line worded as Activity words
// it, with its investigation, the result as a lozenge, the evidence as links (at most five Jira keys, then how
// many more), the notes under the lines, and the picker.

import { describe, expect, it } from 'vitest';
import { APPEND_ONLY, emptyWords, EVERY_INVESTIGATION, historyNotes, historyWords, issuePath, pickerOptions } from '../src/frontend/history-text';
import { activityWords } from '../src/frontend/workspace-text';
import type { DecisionHistoryView, HistoryLine } from '../src/shared/decisions';

type Ready = Extract<DecisionHistoryView, { outcome: 'READY' }>;
const F = 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1';

const line = (over: Partial<HistoryLine> = {}): HistoryLine => ({
  at: '2026-12-02 02:00:00',
  kind: 'STATUS',
  actorAccountId: 'acc-1',
  from: 'OPEN',
  to: 'CONFIRMED',
  reason: 'The cap explains it.',
  followUp: null,
  evidence: { pages: ['1', '2'], issues: ['LEO-1', 'LEO-2', 'LEO-3', 'LEO-4', 'LEO-5', 'LEO-6', 'LEO-7'], followUps: [], explanationStepId: 'step' },
  logged: true,
  findingId: F,
  investigation: 'Channel: Web',
  ...over,
});

const view = (over: Partial<Ready> = {}): Ready => ({ outcome: 'READY', findingId: null, lines: [], investigations: [], cutoff: null, more: false, ...over });

describe("Decision history's words", () => {
  it("words each line as Activity does, newest first, with its investigation, result and evidence links", () => {
    const lines = [
      line(),
      line({ kind: 'FOLLOW_UP', from: 'APPROVED', to: 'CREATED', reason: null, evidence: null, followUp: { actionId: 'a', title: 'Review the cap', jiraKey: 'LEO-9' }, at: '2026-12-02 01:00:00' }),
      line({ kind: 'OWNER', from: null, to: 'acc-1', reason: null, evidence: null, at: '2026-12-02 00:30:00' }),
      line({ kind: 'OPENED', from: null, to: 'OPEN', reason: null, evidence: null, logged: false, at: '2026-12-01 00:00:00' }),
    ];
    const words = historyWords(lines, 'UTC');
    const activity = activityWords([...lines].reverse(), 'UTC');
    expect(words.map((w) => [w.at, w.verb, w.followUp, w.issueKey])).toEqual(activity.map((w) => [w.at, w.verb, w.followUp, w.issueKey]));
    expect(words.map((w) => w.result?.text ?? null)).toEqual(['Confirmed', 'Created', null, 'Open']);
    expect(words[0]).toMatchObject({ findingId: F, investigation: 'Channel: Web', reason: 'The cap explains it.', links: { pages: 2, issues: ['LEO-1', 'LEO-2', 'LEO-3', 'LEO-4', 'LEO-5'], moreIssues: 2, explanation: true } });
    expect(words[1]).toMatchObject({ issueKey: 'LEO-9', links: null });
    expect(new Set(words.map((w) => w.key)).size).toBe(4);
    expect(issuePath('LEO-9')).toBe('/browse/LEO-9');
  });

  it('says what is left out, and that the log is only ever added to', () => {
    expect(historyNotes(view({ lines: [line()] }), 'UTC')).toEqual([APPEND_ONLY]);
    expect(historyNotes(view({ lines: [line({ kind: 'FOLLOW_UP', logged: false })], cutoff: '2026-11-30 10:00:00', more: true }), 'UTC')).toEqual([
      'Changes made before the decision log existed are read from the follow-ups themselves.',
      expect.stringMatching(/^The newest decisions are listed, back to .*2026.*\. Pick an investigation to see all of its own\.$/),
      APPEND_ONLY,
    ]);
    expect(historyNotes(view({ findingId: F, more: true }), 'UTC')).toEqual(['The newest changes are listed.', APPEND_ONLY]);
    expect(emptyWords(view())).toMatch(/No investigation has been saved yet/);
    expect(emptyWords(view({ findingId: F }))).toBe('Nothing has been decided on this investigation yet.');
  });

  it('offers every investigation first, then each by name and cohorts', () => {
    expect(pickerOptions(view({ investigations: [{ findingId: F, name: 'Channel: Web', cohorts: '2024 against 2023, at 12 months' }, { findingId: 'b', name: 'Other', cohorts: '' }] }))).toEqual([
      { label: EVERY_INVESTIGATION, value: '' },
      { label: 'Channel: Web (2024 against 2023, at 12 months)', value: F },
      { label: 'Other', value: 'b' },
    ]);
  });
});
