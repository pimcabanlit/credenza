// What the Credenza panel on a follow-up issue says, apart from UI Kit so it can be unit tested
// (test/issue-context.test.ts): the investigation's name and cohorts, its figures as saved, who proposed and
// approved the follow-up, each state's sentence, and where its links go. The segment is a potential driver
// until a risk manager confirms the investigation; nothing here says it caused anything.

import { periodText, whenText } from './book-text';
import { comparisonWords, findingTiles, segmentWords } from './findings-text';
import { routePath, type Part } from './routing';
import type { IssueContextView } from '../shared/issue-context';

type Linked = Extract<IssueContextView, { outcome: 'LINKED' }>;

export const PANEL_TEXT = {
  lead: 'This issue is a follow-up from a Credenza investigation.',
  figuresHint: "The investigation's figures as saved, from Credenza's risk engine. They are never worked out again.",
  showRows: 'Show the rows',
  open: 'Open the investigation',
  notLinked: "Credenza has no follow-up recorded under this issue's key, so there is no investigation to show here.",
  movedHint: "Credenza records a follow-up's issue by the key it had when it was created. One moved to another project since, or one whose creation hasn't finished, is listed on its investigation's Follow-ups.",
  notReady: 'Credenza is still setting up. Try again in a few minutes.',
  error: "Credenza couldn't read this issue's investigation. Try again in a moment.",
  tryAgain: 'Try again',
  loading: "Reading the issue's investigation",
} as const;

export interface PanelFacts {
  /** The segment, as the drill-down narrowed it: the investigation's name. */
  name: string;
  /** `2024 against 2023, at 12 months`. */
  cohorts: string;
  /** `The figures as saved, with data to October 2025.` */
  dataTo: string;
  figures: Array<{ label: string; value: string }>;
  /** Who proposed and who approved the follow-up, and when, in the viewer's time zone. */
  people: Array<{ verb: string; accountId: string; when: string | null }>;
}

/** The panel's facts for a linked issue. */
export function panelFacts(view: Linked, timeZone?: string): PanelFacts {
  const { finding: f, followUp } = view;
  const people: PanelFacts['people'] = [];
  if (followUp.proposedBy) people.push({ verb: 'Proposed by', accountId: followUp.proposedBy, when: followUp.proposedAt ? whenText(followUp.proposedAt, timeZone) : null });
  if (followUp.approvedBy) people.push({ verb: 'Approved by', accountId: followUp.approvedBy, when: followUp.approvedAt ? whenText(followUp.approvedAt, timeZone) : null });
  return {
    name: segmentWords(f.segment),
    cohorts: comparisonWords(f),
    dataTo: `The figures as saved, with data to ${periodText(f.asOfPeriod)}.`,
    figures: findingTiles(f).map(({ label, value }) => ({ label, value })),
    people,
  };
}

/** Where a link goes in Credenza's global page: the investigation's Summary, or one of its sections. */
export const investigationPath = (findingId: string, part: Part | null = null) => routePath({ section: 'investigations', findingId, part });
