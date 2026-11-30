// The global page's sections. Jira's sidebar lists them (manifest.yml, jira:globalPage sections) and only
// changes the address; the app reads the path after its own URL and shows that section (router.tsx). A
// finding opens at `findings/<id>`, under the Findings section, which the sidebar doesn't list. Pure, so
// the rules are unit tested (test/routing.test.ts).

export type Section = 'overview' | 'curves' | 'drivers' | 'findings';

/** Each section's route, as the manifest names it, in the sidebar's order. */
export const ROUTES: readonly Section[] = ['overview', 'curves', 'drivers', 'findings'];

/** A section, and on Findings the finding open, if any. */
export interface Route {
  section: Section;
  findingId: string | null;
}

const FINDING_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const route = (section: Section, findingId: string | null = null): Route => ({ section, findingId });

/** A path relative to the app's URL, such as `/curves` or `/findings/<id>`. Anything unknown is the overview. */
export function parseRoute(pathname: string | undefined): Route {
  const parts = (pathname ?? '')
    .split(/[?#]/)[0]!
    .split('/')
    .filter((p) => p !== '');
  const [first, second] = parts;
  if (parts.length === 1 && ROUTES.includes(first as Section)) return route(first as Section);
  if (parts.length === 2 && first === 'findings' && FINDING_ID.test(second!)) return route('findings', second!);
  return route('overview');
}

/** The path for a section, or for one finding, relative to the app's URL. */
export function routePath(to: Section | Route): string {
  const r = typeof to === 'string' ? route(to) : to;
  return r.findingId ? `/${r.section}/${r.findingId}` : `/${r.section}`;
}

/** The section's name, as the sidebar shows it, for the page's title and the browser tab. */
export function routeTitle(section: Section): string {
  switch (section) {
    case 'overview':
      return 'Overview';
    case 'curves':
      return 'Cohort curves';
    case 'drivers':
      return 'What drives it';
    case 'findings':
      return 'Findings';
  }
}
