// The admin page's sample content in words. Pure, so the tests read the same sentences the page shows.

import type { SampleRecord, SampleView } from '../shared/sample';
import { whenText } from './book-text';

const n = (x: number) => x.toLocaleString('en-US');
const plural = (count: number, one: string, many: string) => `${n(count)} ${count === 1 ? one : many}`;

/** What the step is for, under the section's heading. */
export function sampleIntro(plan: NonNullable<SampleView['plan']>): string {
  return (
    `For a demo site. Credenza writes the synthetic book's underwriting policies, and the credit committee decision behind each, as Confluence pages, and the ` +
    `${plural(plan.tickets, 'exception', 'exceptions')} booked under ${plan.policyVersion} as Jira tickets, so a finding can show the ` +
    'policy, the decision and the tickets behind it. Nothing is made until you confirm.'
  );
}

/** What a run will make, in the confirmation dialog and under the pickers. */
export function sampleSummary(plan: NonNullable<SampleView['plan']>, spaceName: string | null, projectName: string): string[] {
  return [
    spaceName
      ? `${plural(plan.pageTitles.length, 'page', 'pages')} in ${spaceName}: ${plan.pageTitles.join(', ')}.`
      : 'No Confluence pages: they are left out.',
    `${plural(plan.tickets, 'ticket', 'tickets')} in ${projectName}, each labelled with its exception number and ${plan.label}.`,
    'They are made as you. Running it again makes only what is missing.',
  ];
}

/** An ISO time (`2026-11-30T05:45:07.123Z`) as people read it. */
export const isoWhen = (iso: string, timeZone?: string) => whenText(iso.replace('T', ' ').slice(0, 19), timeZone);

/** How many tickets are there now: made by Credenza, or found already there. */
export const ticketsThere = (r: SampleRecord) => Math.min(r.ticketsTotal, r.ticketRefs.length + r.ticketsAlready);

/** What was added before, or so far in this run. */
export function recordLines(r: SampleRecord, timeZone?: string): string[] {
  const where = r.spaceName ? `${r.spaceName} and ${r.projectName}` : r.projectName;
  const pages =
    r.pages.length > 0
      ? `Pages: ${r.pages.map((p) => `${p.title} ${p.state === 'CREATED' ? 'made' : 'already there'}`).join(', ')}.`
      : r.spaceName
        ? 'Pages: not made yet.'
        : null;
  const made = r.ticketRefs.length;
  const tickets =
    r.ticketsTotal === 0 && made === 0
      ? 'Tickets: not made yet.'
      : `Tickets: ${n(ticketsThere(r))} of ${n(r.ticketsTotal)} there, ${n(made)} made by Credenza${r.ticketsAlready > 0 ? `, ${n(r.ticketsAlready)} already there` : ''}.`;
  const status = r.finishedAt ? `Finished ${isoWhen(r.finishedAt, timeZone)}.` : 'Not finished. Add the sample content again to make the rest.';
  return [`Added to ${where}, started ${isoWhen(r.startedAt, timeZone)}.`, ...(pages ? [pages] : []), tickets, status];
}

/** The progress bar's label while a run goes. */
export function progressText(r: SampleRecord | null): string {
  if (!r || (r.ticketsTotal === 0 && r.ticketRefs.length === 0)) return 'Making the policy and decision pages';
  return `${n(ticketsThere(r))} of ${n(r.ticketsTotal)} tickets there`;
}

export const progressValue = (r: SampleRecord | null) => (r && r.ticketsTotal > 0 ? ticketsThere(r) / r.ticketsTotal : 0);
