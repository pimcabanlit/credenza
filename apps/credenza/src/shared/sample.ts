// The admin page's sample content (docs/build-plan.md, D2): the policy pages in a Confluence space and
// the exception tickets in a Jira project, added only after a Jira admin confirms. The page runs it a
// step at a time: each call makes the pages, or one batch of up to 25 tickets, and says where it is.

/**
 * Tickets one step makes. Jira's bulk create takes 50, but 50 took 21 to 25 seconds a step on the
 * dev site (Nov 30), against the resolver's 25; 25 keeps a step near half of it.
 */
export const TICKETS_PER_STEP = 25;

/** Steps the admin page runs before it stops: the pages, then 1,000 tickets (the cap) 25 a step, and room to spare. */
export const MAX_SAMPLE_STEPS = 50;

export interface SampleChoice {
  key: string;
  name: string;
}

export type ProductState = 'READY' | 'NOT_CONNECTED' | 'SCOPES_PENDING' | 'FAILED';

export interface SamplePage {
  title: string;
  state: 'CREATED' | 'EXISTED';
}

/** Kept in Forge KVS (src/sample/record.ts). */
export interface SampleRecord {
  spaceKey: string | null;
  spaceName: string | null;
  projectKey: string;
  projectName: string;
  policyVersion: string;
  /** Account id of the admin who confirmed, and when (ISO). */
  startedBy: string;
  startedAt: string;
  updatedAt: string;
  /** When the last ticket was made; null while some are still to make. */
  finishedAt: string | null;
  pages: SamplePage[];
  /** The exception numbers Credenza made tickets for in this project. */
  ticketRefs: string[];
  /** Tickets in all, and those found already there when the step last ran. */
  ticketsTotal: number;
  ticketsAlready: number;
}

export interface SampleView {
  /** Why nothing can be added now, in plain words; null when it can. */
  blocked: string | null;
  confluence: { state: ProductState; message: string | null; spaces: SampleChoice[]; truncated: boolean };
  jira: { state: Exclude<ProductState, 'NOT_CONNECTED'>; message: string | null; projects: SampleChoice[]; truncated: boolean };
  /** What a run makes, from the policies and the book loaded now; null without a book. */
  plan: { policyVersion: string; pageTitles: string[]; tickets: number; label: string } | null;
  record: SampleRecord | null;
}

export interface AddSampleRequest {
  /** null leaves the pages out (for a site without Confluence). */
  spaceKey: string | null;
  projectKey: string;
  /** The admin confirmed on the page's dialog. */
  confirmed: boolean;
}

export interface AddSampleResult {
  ok: boolean;
  /** True once every page and ticket is there. */
  done: boolean;
  /** Why it stopped, in plain words, when `ok` is false. */
  message: string | null;
  record: SampleRecord | null;
}
