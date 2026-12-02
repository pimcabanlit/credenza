// What the agent is told about where an investigation stands (docs/architecture.md, "The agent"): its
// status and the evidence level of its segment, in words written by code. The agent may say a finding is
// confirmed only because an action said so here, and it is told each time that a potential driver is not a
// cause. No time or count is given, so nothing here is a figure to check.

import type { InvestigationStatus } from '../shared/decisions';

export const LEVELS = ['Observed', 'Potential driver', 'Context', 'Confirmed finding'] as const;

const STANDING: Record<InvestigationStatus, { level: (typeof LEVELS)[number]; words: string }> = {
  OPEN: {
    level: 'Potential driver',
    words:
      'Where it stands: the investigation is open and the segment is a potential driver. No person has confirmed or dismissed it, so say the rise narrows down to this segment, never that the segment caused it.',
  },
  CONFIRMED: {
    level: 'Confirmed finding',
    words: "Where it stands: a person confirmed this finding in Credenza, with a written reason; the investigation's Activity shows who, when and why. Say a person confirmed it, not that the figures prove it.",
  },
  DISMISSED: {
    level: 'Potential driver',
    words: "Where it stands: a person dismissed this investigation in Credenza, with a written reason; its Activity shows who, when and why. The segment is not a confirmed finding.",
  },
  CLOSED: {
    level: 'Confirmed finding',
    words: "Where it stands: a person confirmed this finding in Credenza and the investigation is now closed; its Activity shows who, when and why.",
  },
};

export const standingWords = (status: InvestigationStatus): string => STANDING[status].words;

/** For an answer's items: the status and the segment's evidence level, as the page names them. */
export const standingItem = (status: InvestigationStatus) => ({ investigationStatus: status, evidenceLevel: STANDING[status].level });
