// The finding page's Explanation tab and the resolver behind it (Phase 4, task 3; docs/architecture.md,
// "The checked explanation"): the agent's newest explanation of a finding, cut at its numbers, each
// checked against what Credenza's actions returned.

/** A piece of the explanation: plain text, or a number with whether an action returned it. */
export interface ExplanationSegment {
  text: string;
  /** Set on a number: false when no action returned it, so the page marks it. */
  checked?: boolean;
}

/** Where a checked number came from: the figure it matched, or the part of an answer, and which action returned it when. */
export interface NumberOriginView {
  /** As written in the explanation. */
  number: string;
  /** The figure it matched, as the action returned it; null when it was in an answer's summary or details. */
  figure: { name: string; value: string; about: string; source: string } | null;
  part: 'FIGURE' | 'SUMMARY' | 'DETAILS';
  actionKey: string;
  /** When the action answered, UTC, `YYYY-MM-DD HH:MM:SS`. */
  at: string;
}

export type ExplanationView =
  | { outcome: 'NO_SETUP' }
  | { outcome: 'NOT_FOUND' }
  /** No explanation is saved for this finding yet. */
  | { outcome: 'NONE' }
  | {
      outcome: 'READY';
      /** The account that asked the agent to save it. */
      savedBy: string;
      /** UTC, `YYYY-MM-DD HH:MM:SS`. */
      savedAt: string;
      segments: ExplanationSegment[];
      /** Each number that matched, once, with where it came from. */
      origins: NumberOriginView[];
      /** Each number that didn't, as written, once. */
      unchecked: string[];
      /** Whether there were more steps than the check reads (it reads the newest). */
      more: boolean;
    };
