// Links the agent gives: a finding's page, a policy page, a ticket. Rovo chat can open outside Jira, so
// each is a full address: the site's base URL from Jira's server info, read as the user, then the global
// page's documented address (`/jira/apps/<app id>/<environment id>`, from the app's context) and its
// `investigations/<id>` route (src/frontend/routing.ts), or Jira's and Confluence's own paths. Nothing about the
// site is written into the code. The page address in an action's payload comes from the browser, so it
// is not used to build links. Without the base URL a link is left out and the answer says where to look.

import { getAppContext, route } from '@forge/api';
import { isAuthError } from '../atlassian/admin';
import { jiraCall, type Atlassian } from '../atlassian/client';
import { routePath, type Part } from '../frontend/routing';

/** An https origin, nothing after the host: what Jira's server info should answer. */
const ORIGIN = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;

/** Jira's base URL for this site, asked as the user; null if Jira doesn't say. */
export async function siteUrl(atl: Atlassian): Promise<string | null> {
  try {
    const info = (await jiraCall(atl, route`/rest/api/3/serverInfo`)) as { baseUrl?: unknown } | null;
    const base = typeof info?.baseUrl === 'string' ? info.baseUrl.replace(/\/+$/, '') : null;
    return base && ORIGIN.test(base) ? base : null;
  } catch (error) {
    if (isAuthError(error)) throw error;
    console.log(`[credenza-rovo] Could not read the site's address: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** The global page's path on the site, from the app's context; null outside the Forge runtime. */
export function globalPagePath(): string | null {
  try {
    const app = getAppContext();
    return `/jira/apps/${encodeURIComponent(app.appAri.appId)}/${encodeURIComponent(app.environmentAri.environmentId)}`;
  } catch (error) {
    console.log(`[credenza-rovo] No app context: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** Where links point: the site's address and the global page's path, either null when unknown. */
export interface LinkBase {
  site: string | null;
  page: string | null;
}

/** A finding's page (its investigation), or one section of it, or null when the site's address or the page's path is unknown. */
export const findingUrl = (base: LinkBase, findingId: string, part: Part | null = null) =>
  base.site && base.page ? `${base.site}${base.page}${routePath({ section: 'investigations', findingId, part })}` : null;

/** A path on the site, such as `/browse/CRX-1` (src/investigation/explain.ts), as a full address. */
export const siteLink = (base: LinkBase, path: string) => (base.site ? `${base.site}${path}` : null);

/** Where to find a finding when there is no link: the page's own words. */
export const FINDINGS_WHERE = 'Jira > Apps > Credenza > Investigations';
