// What a finding's Related work section says (Phase 4, task 4), apart from UI Kit so it can be unit tested:
// the line for each outcome that shows no lists, what the graph started from, and each card's empty line.
// The lists themselves are the server's; nothing is worked out here.

import type { RelatedWorkView } from '../shared/investigation';

type Ready = Extract<RelatedWorkView, { outcome: 'READY' }>;

export const CAPTION = 'From Teamwork Graph, as you can see it. Credenza asks the graph each time this section opens and keeps none of its answer.';
export const NOTHING_LINKED = 'Nothing linked yet.';
export const PARTIAL =
  'Teamwork Graph answered only part of what Credenza asked, so this may be missing some items. Open the section again later to ask again.';

export const CARDS = {
  pages: { title: 'Pages linked from the policy pages', hint: 'Confluence pages the policy pages link to, from Teamwork Graph.' },
  issues: {
    title: 'Work linked to the tickets and follow-ups',
    hint: 'Jira work items the exception tickets and follow-up issues are linked to, or are the parent or child of. The graph reads each link from the ticket outwards.',
  },
  people: { title: 'Who owns and wrote the policy pages', hint: 'The people Teamwork Graph names as owners and contributors of each policy page. Ask them about the policy.' },
} as const;

/** One line for an outcome with nothing to list, or null for READY. */
export function relatedNotReady(view: RelatedWorkView): string | null {
  switch (view.outcome) {
    case 'READY':
      return null;
    case 'NO_SETUP':
      return 'Related work can be read once Credenza is set up.';
    case 'NOT_FOUND':
      return 'There is no finding at this address.';
    case 'SCOPES_PENDING':
      return "A site admin needs to accept Credenza's Teamwork Graph permissions before related work can show here. They do it when they upgrade the app.";
    case 'NOTHING_TO_START':
      return 'Credenza found no policy pages or exception tickets for this finding, so there is nothing to look up in Teamwork Graph.';
    case 'UNAVAILABLE':
      return "Teamwork Graph didn't answer, so related work can't be shown now. The Policies and Exception tickets sections still list what Jira and Confluence search found.";
  }
}

const n = (x: number) => x.toLocaleString('en-US');
const plural = (count: number, one: string, many: string) => `${n(count)} ${count === 1 ? one : many}`;

/** What the graph was asked about, in one line. */
export function startedLine(view: Ready): string {
  const parts: string[] = [];
  if (view.started.pages.length > 0) parts.push(plural(view.started.pages.length, 'policy or decision page', 'policy and decision pages'));
  if (view.started.issues.length > 0) parts.push(plural(view.started.issues.length, 'ticket or follow-up issue', 'tickets and follow-up issues'));
  return `Asked about ${parts.join(' and ')} you can see.`;
}

/** "Linked from …" for a row, listing at most three and counting the rest. */
export function fromWords(from: readonly string[]): string {
  const shown = from.slice(0, 3).join(', ');
  return from.length > 3 ? `${shown} and ${n(from.length - 3)} more` : shown;
}
