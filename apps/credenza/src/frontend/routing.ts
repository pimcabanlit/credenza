// The global page's sections. Jira's sidebar lists them (manifest.yml, jira:globalPage sections) and only
// changes the address; the app reads the path after its own URL and shows that section (router.tsx). Pure,
// so the rules are unit tested (test/routing.test.ts).

export type Route = 'overview' | 'curves' | 'drivers';

/** Each section's route, as the manifest names it, in the sidebar's order. */
export const ROUTES: readonly Route[] = ['overview', 'curves', 'drivers'];

/** A path relative to the app's URL, such as `/curves`, as a section. Anything unknown is the overview. */
export function parseRoute(pathname: string | undefined): Route {
  const parts = (pathname ?? '')
    .split(/[?#]/)[0]!
    .split('/')
    .filter((p) => p !== '');
  const [first] = parts;
  return parts.length === 1 && ROUTES.includes(first as Route) ? (first as Route) : 'overview';
}

/** The path for a section, relative to the app's URL. */
export const routePath = (route: Route) => `/${route}`;

/** The section's name, as the sidebar shows it, for the page's title and the browser tab. */
export function routeTitle(route: Route): string {
  switch (route) {
    case 'overview':
      return 'Overview';
    case 'curves':
      return 'Cohort curves';
    case 'drivers':
      return 'What drives it';
  }
}
