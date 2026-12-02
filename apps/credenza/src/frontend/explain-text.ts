// What a finding's Policies and Exception tickets tabs say, apart from UI Kit so it can be unit tested:
// the loans by policy as table rows, each search's one line when it couldn't run, and what the ticket
// search looked for and found. Every figure comes from the server's SQL; nothing is worked out here.

import type { ExplainView, PolicyLoans, SearchBlocked, TicketsPart } from '../shared/investigation';

const n = (x: number) => x.toLocaleString('en-US');

export interface PolicyRow {
  policyVersion: string;
  /** Loans and those with an exception, baseline group then target group, as text. */
  baselineLoans: string;
  baselineExceptions: string;
  targetLoans: string;
  targetExceptions: string;
}

/** One row per policy version either group was booked under, oldest version first; a group with none shows 0. */
export function policyRows(policies: Extract<ExplainView, { outcome: 'READY' }>['policies']): PolicyRow[] {
  const [target, baseline] = policies;
  const of = (versions: readonly PolicyLoans[] | undefined, v: string) => versions?.find((p) => p.policyVersion === v);
  const all = [...new Set(policies.flatMap((p) => p.versions.map((v) => v.policyVersion)))].sort();
  return all.map((v) => {
    const b = of(baseline?.versions, v);
    const t = of(target?.versions, v);
    return {
      policyVersion: v,
      baselineLoans: n(b?.loans ?? 0),
      baselineExceptions: n(b?.exceptions ?? 0),
      targetLoans: n(t?.loans ?? 0),
      targetExceptions: n(t?.exceptions ?? 0),
    };
  });
}

/** One plain line for a search that couldn't run. */
export function blockedText(part: SearchBlocked, search: 'pages' | 'tickets' | 'decisions'): string {
  const product = search === 'tickets' ? 'Jira' : 'Confluence';
  const what = search === 'pages' ? 'the policy pages' : search === 'decisions' ? 'the past decisions' : 'the exception tickets';
  switch (part.state) {
    case 'NOT_CONNECTED':
      return `Credenza isn't connected to Confluence on this site, so it can't look for ${what}.`;
    case 'SCOPES_PENDING':
      return `Credenza's latest version needs permission to search ${product}. A site admin allows it by upgrading the app, then ${what} show here.`;
    case 'FAILED':
      return part.message;
  }
}

/** The policy versions with their pages, newest version first by its name (UL-v10 after UL-v9): the decision behind the newest policy is read first. */
export function newestFirst<T extends { policyVersion: string }>(versions: readonly T[]): T[] {
  return [...versions].sort((a, b) => b.policyVersion.localeCompare(a.policyVersion, 'en', { numeric: true }));
}

/** Under the Past decisions card's title: what the list is, and what it is not. */
export const DECISIONS_LEAD =
  "Decision records for the policies this segment's loans were booked under. A past decision is context: it shows what was approved and why, not that it is behind the rise.";

/** What the ticket search looked for and found, in one or two lines. */
export function ticketLines(part: Extract<TicketsPart, { state: 'READY' }>, target: string): string[] {
  const lines: string[] = [];
  const refs = part.refs.length;
  if (refs === 0 && part.old === 0) return [`No loan of ${target} in this segment was booked with an exception.`];
  if (refs > 0) {
    const looked = `${n(refs)} exception ${refs === 1 ? 'number' : 'numbers'} on ${target}'s loans in this segment${part.more ? ' (the first 50)' : ''}`;
    lines.push(
      part.tickets.length === 0
        ? `Credenza looked for tickets labelled with the ${looked} and found none you can see.`
        : `${n(part.tickets.length)} ${part.tickets.length === 1 ? 'ticket is' : 'tickets are'} labelled with the ${looked}.`,
    );
  }
  if (part.old > 0) {
    lines.push(`${n(part.old)} exception ${part.old === 1 ? 'number is' : 'numbers are'} from a book loaded by an earlier version of Credenza, which no ticket carries. Load the book again to search for them.`);
  }
  return lines;
}
