// An investigation's status, owner and activity (docs/build-plan.md, Phase 5 task 1; docs/data-model.md,
// `decision_event`). The contract between the server and the pages: every value here was read from
// Credenza's own tables, and who made a change is the platform's account, never the page's.

export type InvestigationStatus = 'OPEN' | 'CONFIRMED' | 'DISMISSED' | 'CLOSED';

/** Where an investigation stands. Times are UTC, `YYYY-MM-DD HH:MM:SS`. */
export interface InvestigationState {
  findingId: string;
  status: InvestigationStatus;
  /** The statuses it may move to from here. */
  next: InvestigationStatus[];
  ownerAccountId: string | null;
  /** Who last changed the status, and when; null while it has never changed. */
  statusChangedBy: string | null;
  statusChangedAt: string | null;
  /** Who opened it, and when; who is null for a finding saved before the status existed. */
  openedBy: string | null;
  openedAt: string;
}

export interface DecisionResult {
  ok: boolean;
  /** Why the change was not made, in plain words, when `ok` is false. */
  message: string | null;
  /** The investigation as it is now; null when there is none. */
  investigation: InvestigationState | null;
}

/** One line of the activity, oldest first. */
export interface ActivityLine {
  at: string;
  /** OPENED, a STATUS or OWNER change, or a FOLLOW_UP's change. */
  kind: 'OPENED' | 'STATUS' | 'OWNER' | 'FOLLOW_UP';
  actorAccountId: string | null;
  from: string | null;
  to: string | null;
  /** The reason written for a status change. A person's text: shown as text. */
  reason: string | null;
  /** The follow-up a FOLLOW_UP line is about, with its title as it is now. */
  followUp: { actionId: string; title: string; jiraKey: string | null } | null;
  /** What the investigation held then: counts for the line, and the ids behind them. Null for a line read from a row. */
  evidence: { pages: string[]; issues: string[]; followUps: Array<{ actionId: string; status: string; jiraKey: string | null }>; explanationStepId: string | null } | null;
  /** False for the opening, and for a follow-up decided before the log existed (read from its own row). */
  logged: boolean;
}

export type ActivityView =
  | { outcome: 'NO_SETUP' | 'NOT_FOUND' }
  | { outcome: 'READY'; investigation: InvestigationState; lines: ActivityLine[]; /** True when the log holds more events than are read. */ more: boolean };

/** One line of Decision history: an activity line, and the investigation it belongs to. */
export interface HistoryLine extends ActivityLine {
  findingId: string;
  /** The investigation's name: its segment, in words. */
  investigation: string;
}

/** An investigation the picker offers. */
export interface HistoryInvestigation {
  findingId: string;
  name: string;
  cohorts: string;
}

export type DecisionHistoryView =
  | { outcome: 'NO_SETUP' | 'NOT_FOUND' }
  | {
      outcome: 'READY';
      /** The investigation it is filtered to, or null for every one. */
      findingId: string | null;
      /** Newest first. */
      lines: HistoryLine[];
      /** The newest investigations, for the picker, and whether there are more. */
      investigations: HistoryInvestigation[];
      /** Lines older than this (UTC, `YYYY-MM-DD HH:MM:SS`) are not shown, because not everything before it was read; null when all was. */
      cutoff: string | null;
      /** True when the log holds more than is shown (for one investigation: more events than are read). */
      more: boolean;
    };
