// The Investigations section's words (src/frontend/workspace-text.ts), apart from UI Kit: the four evidence
// levels (docs/build-plan.md), none of which says a segment caused anything; a status's lozenge; the list's
// rows; the side menu against the routes; its counts; the Summary's next step for each state of the
// follow-ups; and the Activity's lines, newest first.
import { describe, expect, it } from 'vitest';
import { cohortsFor } from '@credenza/core';
import { PARTS } from '../src/frontend/routing';
import {
  activityNotes,
  activityWords,
  EVIDENCE,
  evidenceWords,
  EXPLANATION_HINT,
  investigationRows,
  MENU,
  menuCounts,
  nextStep,
  partLabel,
  segmentLevel,
  standingFacts,
  STATUS,
} from '../src/frontend/workspace-text';
import type { ActivityLine, ActivityView } from '../src/shared/decisions';
import type { FollowUpsView, FollowUpView } from '../src/shared/follow-ups';
import type { ExplainView, FindingView, RelatedWorkView } from '../src/shared/investigation';

const f: FindingView = {
  findingId: '0f3c2a1b-9d8e-8c7b-a6f5-e4d3c2b1a090',
  target: '2024',
  baseline: '2023',
  targetCohorts: cohortsFor('2024'),
  baselineCohorts: cohortsFor('2023'),
  asOfPeriod: '202510',
  segment: [
    { dimension: 'channel', segment: 'WEBI' },
    { dimension: 'riskBand', segment: 'C' },
    { dimension: 'incomeVerified', segment: 'NVRF' },
  ],
  metric: 'CDR',
  monthsOnBook: 12,
  baselineValue: 0.181701,
  currentValue: 0.27751,
  delta: 0.095809,
  createdAt: '2026-11-30 08:09:12',
  status: 'OPEN',
  ownerAccountId: null,
  openedBy: null,
  statusChangedBy: null,
  statusChangedAt: null,
};

const action = (status: FollowUpView['status'], n: number): FollowUpView => ({
  actionId: `00000000-0000-8000-8000-00000000000${n}`,
  title: `Follow-up ${n}`,
  description: 'Text',
  draft: null,
  status,
  jiraKey: status === 'CREATED' ? `LEO-39${n}` : null,
  href: status === 'CREATED' ? `/browse/LEO-39${n}` : null,
  proposedBy: 'user-1',
  proposedAt: '2026-12-02 01:22:00',
  decidedBy: null,
  decidedAt: null,
  asDrafted: true,
});
const followUps = (actions: FollowUpView[], drafts = 0): FollowUpsView => ({
  outcome: 'READY',
  project: null,
  approve: { state: 'READY' },
  drafts: Array.from({ length: drafts }, (_, i) => ({ draft: `D${i}`, title: 't', description: 'd' })),
  draftsBlocked: null,
  actions,
  more: false,
});

describe('the evidence levels', () => {
  it('are the four of the build plan, each with a lozenge and what it means', () => {
    expect(Object.values(EVIDENCE).map((e) => e.text)).toEqual(['Observed', 'Potential driver', 'Context', 'Confirmed finding']);
    for (const e of Object.values(EVIDENCE)) expect(e.hint.length).toBeGreaterThan(20);
    // Each level looks different, so the label doesn't rely on its words alone.
    expect(new Set(Object.values(EVIDENCE).map((e) => e.appearance)).size).toBe(4);
  });

  it('never say a segment caused anything', () => {
    for (const text of [...Object.values(EVIDENCE).flatMap((e) => [e.text, e.hint]), EXPLANATION_HINT]) expect(text).not.toMatch(/\bcaused\b|\bbecause of\b|\bdue to\b/i);
    expect(EVIDENCE.DRIVER.hint).toMatch(/not proof of a cause/);
    expect(EVIDENCE.CONTEXT.hint).toMatch(/not proof/);
  });

  it('call the segment a potential driver until the investigation is confirmed', () => {
    expect(segmentLevel('OPEN')).toBe('DRIVER');
    expect(segmentLevel('DISMISSED')).toBe('DRIVER');
    expect(segmentLevel('CLOSED')).toBe('DRIVER');
    expect(segmentLevel('CONFIRMED')).toBe('CONFIRMED');
  });
});

describe('the list', () => {
  it('shows each investigation with its status, owner, cohorts and figures as saved', () => {
    expect(investigationRows([f, { ...f, status: 'CONFIRMED', ownerAccountId: 'user-2' }], 'Asia/Manila')).toEqual([
      {
        findingId: f.findingId,
        name: 'Channel: Web, Risk band: C, Income: Not verified',
        status: 'OPEN',
        ownerAccountId: null,
        cohorts: '2024 against 2023, at 12 months',
        values: '18.17% to 27.75%',
        change: '+9.58',
        opened: 'Nov 30, 2026, 4:09 PM',
      },
      expect.objectContaining({ status: 'CONFIRMED', ownerAccountId: 'user-2' }),
    ]);
    expect(Object.values(STATUS).map((s) => s.text)).toEqual(['Open', 'Confirmed', 'Dismissed', 'Closed']);
    expect(standingFacts({ ...f, statusChangedAt: '2026-12-03 02:00:00' }, 'Asia/Manila')).toEqual({ opened: 'Nov 30, 2026, 4:09 PM', dataTo: 'October 2025', statusChanged: 'Dec 3, 2026, 10:00 AM' });
    expect(standingFacts(f, 'Asia/Manila').statusChanged).toBeNull();
  });
});

describe("an investigation's side menu", () => {
  it("lists every section of the routes once, in the routes' order, the decision last", () => {
    expect(MENU.map((g) => g.heading)).toEqual(['Investigation', 'Evidence', 'Decision']);
    expect(MENU.flatMap((g) => g.parts.map((p) => p.part))).toEqual([...PARTS]);
    expect(MENU.flatMap((g) => g.parts.map((p) => p.label))).toEqual(['Summary', 'Analysis', 'Policies', 'Exception tickets', 'Related work', 'Explanation', 'Follow-ups', 'Activity']);
    expect(partLabel('follow-ups')).toBe('Follow-ups');
  });

  it('counts what each section holds once it has been read, and nothing before', () => {
    expect(menuCounts({})).toEqual({});
    const explain: ExplainView = {
      outcome: 'READY',
      policies: [],
      pages: {
        state: 'READY',
        versions: [
          { policyVersion: 'UL-v2', searchedFor: 'x', pages: [{ id: '1', title: 'UL-v2', space: null, href: '/1' }] },
          { policyVersion: 'UL-v3', searchedFor: 'y', pages: [{ id: '2', title: 'UL-v3', space: null, href: '/2' }] },
        ],
      },
      tickets: { state: 'READY', refs: [], more: false, old: 0, tickets: Array.from({ length: 11 }, (_, i) => ({ key: `CRX-${i}`, summary: 's', status: null, href: '/b' })) },
    };
    const related: RelatedWorkView = {
      outcome: 'READY',
      started: { pages: [], issues: [] },
      pages: [{ id: '9', title: 'p', href: '/9', from: [] }],
      issues: [{ key: 'LEO-1', summary: 's', href: '/b', from: [] }, { key: 'LEO-2', summary: 's', href: '/b', from: [] }],
      people: [{ accountId: 'a', name: 'A', roles: [] }],
      partial: false,
    };
    const activity: ActivityView = { outcome: 'READY', investigation: null as never, lines: [line({ kind: 'OPENED' })], more: false };
    expect(menuCounts({ explain, related, followUps: followUps([action('CREATED', 1), action('REJECTED', 2)]), activity })).toEqual({ policies: 2, tickets: 11, related: 3, 'follow-ups': 2, activity: 1 });
    // A search that could not run has no count, and the rest still shows.
    expect(menuCounts({ explain: { ...explain, pages: { state: 'NOT_CONNECTED' } } })).toEqual({ tickets: 11 });
    expect(menuCounts({ explain: { outcome: 'NO_BOOK' }, related: { outcome: 'UNAVAILABLE' }, followUps: { outcome: 'NOT_FOUND' }, activity: { outcome: 'NOT_FOUND' } })).toEqual({});
  });
});

describe("the Summary's next step", () => {
  it('follows the follow-ups as they are, and names the section it is done in', () => {
    expect(nextStep('OPEN', undefined)).toEqual({ text: 'Read the evidence, starting with the policies these loans were booked under.', link: { label: 'Open Policies', part: 'policies' } });
    expect(nextStep('OPEN', followUps([], 3))).toEqual({
      text: 'Credenza drafted 3 follow-ups from the evidence. Read the evidence, then propose the ones worth doing.',
      link: { label: 'Open Follow-ups', part: 'follow-ups' },
    });
    expect(nextStep('OPEN', followUps([], 0)).link.part).toBe('policies');
    expect(nextStep('OPEN', followUps([action('PROPOSED', 1), action('CREATED', 2)])).text).toBe('1 follow-up waits for a decision.');
    expect(nextStep('OPEN', followUps([action('PROPOSED', 1), action('PROPOSED', 2)])).text).toBe('2 follow-ups wait for a decision.');
    expect(nextStep('OPEN', followUps([action('APPROVED', 1), action('CREATED', 2)]))).toEqual({ text: '1 approved follow-up has no Jira issue yet.', link: { label: 'Open Follow-ups', part: 'follow-ups' } });
    expect(nextStep('OPEN', followUps([action('CREATED', 1), action('CREATED', 2), action('REJECTED', 3)]))).toEqual({
      text: "2 follow-ups have Jira issues and 1 was rejected. Read the agent's explanation against the evidence.",
      link: { label: 'Open Explanation', part: 'explanation' },
    });
    expect(nextStep('OPEN', followUps([action('CREATED', 1)])).text).toBe("1 follow-up has a Jira issue. Read the agent's explanation against the evidence.");
    expect(nextStep('OPEN', followUps([action('REJECTED', 1), action('REJECTED', 2)])).text).toBe("2 follow-ups were rejected. Read the agent's explanation against the evidence.");
  });

  it('points to Activity once the investigation is decided', () => {
    for (const [status, word] of [['CONFIRMED', 'confirmed'], ['DISMISSED', 'dismissed'], ['CLOSED', 'closed']] as const) {
      expect(nextStep(status, followUps([action('PROPOSED', 1)]))).toEqual({ text: `This investigation is ${word}. Activity shows who decided, when and why.`, link: { label: 'Open Activity', part: 'activity' } });
    }
  });
});

function line(over: Partial<ActivityLine>): ActivityLine {
  return { at: '2026-12-02 01:20:01', kind: 'OPENED', actorAccountId: null, from: null, to: null, reason: null, followUp: null, evidence: null, logged: true, ...over };
}

describe('the Activity', () => {
  const followUp = { actionId: 'a1', title: "Review UL-v3's income verification", jiraKey: 'LEO-396' };
  const evidence = { pages: ['1', '2'], issues: ['CRX-1'], followUps: [{ actionId: 'a1', status: 'CREATED', jiraKey: 'LEO-396' }], explanationStepId: 's1' };
  const lines: ActivityLine[] = [
    line({ kind: 'OPENED', actorAccountId: 'user-1', to: 'OPEN', logged: false }),
    line({ at: '2026-12-02 01:22:00', kind: 'FOLLOW_UP', actorAccountId: 'user-1', to: 'PROPOSED', followUp }),
    line({ at: '2026-12-02 01:23:00', kind: 'FOLLOW_UP', actorAccountId: 'user-2', from: 'PROPOSED', to: 'APPROVED', followUp }),
    line({ at: '2026-12-02 01:23:05', kind: 'FOLLOW_UP', actorAccountId: 'user-2', from: 'APPROVED', to: 'CREATED', followUp }),
    line({ at: '2026-12-02 01:24:00', kind: 'OWNER', actorAccountId: 'user-2', to: 'user-2' }),
    line({ at: '2026-12-03 02:00:00', kind: 'STATUS', actorAccountId: 'user-2', from: 'OPEN', to: 'CONFIRMED', reason: 'The committee minutes agree.', evidence }),
    line({ at: '2026-12-03 03:00:00', kind: 'OWNER', actorAccountId: 'user-2', from: 'user-2', to: null }),
  ];

  it('is worded newest first: who, what, the follow-up and its issue, the reason and the evidence then', () => {
    const words = activityWords(lines, 'Asia/Manila');
    expect(words.map((w) => [w.at, w.actorAccountId, w.verb, w.followUp, w.issueKey])).toEqual([
      ['Dec 3, 2026, 11:00 AM', 'user-2', 'gave up the investigation', null, null],
      ['Dec 3, 2026, 10:00 AM', 'user-2', 'changed the status from Open to Confirmed', null, null],
      ['Dec 2, 2026, 9:24 AM', 'user-2', 'took the investigation', null, null],
      ['Dec 2, 2026, 9:23 AM', 'user-2', 'created the Jira issue for the follow-up', followUp.title, 'LEO-396'],
      ['Dec 2, 2026, 9:23 AM', 'user-2', 'approved the follow-up', followUp.title, null],
      ['Dec 2, 2026, 9:22 AM', 'user-1', 'proposed the follow-up', followUp.title, null],
      ['Dec 2, 2026, 9:20 AM', 'user-1', 'opened the investigation', null, null],
    ]);
    expect(words[1]).toMatchObject({ reason: 'The committee minutes agree.', evidence: "Evidence on record then: 2 Confluence pages, 1 Jira issue, 1 follow-up, the agent's explanation." });
    expect(new Set(words.map((w) => w.key)).size).toBe(lines.length);
    // Only a status change shows a reason and evidence.
    expect(words.filter((w) => w.reason !== null || w.evidence !== null)).toHaveLength(1);
  });

  it('says a line without a person in the passive, and names a follow-up with no title', () => {
    const [rejected, opened] = activityWords([line({ kind: 'OPENED' }), line({ kind: 'FOLLOW_UP', to: 'REJECTED', followUp: { actionId: 'a2', title: '', jiraKey: null }, logged: false })]);
    expect(opened).toMatchObject({ actorAccountId: null, lead: 'The investigation was opened' });
    expect(rejected).toMatchObject({ actorAccountId: null, lead: 'Follow-up rejected:', followUp: 'a follow-up', issueKey: null });
    expect(evidenceWords({ pages: [], issues: [], followUps: [], explanationStepId: null })).toBe('No evidence was on record then.');
    expect(activityWords([line({ kind: 'OWNER', actorAccountId: 'user-1', from: 'user-2', to: 'user-3' })])[0]!.verb).toBe('changed the owner');
  });

  it('says when some of it is read from the follow-ups, or the log holds more', () => {
    const view = (over: Partial<Extract<ActivityView, { outcome: 'READY' }>>) => ({ outcome: 'READY' as const, investigation: null as never, lines, more: false, ...over });
    expect(activityNotes(view({}))).toEqual([]);
    expect(activityNotes(view({ lines: [...lines, line({ kind: 'FOLLOW_UP', to: 'REJECTED', followUp, logged: false })], more: true }))).toEqual([
      'Changes made before the decision log existed are read from the follow-ups themselves.',
      'The newest changes are listed.',
    ]);
  });
});
