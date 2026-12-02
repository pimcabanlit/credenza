/**
 * Sample content for a demo site: the Confluence policy pages and the Jira exception tickets that
 * Credenza's Explain step finds (docs/build-plan.md, D2). Pure: the pages are written from the
 * generator's `POLICIES`, and the tickets from the exceptions of the book loaded in Forge SQL, so no
 * policy number or exception is written into this file. The app creates them only after a Jira admin
 * confirms (apps/credenza/src/sample/).
 */
import { CHANNELS, INCOME_VERIFICATIONS, RISK_BANDS, type Channel, type IncomeVerification, type RiskBand } from '../types';
import { addMonths } from '../period';
import { POLICIES, type UnderwritingPolicy } from './config';

/** The label on every sample ticket, beside its exception number. */
export const SAMPLE_LABEL = 'credenza-sample';

/** Channel and income verification codes in words, as the global page shows them (investigation-text.ts). */
export const CHANNEL_NAMES: Readonly<Record<Channel, string>> = { WEBI: 'Web', BRCH: 'Branch', ADLR: 'Dealer', TLSL: 'Telesales' };
export const INCOME_NAMES: Readonly<Record<IncomeVerification, string>> = { VRFD: 'Verified', NVRF: 'Not verified', SCRT: 'Self-certified' };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** `202404` as `April 2024`. */
export function monthWords(period: string): string {
  const month = Number(period.slice(4, 6));
  if (!/^\d{6}$/.test(period) || month < 1 || month > 12) throw new Error(`Not a period: "${period}"`);
  return `${MONTHS[month - 1]} ${period.slice(0, 4)}`;
}

/** 0.45 as `45%`, 0.125 as `12.5%`. */
export const policyPercent = (x: number): string => `${Math.round(x * 1000) / 10}%`;

/** Text for Confluence's storage format (XHTML). Every value goes through this, even the config's own. */
function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** The page's title. The version is in it, so the Explain step can find the page by title. */
export const policyPageTitle = (version: string): string => `Underwriting policy ${version}`;

/** The policies in the order they took effect. */
export function policiesInOrder(policies: readonly UnderwritingPolicy[] = POLICIES): UnderwritingPolicy[] {
  return [...policies].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
}

/** The policy that took effect last: the one the sample tickets are for. */
export function newestPolicy(policies: readonly UnderwritingPolicy[] = POLICIES): UnderwritingPolicy {
  const newest = policiesInOrder(policies).at(-1);
  if (!newest) throw new Error('There is no underwriting policy');
  return newest;
}

/** An income verification mix in words: `Verified 88%, Not verified 7%, Self-certified 5%`. */
export const mixWords = (mix: Record<IncomeVerification, number>): string =>
  INCOME_VERIFICATIONS.filter((v) => mix[v] > 0)
    .map((v) => `${INCOME_NAMES[v]} ${policyPercent(mix[v])}`)
    .join(', ');

/** A risk band and channel as the pages name them: `Risk band C, Web`. */
export const cellName = (band: RiskBand, channel: Channel) => `Risk band ${band}, ${CHANNEL_NAMES[channel]}`;

interface Cell {
  band: RiskBand;
  channel: Channel;
}

const CELLS: readonly Cell[] = RISK_BANDS.flatMap((band) => CHANNELS.map((channel) => ({ band, channel })));

/** What a policy changed from the one before it, one line per band and channel that differs. */
export function policyChanges(previous: UnderwritingPolicy, policy: UnderwritingPolicy): string[] {
  const lines: string[] = [];
  for (const { band, channel } of CELLS) {
    const before = previous.dtiCap(band, channel);
    const after = policy.dtiCap(band, channel);
    if (before !== after) lines.push(`${cellName(band, channel)}: debt-to-income cap ${after > before ? 'raised' : 'lowered'} from ${policyPercent(before)} to ${policyPercent(after)}.`);
    const mixBefore = mixWords(previous.incomeVerification(band, channel));
    const mixAfter = mixWords(policy.incomeVerification(band, channel));
    if (mixBefore !== mixAfter) lines.push(`${cellName(band, channel)}: income verification expected as ${mixAfter}, where it was ${mixBefore}.`);
  }
  return lines;
}

export interface PolicyPage {
  version: string;
  title: string;
  /** Confluence storage format. */
  body: string;
}

const p = (text: string) => `<p>${escapeXml(text)}</p>`;
const h2 = (text: string) => `<h2>${escapeXml(text)}</h2>`;
const ul = (lines: readonly string[]) => `<ul>${lines.map((l) => `<li>${escapeXml(l)}</li>`).join('')}</ul>`;

function capTable(policy: UnderwritingPolicy): string {
  const head = `<tr><th>${escapeXml('Risk band')}</th>${CHANNELS.map((c) => `<th>${escapeXml(CHANNEL_NAMES[c])}</th>`).join('')}</tr>`;
  const rows = RISK_BANDS.map((band) => `<tr><td>${escapeXml(band)}</td>${CHANNELS.map((c) => `<td>${escapeXml(policyPercent(policy.dtiCap(band, c)))}</td>`).join('')}</tr>`);
  return `<table><tbody>${head}${rows.join('')}</tbody></table>`;
}

/** The expected income verification: the mix most cells share, then each cell that differs. */
function incomeLines(policy: UnderwritingPolicy): string[] {
  const counts = new Map<string, number>();
  for (const { band, channel } of CELLS) {
    const words = mixWords(policy.incomeVerification(band, channel));
    counts.set(words, (counts.get(words) ?? 0) + 1);
  }
  const usual = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const others = CELLS.filter(({ band, channel }) => mixWords(policy.incomeVerification(band, channel)) !== usual).map(
    ({ band, channel }) => `${cellName(band, channel)}: ${mixWords(policy.incomeVerification(band, channel))}.`,
  );
  return [`Expected for every risk band and channel: ${usual}.`, ...others.map((line, i) => (i === 0 ? `Except ${line}` : line))];
}

/** One page per policy, oldest first, each saying when it took effect, what replaced it and what it changed. */
export function policyPages(policies: readonly UnderwritingPolicy[] = POLICIES): PolicyPage[] {
  const ordered = policiesInOrder(policies);
  return ordered.map((policy, i) => {
    const previous = ordered[i - 1];
    const next = ordered[i + 1];
    const inForce = [`In force from ${monthWords(policy.effectiveFrom)}.`];
    if (previous) inForce.push(`It replaces ${policyPageTitle(previous.version)}.`);
    if (next) inForce.push(`It was replaced by ${policyPageTitle(next.version)} from ${monthWords(next.effectiveFrom)}.`);
    const changes = previous ? policyChanges(previous, policy) : [];
    const body = [
      p('Sample content written by Credenza from the underwriting policies of its synthetic book. It is not a real lender’s policy.'),
      h2('In force'),
      p(inForce.join(' ')),
      ...(previous ? [h2(`Changes from ${previous.version}`), changes.length > 0 ? ul(changes) : p('None.')] : []),
      h2('Debt-to-income caps'),
      p('The highest debt-to-income ratio a loan can be booked at, by risk band and channel.'),
      capTable(policy),
      h2('Income verification'),
      ul(incomeLines(policy)),
      h2('Exceptions'),
      p(
        'A loan above its cap can be booked only with an approved exception. Each exception has a number, CRX- then the loan’s ' +
          `quarter and sequence, and a Jira ticket labelled with that number and ${SAMPLE_LABEL}.`,
      ),
    ].join('');
    return { version: policy.version, title: policyPageTitle(policy.version), body };
  });
}

/** The decision page's title. The version is in it, with the word the search tells a decision by. */
export const decisionPageTitle = (version: string): string => `Credit committee decision: ${version}`;

/**
 * Whether a page's title reads as a decision record rather than the policy itself: the sample's own
 * title, or a lender's page with "decision" in it. A title that also names a policy, rules, criteria or
 * guidelines ("Credit decision policy UL-v3") is the policy, and stays under Policies. The Explain step
 * keeps the two lists apart by this.
 */
export const isDecisionTitle = (title: string): boolean =>
  /\bdecisions?\b/i.test(title) && !/\b(policy|policies|rules?|criteria|guidelines?|manual)\b/i.test(title);

/**
 * One credit committee decision page per policy, oldest first: when it was decided (the month before the
 * policy took effect), what was approved (the policy page's own change lines), and why and on what
 * conditions (the story's words in `POLICIES`). Every number is the policy's own.
 */
export function decisionPages(policies: readonly UnderwritingPolicy[] = POLICIES): PolicyPage[] {
  const ordered = policiesInOrder(policies);
  return ordered.map((policy, i) => {
    const previous = ordered[i - 1];
    const changes = previous ? policyChanges(previous, policy) : [];
    const approved = previous
      ? changes.length > 0
        ? [p(`The committee approved ${policy.version} to replace ${previous.version}, with these changes:`), ul(changes), p('Every other cap and income check stays as it was.')]
        : [p(`The committee approved ${policy.version} to replace ${previous.version}, with no change to a cap or an income check.`)]
      : [p(`The committee approved ${policy.version} as the underwriting policy, with the caps and income checks on its policy page.`)];
    const reasons = policy.decision?.reasons ?? [];
    const conditions = policy.decision?.conditions ?? [];
    const body = [
      p('Sample content written by Credenza for its synthetic book. It is not a real lender’s committee record.'),
      h2('Decision'),
      p(`Decided by the credit committee in ${monthWords(addMonths(policy.effectiveFrom, -1))}. In force from ${monthWords(policy.effectiveFrom)}.`),
      h2('What was approved'),
      ...approved,
      h2('Why'),
      reasons.length > 0 ? ul(reasons) : p('No reason is on record.'),
      h2('Conditions'),
      conditions.length > 0 ? ul(conditions) : p('None.'),
      h2('The policy'),
      p(`The caps and income checks in full are on the Confluence page "${policyPageTitle(policy.version)}".`),
    ].join('');
    return { version: policy.version, title: decisionPageTitle(policy.version), body };
  });
}

/** Every sample page, in the order they are made: the policies, then the decisions. */
export function samplePages(policies: readonly UnderwritingPolicy[] = POLICIES): PolicyPage[] {
  return [...policyPages(policies), ...decisionPages(policies)];
}

/** A loan with an exception, as `exceptionLoansQuery` reads it. */
export interface ExceptionLoan {
  loanId: string;
  originationDate: string;
  riskBand: RiskBand;
  channel: Channel;
  dti: number;
  incomeVerified: IncomeVerification;
  originalPrincipal: number;
  policyVersion: string;
  exceptionRef: string;
}

export interface SampleTicket {
  exceptionRef: string;
  summary: string;
  /** Paragraphs, separated by a blank line. */
  description: string;
  labels: string[];
}

const amount = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The ticket for one exception: labelled with its number, so a second run can tell it is there. */
export function exceptionTicket(loan: ExceptionLoan, policies: readonly UnderwritingPolicy[] = POLICIES): SampleTicket {
  const policy = policies.find((x) => x.version === loan.policyVersion);
  const where = `risk band ${loan.riskBand} through ${CHANNEL_NAMES[loan.channel]}`;
  const cap = policy ? ` against ${policy.version}’s cap of ${policyPercent(policy.dtiCap(loan.riskBand, loan.channel))} for ${where}` : ` for ${where}`;
  return {
    exceptionRef: loan.exceptionRef,
    summary: `${loan.exceptionRef}: debt-to-income exception for loan ${loan.loanId}`,
    description: [
      `Approved underwriting exception ${loan.exceptionRef} for loan ${loan.loanId}, booked on ${loan.originationDate} under ${loan.policyVersion}.`,
      `Debt-to-income ${policyPercent(loan.dti)}${cap}. Income: ${INCOME_NAMES[loan.incomeVerified]}. Original principal: ${amount(loan.originalPrincipal)}.`,
      `Sample content written by Credenza from its synthetic book. The policy is on the Confluence page "${policyPageTitle(loan.policyVersion)}".`,
    ].join('\n\n'),
    labels: [loan.exceptionRef, SAMPLE_LABEL],
  };
}
