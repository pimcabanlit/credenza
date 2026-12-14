// The Credenza panel on a follow-up issue (src/frontend/issue-context.tsx) and its resolver
// (src/investigation/issue-context.ts): the investigation behind an issue Credenza created, its figures as
// saved, and who proposed and approved the follow-up. Reads only.

import type { Access } from './access';
import type { FindingView } from './investigation';

/** The follow-up the issue was created for, as Credenza holds it. */
export interface IssueFollowUp {
  proposedBy: string | null;
  /** UTC, `YYYY-MM-DD HH:MM:SS`. */
  proposedAt: string | null;
  approvedBy: string | null;
  /** UTC, `YYYY-MM-DD HH:MM:SS`. */
  approvedAt: string | null;
}

export type IssueContextView =
  /** A follow-up Credenza created as this issue, and its investigation. */
  | { outcome: 'LINKED'; finding: FindingView; followUp: IssueFollowUp }
  /** No follow-up Credenza created has this issue's key (or the investigation is gone). */
  | { outcome: 'NOT_LINKED' }
  /** The viewer may not open Credenza (D4), why, and the sentence; UNCHECKED is worth trying again. */
  | { outcome: 'NO_ACCESS'; state: Exclude<Access['state'], 'OPEN'>; message: string }
  /** Credenza's setup hasn't finished, so its tables may not exist yet. */
  | { outcome: 'NOT_READY' };
