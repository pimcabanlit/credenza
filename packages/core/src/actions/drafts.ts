/**
 * Follow-up drafts for a finding (docs/build-plan.md, Phase 3 task 7), written in code. Pure: every
 * figure comes from the finding (the engine's, as saved), the segment's loans by policy (SQL) or the
 * generator's `POLICIES`, and no policy, cap or count is written into this file. A person edits a
 * draft, proposes it, and approves or rejects it; only an approved one becomes a Jira issue. Phase 4's
 * agent proposes through the same functions.
 *
 * One draft per change the newest policy the segment's target loans were booked under made for the
 * segment's risk band and channel (its debt-to-income cap, its expected income verification), the
 * exceptions draft when that policy's loans carry any, and a general review when the policy changed
 * nothing that can be named, so a finding always gets at least one draft. Each ends in a question for
 * a person ("Decide whether..."), because Credenza advises nothing.
 */
import type { SegmentFilter } from '../analysis/segments';
import { POLICIES, type UnderwritingPolicy } from '../generator/config';
import { cellName, mixWords, monthWords, policiesInOrder, policyPercent } from '../generator/sample-content';
import { CHANNELS, RISK_BANDS, type Channel, type RiskBand } from '../types';

/** The kinds of draft, in the order they are drafted and shown (a general review only when neither of the next two applies). */
export const DRAFT_KINDS = ['POLICY_REVIEW', 'POLICY_LIMIT', 'INCOME_CHECKS', 'EXCEPTIONS'] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];

/** The longest title and description a follow-up keeps: Jira's summary limit, and a short issue. */
export const MAX_TITLE = 255;
export const MAX_DESCRIPTION = 5000;

/** The most exception ticket keys a description names; the rest are counted. */
export const MAX_KEYS_NAMED = 20;

export interface FollowUpDraft {
  draft: DraftKind;
  title: string;
  description: string;
}

export interface DraftInput {
  /** The finding as saved. */
  segment: SegmentFilter;
  metric: string;
  monthsOnBook: number | null;
  baseline: number;
  current: number;
  /** Each group as the page names it, such as `2024` and `2023`. */
  target: string;
  baselineGroup: string;
  /** The target group's loans in the segment by policy version, from SQL. */
  targetPolicies: ReadonlyArray<{ policyVersion: string; loans: number; exceptions: number }>;
  /** The Jira keys of the exception tickets found for the segment (the finding's links). */
  exceptionTickets: readonly string[];
}

const count = (n: number) => n.toLocaleString('en-US');
const plural = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;
/** A rate as a percent with two decimals, as the page shows a CDR: 0.2775 as `27.75%`. */
const rate = (x: number) => `${(x * 100).toFixed(2)}%`;

/** `the CDR at 12 months rose from 18.17% for 2023 to 27.75% for 2024 (+9.58 points)`. */
function metricClause(input: DraftInput): string {
  const delta = input.current - input.baseline;
  const points = `${delta >= 0 ? '+' : '-'}${Math.abs(delta * 100).toFixed(2)} points`;
  const at = input.monthsOnBook === null ? '' : ` at ${input.monthsOnBook} months`;
  const moved = delta > 0 ? 'rose' : delta < 0 ? 'fell' : 'stayed';
  return `the ${input.metric}${at} ${moved} from ${rate(input.baseline)} for ${input.baselineGroup} to ${rate(input.current)} for ${input.target} (${points})`;
}

/** `In this segment, 617 of 2024's 667 loans were booked under UL-v3 and the CDR ... .` */
function segmentSentence(input: DraftInput, version: string, loans: number): string {
  const total = input.targetPolicies.reduce((n, p) => n + p.loans, 0);
  return `In this segment, ${count(loans)} of ${input.target}'s ${plural(total, 'loan', 'loans')} were booked under ${version} and ${metricClause(input)}.`;
}

const isBand = (v: unknown): v is RiskBand => (RISK_BANDS as readonly unknown[]).includes(v);
const isChannel = (v: unknown): v is Channel => (CHANNELS as readonly unknown[]).includes(v);

const clip = (d: FollowUpDraft): FollowUpDraft => ({ draft: d.draft, title: d.title.slice(0, MAX_TITLE), description: d.description.slice(0, MAX_DESCRIPTION) });

/** The drafts for a finding, in the order the page shows them. */
export function followUpDrafts(input: DraftInput, policies: readonly UnderwritingPolicy[] = POLICIES): FollowUpDraft[] {
  const ordered = policiesInOrder(policies);
  const booked = new Map(input.targetPolicies.filter((p) => p.loans > 0).map((p) => [p.policyVersion, p]));
  // The newest policy the target's loans were booked under, and the one it replaced.
  const index = ordered.map((p) => booked.has(p.version)).lastIndexOf(true);
  if (index === -1) return [];
  const policy = ordered[index]!;
  const previous = index > 0 ? ordered[index - 1]! : null;
  const mix = booked.get(policy.version)!;
  const since = `${policy.version}, in effect from ${monthWords(policy.effectiveFrom)}`;
  const drafts: FollowUpDraft[] = [];

  const band = input.segment.riskBand;
  const channel = input.segment.channel;
  if (previous && isBand(band) && isChannel(channel)) {
    const cell = cellName(band, channel);
    const before = previous.dtiCap(band, channel);
    const after = policy.dtiCap(band, channel);
    if (before !== after) {
      drafts.push({
        draft: 'POLICY_LIMIT',
        title: `Review ${policy.version}'s debt-to-income cap for ${cell}`,
        description:
          `${since}, ${after > before ? 'raised' : 'lowered'} the debt-to-income cap for ${cell} from ${policyPercent(before)} to ${policyPercent(after)}. ` +
          `${segmentSentence(input, policy.version, mix.loans)}\n\nDecide whether to return the cap to ${policyPercent(before)}.`,
      });
    }
    const mixBefore = mixWords(previous.incomeVerification(band, channel));
    const mixAfter = mixWords(policy.incomeVerification(band, channel));
    if (mixBefore !== mixAfter) {
      drafts.push({
        draft: 'INCOME_CHECKS',
        title: `Review ${policy.version}'s income verification for ${cell}`,
        description:
          `${since}, expects income verification for ${cell} as ${mixAfter}, where ${previous.version} expected ${mixBefore}. ` +
          `${segmentSentence(input, policy.version, mix.loans)}\n\nDecide whether to return to ${previous.version}'s income verification for ${cell}.`,
      });
    }
  }

  if (mix.exceptions > 0) {
    const keys = [...input.exceptionTickets];
    const named = keys.slice(0, MAX_KEYS_NAMED);
    const rest = keys.length - named.length;
    const list = rest > 0 ? `${named.join(', ')} and ${rest} more` : named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : (named[0] ?? '');
    const tickets = keys.length > 0 ? ` Their exception tickets: ${list}.` : '';
    drafts.push({
      draft: 'EXCEPTIONS',
      title: `Review the ${mix.exceptions === 1 ? 'exception' : `${count(mix.exceptions)} exceptions`} booked under ${policy.version} in this segment`,
      description:
        `${count(mix.exceptions)} of the segment's ${input.target} loans ${mix.exceptions === 1 ? 'was' : 'were'} booked under ${policy.version} with an approved exception.${tickets} ` +
        `In this segment, ${metricClause(input)}.\n\nDecide whether each exception was justified.`,
    });
  }

  if (!drafts.some((d) => d.draft === 'POLICY_LIMIT' || d.draft === 'INCOME_CHECKS')) {
    drafts.unshift({
      draft: 'POLICY_REVIEW',
      title: `Review ${policy.version} for this segment`,
      description: `${segmentSentence(input, `${since},`, mix.loans)}\n\nDecide whether ${policy.version} needs a change for these loans.`,
    });
  }
  return drafts.map(clip);
}
