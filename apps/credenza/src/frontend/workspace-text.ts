// What the Investigations section says, apart from UI Kit so it can be unit tested (test/workspace.test.ts):
// the four evidence levels and a status's lozenge, the list's rows, an investigation's side menu and its
// counts, the Summary's next step, the Analysis's line on the book loaded now, and the Activity's lines.
// The evidence levels are docs/build-plan.md's: nothing here says a segment caused anything.

import { periodText, whenText } from './book-text';
import { comparisonWords, segmentWords } from './findings-text';
import { percent, points } from './investigation-text';
import type { Part } from './routing';
import type { ActivityLine, ActivityView, InvestigationStatus } from '../shared/decisions';
import type { FollowUpsView } from '../shared/follow-ups';
import type { AnalysisView, ExplainView, FindingView, RelatedWorkView } from '../shared/investigation';

type Appearance = 'default' | 'inprogress' | 'moved' | 'removed' | 'success';

export type EvidenceLevel = 'OBSERVED' | 'DRIVER' | 'CONTEXT' | 'CONFIRMED';

/** Each level's name, its lozenge and what it means, shown on hover. */
export const EVIDENCE: Record<EvidenceLevel, { text: string; appearance: Appearance; hint: string }> = {
  OBSERVED: { text: 'Observed', appearance: 'inprogress', hint: "A figure Credenza's risk engine or a query computed from the book." },
  DRIVER: {
    text: 'Potential driver',
    appearance: 'moved',
    hint: 'A segment the drill-down found that passes its thresholds. It goes with the rise; that is not proof of a cause.',
  },
  CONTEXT: { text: 'Context', appearance: 'default', hint: 'What Confluence and Jira record. Linked evidence, not proof.' },
  CONFIRMED: {
    text: 'Confirmed finding',
    appearance: 'success',
    hint: 'A risk manager confirmed it, with a written reason and the evidence reviewed. Activity shows who, when and why.',
  },
};

/** The agent's explanation is its reading of the figures and the context: checked numbers, not a confirmed finding. */
export const EXPLANATION_HINT = "The agent's reading of the figures and the context. Its numbers are checked; its reasoning is not a confirmed finding.";

/** The segment's level: a potential driver until a risk manager confirms the investigation. */
export const segmentLevel = (status: InvestigationStatus): EvidenceLevel => (status === 'CONFIRMED' ? 'CONFIRMED' : 'DRIVER');

export const STATUS: Record<InvestigationStatus, { text: string; appearance: Appearance }> = {
  OPEN: { text: 'Open', appearance: 'default' },
  CONFIRMED: { text: 'Confirmed', appearance: 'success' },
  DISMISSED: { text: 'Dismissed', appearance: 'removed' },
  CLOSED: { text: 'Closed', appearance: 'default' },
};

export interface InvestigationRow {
  findingId: string;
  /** The segment, as the drill-down narrowed it. */
  name: string;
  status: InvestigationStatus;
  ownerAccountId: string | null;
  /** `2024 against 2023, at 12 months`. */
  cohorts: string;
  /** The figure for each group in the segment, before and after: `18.17% to 27.75%`. */
  values: string;
  /** In points: `+9.58`. */
  change: string;
  opened: string;
}

/** The list's rows, newest first as the server sends them. */
export function investigationRows(findings: readonly FindingView[], timeZone?: string): InvestigationRow[] {
  return findings.map((f) => ({
    findingId: f.findingId,
    name: segmentWords(f.segment),
    status: f.status,
    ownerAccountId: f.ownerAccountId,
    cohorts: comparisonWords(f),
    values: `${percent(f.baselineValue)} to ${percent(f.currentValue)}`,
    change: points(f.delta),
    opened: whenText(f.createdAt, timeZone),
  }));
}

/** The side menu: the order a risk manager works in, the decision last (docs/design-preferences.md). */
export const MENU: ReadonlyArray<{ heading: string; parts: ReadonlyArray<{ part: Part; label: string; icon: string }> }> = [
  {
    heading: 'Investigation',
    parts: [
      { part: 'summary', label: 'Summary', icon: 'overview' },
      { part: 'analysis', label: 'Analysis', icon: 'chart-trend' },
    ],
  },
  {
    heading: 'Evidence',
    parts: [
      { part: 'policies', label: 'Policies', icon: 'page' },
      { part: 'tickets', label: 'Exception tickets', icon: 'work-item' },
      { part: 'related', label: 'Related work', icon: 'link' },
    ],
  },
  {
    heading: 'Decision',
    parts: [
      { part: 'explanation', label: 'Explanation', icon: 'ai-agent' },
      { part: 'follow-ups', label: 'Follow-ups', icon: 'list-bulleted' },
      { part: 'activity', label: 'Activity', icon: 'recent' },
    ],
  },
];

export const partLabel = (part: Part) => MENU.flatMap((g) => g.parts).find((p) => p.part === part)!.label;

/** What each section holds, for the menu's badges; a section not read yet has no count. */
export function menuCounts(read: { explain?: ExplainView; related?: RelatedWorkView; followUps?: FollowUpsView; activity?: ActivityView }): Partial<Record<Part, number>> {
  const counts: Partial<Record<Part, number>> = {};
  if (read.explain?.outcome === 'READY') {
    const { pages, tickets } = read.explain;
    if (pages.state === 'READY') counts.policies = pages.versions.reduce((n, v) => n + v.pages.length, 0);
    if (tickets.state === 'READY') counts.tickets = tickets.tickets.length;
  }
  if (read.related?.outcome === 'READY') counts.related = read.related.issues.length + read.related.pages.length;
  if (read.followUps?.outcome === 'READY') counts['follow-ups'] = read.followUps.actions.length;
  if (read.activity?.outcome === 'READY') counts.activity = read.activity.lines.length;
  return counts;
}

/** The Summary's facts under "Where it stands", but for the people, which the page draws. */
export function standingFacts(f: FindingView, timeZone?: string): { opened: string; dataTo: string; statusChanged: string | null } {
  return { opened: whenText(f.createdAt, timeZone), dataTo: periodText(f.asOfPeriod), statusChanged: f.statusChangedAt ? whenText(f.statusChangedAt, timeZone) : null };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export interface NextStep {
  text: string;
  /** The section the step is done in. */
  link: { label: string; part: Part };
}

const open = (part: Part): NextStep['link'] => ({ label: `Open ${partLabel(part)}`, part });

/** The Summary's next step, written from the status and the follow-ups as they are. */
export function nextStep(status: InvestigationStatus, followUps: FollowUpsView | undefined): NextStep {
  if (status !== 'OPEN') return { text: `This investigation is ${STATUS[status].text.toLowerCase()}. Activity shows who decided, when and why.`, link: open('activity') };
  if (followUps?.outcome !== 'READY') return { text: 'Read the evidence, starting with the policies these loans were booked under.', link: open('policies') };
  const count = (s: string) => followUps.actions.filter((a) => a.status === s).length;
  const waiting = count('PROPOSED');
  if (waiting > 0) return { text: `${plural(waiting, 'follow-up')} ${waiting === 1 ? 'waits' : 'wait'} for a decision.`, link: open('follow-ups') };
  const approved = count('APPROVED');
  if (approved > 0) return { text: `${plural(approved, 'approved follow-up')} ${approved === 1 ? 'has' : 'have'} no Jira issue yet.`, link: open('follow-ups') };
  if (followUps.actions.length === 0) {
    if (followUps.drafts.length === 0) return { text: 'Read the evidence, starting with the policies these loans were booked under.', link: open('policies') };
    return { text: `Credenza drafted ${plural(followUps.drafts.length, 'follow-up')} from the evidence. Read the evidence, then propose the ones worth doing.`, link: open('follow-ups') };
  }
  const created = count('CREATED');
  const rejected = count('REJECTED');
  const parts = [
    ...(created > 0 ? [`${plural(created, 'follow-up')} ${created === 1 ? 'has a Jira issue' : 'have Jira issues'}`] : []),
    ...(rejected > 0 ? [`${created > 0 ? rejected : plural(rejected, 'follow-up')} ${rejected === 1 ? 'was' : 'were'} rejected`] : []),
  ];
  return { text: `${parts.join(' and ')}. Read the agent's explanation against the evidence.`, link: open('explanation') };
}

const AS_SAVED = 'The figures on Summary are as saved.';

/** What the Analysis says about its run on the book loaded now; a warning when it no longer ends as saved. */
export function analysisNote(view: Extract<AnalysisView, { outcome: 'READY' }>): { warning: boolean; text: string } {
  if (view.asSaved) return { warning: false, text: 'Run again on the book loaded now, the drill-down ends on the segment this investigation was saved with, with the same figures.' };
  if (view.drill.outcome === 'NO_BOOK') return { warning: false, text: `The book isn't loaded now, so the drill-down can't be run again. ${AS_SAVED}` };
  if (view.drill.outcome === 'FOUND') return { warning: true, text: `On the book loaded now the drill-down ends on another segment, or with other figures. ${AS_SAVED}` };
  return { warning: true, text: `On the book loaded now the drill-down no longer finds this segment. ${AS_SAVED}` };
}

export interface ActivityWords {
  key: string;
  at: string;
  /** Who did it; null when Credenza has no record of who, and `lead` then says it without a person. */
  actorAccountId: string | null;
  /** After the person's name: `approved the follow-up`. */
  verb: string;
  /** The whole lead without a person: `Follow-up approved:`. */
  lead: string;
  /** The follow-up the line is about, then its Jira issue once it has one. */
  followUp: string | null;
  issueKey: string | null;
  /** A status change's written reason, and what the investigation held then. */
  reason: string | null;
  evidence: string | null;
}

const FOLLOW_UP_VERBS: Record<string, [string, string]> = {
  PROPOSED: ['proposed the follow-up', 'Follow-up proposed:'],
  APPROVED: ['approved the follow-up', 'Follow-up approved:'],
  REJECTED: ['rejected the follow-up', 'Follow-up rejected:'],
  CREATED: ['created the Jira issue for the follow-up', 'Jira issue created for the follow-up'],
};

const statusText = (s: string | null) => (s !== null && s in STATUS ? STATUS[s as InvestigationStatus].text : (s ?? ''));

/** What an investigation held when its status changed: `2 Confluence pages, 13 Jira issues, 3 follow-ups, the agent's explanation`. */
export function evidenceWords(e: NonNullable<ActivityLine['evidence']>): string {
  const parts = [
    ...(e.pages.length > 0 ? [plural(e.pages.length, 'Confluence page')] : []),
    ...(e.issues.length > 0 ? [plural(e.issues.length, 'Jira issue')] : []),
    ...(e.followUps.length > 0 ? [plural(e.followUps.length, 'follow-up')] : []),
    ...(e.explanationStepId ? ["the agent's explanation"] : []),
  ];
  return parts.length > 0 ? `Evidence on record then: ${parts.join(', ')}.` : 'No evidence was on record then.';
}

function words(line: ActivityLine): Pick<ActivityWords, 'verb' | 'lead' | 'reason' | 'evidence'> {
  switch (line.kind) {
    case 'OPENED':
      return { verb: 'opened the investigation', lead: 'The investigation was opened', reason: null, evidence: null };
    case 'STATUS': {
      const change = `from ${statusText(line.from)} to ${statusText(line.to)}`;
      return { verb: `changed the status ${change}`, lead: `The status changed ${change}`, reason: line.reason, evidence: line.evidence ? evidenceWords(line.evidence) : null };
    }
    case 'OWNER': {
      if (line.to === null) return { verb: 'gave up the investigation', lead: 'The investigation was left with no owner', reason: null, evidence: null };
      const took = line.to === line.actorAccountId;
      return { verb: took ? 'took the investigation' : 'changed the owner', lead: 'The owner changed', reason: null, evidence: null };
    }
    case 'FOLLOW_UP': {
      const [verb, lead] = FOLLOW_UP_VERBS[line.to ?? ''] ?? ['changed the follow-up', 'Follow-up changed:'];
      return { verb, lead, reason: null, evidence: null };
    }
  }
}

/** The activity's lines, newest first, as the page words them. */
export function activityWords(lines: readonly ActivityLine[], timeZone?: string): ActivityWords[] {
  return lines
    .map((line, i) => ({
      key: `${i}`,
      at: whenText(line.at, timeZone),
      actorAccountId: line.actorAccountId,
      ...words(line),
      followUp: line.followUp ? line.followUp.title || 'a follow-up' : null,
      issueKey: line.kind === 'FOLLOW_UP' && line.to === 'CREATED' ? (line.followUp?.jiraKey ?? null) : null,
    }))
    .reverse();
}

/** What is said under the activity when some of it isn't from the log, or the log holds more. */
export function activityNotes(view: Extract<ActivityView, { outcome: 'READY' }>): string[] {
  return [
    ...(view.lines.some((l) => l.kind === 'FOLLOW_UP' && !l.logged) ? ['Changes made before the decision log existed are read from the follow-ups themselves.'] : []),
    ...(view.more ? ['The newest changes are listed.'] : []),
  ];
}
