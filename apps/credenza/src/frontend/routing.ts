// The global page's sections, under the four steps a risk manager works in (docs/build-plan.md,
// "Who it is for"): Monitor (the Portfolio overview, at `overview`), Investigate, then Act (Remediation), then Govern (Decision history, at `history` for
// every investigation and `history/<id>` for one). Jira's sidebar lists them (manifest.yml, jira:globalPage sections) and only
// changes the address; the app reads the path after its own URL and shows that section (router.tsx). An
// investigation opens at `investigations/<id>`, under the Investigations section, which the sidebar doesn't
// list, and each section of its side menu at `investigations/<id>/<part>`. Investigations were Findings
// until Phase 5: an address saved then (`findings`, `findings/<id>`) opens the same place. Pure, so the
// rules are unit tested (test/routing.test.ts).

export type Section = 'overview' | 'curves' | 'drivers' | 'investigations' | 'remediation' | 'history';

/** Each section's route, as the manifest names it, in the sidebar's order. */
export const ROUTES: readonly Section[] = ['overview', 'curves', 'drivers', 'investigations', 'remediation', 'history'];

/** The sections that read only what Credenza saved, so they open before a book is loaded. */
export const NEEDS_NO_BOOK: readonly Section[] = ['investigations', 'remediation', 'history'];

/** The sections of one investigation's side menu, in the menu's order. */
export const PARTS = ['summary', 'analysis', 'policies', 'tickets', 'decisions', 'related', 'explanation', 'follow-ups', 'activity'] as const;
export type Part = (typeof PARTS)[number];

/** A section; on Investigations the investigation open, if any, and the section of its menu. */
export interface Route {
  section: Section;
  findingId: string | null;
  /** Null for the first, Summary, and wherever no investigation is open. */
  part?: Part | null;
}

const FINDING_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** What the Investigations section was called, in addresses saved before Phase 5. */
const OLD_INVESTIGATIONS = 'findings';

const route = (section: Section, findingId: string | null = null, part: Part | null = null): Route => ({ section, findingId, part });

/** A path relative to the app's URL, such as `/curves` or `/investigations/<id>/policies`. Anything unknown is the overview. */
export function parseRoute(pathname: string | undefined): Route {
  const parts = (pathname ?? '')
    .split(/[?#]/)[0]!
    .split('/')
    .filter((p) => p !== '');
  const [first, second, third] = parts;
  const section = first === OLD_INVESTIGATIONS ? 'investigations' : first;
  if (parts.length === 1 && ROUTES.includes(section as Section)) return route(section as Section);
  if (section === 'history' && parts.length === 2 && FINDING_ID.test(second ?? '')) return route('history', second!);
  if (section === 'investigations' && FINDING_ID.test(second ?? '')) {
    if (parts.length === 2) return route('investigations', second!);
    if (parts.length === 3 && (PARTS as readonly string[]).includes(third!)) return route('investigations', second!, third === 'summary' ? null : (third as Part));
  }
  return route('overview');
}

/** The path for a section, for one investigation, or for one section of it, relative to the app's URL. */
export function routePath(to: Section | Route): string {
  const r = typeof to === 'string' ? route(to) : to;
  if (!r.findingId) return `/${r.section}`;
  return r.part && r.part !== 'summary' ? `/${r.section}/${r.findingId}/${r.part}` : `/${r.section}/${r.findingId}`;
}

/** The section's name, as the sidebar shows it, for the page's title and the browser tab. */
export function routeTitle(section: Section): string {
  switch (section) {
    case 'overview':
      return 'Portfolio overview';
    case 'curves':
      return 'Cohort curves';
    case 'drivers':
      return 'Potential drivers';
    case 'investigations':
      return 'Investigations';
    case 'remediation':
      return 'Remediation';
    case 'history':
      return 'Decision history';
  }
}
