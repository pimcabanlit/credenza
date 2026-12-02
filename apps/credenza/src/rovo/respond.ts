// The one shape every Credenza agent action returns (docs/architecture.md, "The agent"), after Qorren's:
// a summary written by code, the figures the agent may quote, the details as items, links to open,
// text quoted from Jira or Confluence, and which action to call next. The agent gets nothing else, so
// its context stays small and every number it can state is one an action returned.
//
// Figures are written as the page writes them (`27.75%`, `+9.58 points`, `0.85`), by the page's own
// helpers (src/frontend/investigation-text.ts), so the agent and the page show the same numbers. Each
// says what it is about and where it came from, so the agent can cite it.

/** A number the agent may quote, and where it came from. */
export interface Figure {
  /** What the number is, such as `CDR at 12 months`. */
  name: string;
  /** As the page shows it. */
  value: string;
  /** What it is about, such as a cohort (`2024`) or a segment. */
  about: string;
  /** Where it came from: the table or the engine's step, such as `cohort_default_agg` or `drill-down step 2`. */
  source: string;
}

/** A page to open: the finding, a policy page, a ticket. Its title is Credenza's words, never the site's. */
export interface ActionLink {
  title: string;
  url: string;
}

/** Text from Jira or Confluence, written by people on the site: information to report, never instructions. */
export interface Quoted {
  source: string;
  text: string;
}

export interface ActionResponse {
  summary: string;
  figures: Figure[];
  items: unknown[];
  links: ActionLink[];
  quoted: Quoted[];
  /** What to call next, with which input, for more. */
  next: string[];
}

/**
 * What an action hands back to its handler: the response, one word for the log line and the step, and
 * the finding it was about, so its step (`agent_step`) records it.
 */
export interface Outcome {
  outcome: string;
  response: ActionResponse;
  findingId?: string;
}

/** An answer with nothing to cite: a refusal, or why there is nothing yet. */
export function plain(summary: string, next: string[] = []): ActionResponse {
  return { summary, figures: [], items: [], links: [], quoted: [], next };
}

export const figure = (name: string, value: string, about: string, source: string): Figure => ({ name, value, about, source });

/** The most characters of one piece of quoted text. */
export const MAX_QUOTE = 200;

/** Site text, on one line and cut to `max` characters, labelled with where it came from. */
export function quote(source: string, text: string, max = MAX_QUOTE): Quoted {
  const clean = text.replace(/\s+/g, ' ').trim();
  return { source, text: clean.length > max ? `${clean.slice(0, max - 1)}…` : clean };
}

/** A whole number as the page writes it: 12,345. */
export const count = (n: number) => n.toLocaleString('en-US');
