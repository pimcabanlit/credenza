// Confluence, as the user: the spaces an admin can pick, a page found by its exact title, a page
// created, and a policy version's pages anywhere on the site, for a finding's Explain step. Scopes: read:space:confluence (spaces), search:confluence (the CQL search) and
// write:page:confluence (the create). Pages are found by title, not by label, because adding a
// label needs a fifth scope; the title carries the policy version.

import { route } from '@forge/api';
import { confluenceCall, ProductError, type Atlassian } from './client';

export interface Space {
  id: string;
  key: string;
  name: string;
}

/** A space key as Confluence makes them (global spaces; `~` for a personal one). */
export const SPACE_KEY = /^~?[A-Za-z0-9_]{1,255}$/;
const ID = /^\d{1,20}$/;

function space(s: { id?: unknown; key?: unknown; name?: unknown }): Space | null {
  const id = String(s.id ?? '');
  const key = String(s.key ?? '');
  return ID.test(id) && SPACE_KEY.test(key) ? { id, key, name: String(s.name ?? key) } : null;
}

/**
 * The kinds of space a team works in. `global` alone is not enough: Confluence now makes a new space as
 * `collaboration`, a new site's starter space as `onboarding`, and a knowledge base as `knowledge_base`.
 * Personal and system spaces are left out. The API takes one type a call.
 */
const TEAM_SPACE_TYPES = ['global', 'collaboration', 'knowledge_base', 'onboarding'] as const;
const MAX_SPACES = 100;

/** The site's team spaces the user can see, by name; `truncated` when there are more than 100. */
export async function listSpaces(atl: Atlassian): Promise<{ spaces: Space[]; truncated: boolean }> {
  const bodies = await Promise.all(
    TEAM_SPACE_TYPES.map(async (type) => {
      const query = new URLSearchParams({ limit: String(MAX_SPACES), status: 'current', type, sort: 'name' });
      return (await confluenceCall(atl, route`/wiki/api/v2/spaces?${query}`)) as { results?: Array<Parameters<typeof space>[0]>; _links?: { next?: unknown } } | null;
    }),
  );
  const spaces = bodies
    .flatMap((body) => body?.results ?? [])
    .map(space)
    .filter((s): s is Space => s !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { spaces: spaces.slice(0, MAX_SPACES), truncated: spaces.length > MAX_SPACES || bodies.some((body) => Boolean(body?._links?.next)) };
}

/** One space by key, or null when the user can't see it. */
export async function spaceByKey(atl: Atlassian, key: string): Promise<Space | null> {
  if (!SPACE_KEY.test(key)) return null;
  const query = new URLSearchParams({ keys: key, limit: '1' });
  const body = (await confluenceCall(atl, route`/wiki/api/v2/spaces?${query}`)) as { results?: Array<Parameters<typeof space>[0]> } | null;
  const found = body?.results?.map(space).find((s) => s?.key === key);
  return found ?? null;
}

/** CQL's string literal: backslash and double quote escaped. */
export const cqlString = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * The id of the page in the space with exactly this title, or null. CQL's `title =` matches the whole
 * title; the result is checked again here, because the search index can lag a page created seconds ago.
 */
export async function findPage(atl: Atlassian, spaceKey: string, title: string): Promise<string | null> {
  if (!SPACE_KEY.test(spaceKey)) throw new Error(`Not a space key: "${spaceKey}"`);
  const cql = `space = ${cqlString(spaceKey)} AND type = page AND title = ${cqlString(title)}`;
  const body = (await confluenceCall(atl, route`/wiki/rest/api/search?${new URLSearchParams({ cql, limit: '5' })}`)) as {
    results?: Array<{ content?: { id?: unknown; title?: unknown; type?: unknown } }>;
  } | null;
  const hit = (body?.results ?? []).find((r) => r.content?.type === 'page' && r.content.title === title && ID.test(String(r.content.id)));
  return hit ? String(hit.content?.id) : null;
}

export type CreatePageOutcome = { state: 'CREATED'; id: string } | { state: 'EXISTED' };

/**
 * Creates the page in the space. Confluence keeps titles unique in a space, so a page made by an earlier
 * run that the search did not see yet is refused with "already exists": that counts as there.
 */
export async function createPage(atl: Atlassian, spaceId: string, title: string, storageBody: string): Promise<CreatePageOutcome> {
  if (!ID.test(spaceId)) throw new Error(`Not a space id: "${spaceId}"`);
  try {
    const page = (await confluenceCall(atl, route`/wiki/api/v2/pages`, 'POST', {
      spaceId,
      status: 'current',
      title,
      body: { representation: 'storage', value: storageBody },
    })) as { id?: unknown } | null;
    const id = String(page?.id ?? '');
    if (!ID.test(id)) throw new ProductError('Confluence', 200, 'The new page has no id');
    return { state: 'CREATED', id };
  } catch (error) {
    if (error instanceof ProductError && error.status === 400 && /already exists/i.test(error.detail)) return { state: 'EXISTED' };
    throw error;
  }
}

/** A policy version as the book stores it, checked before it goes into a search. */
export const POLICY_VERSION = /^[A-Za-z0-9._-]{1,16}$/;

/** A page the search found. The title and space name are the site's own text: shown as text only. */
export interface FoundPage {
  id: string;
  title: string;
  space: string | null;
}

/** The most policy pages, and the most decision pages, one policy version's search shows. */
export const MAX_PAGES_PER_VERSION = 5;

/** What one version's search found, split by title: the policy's own pages and its decision records. */
export interface VersionPages {
  policies: FoundPage[];
  decisions: FoundPage[];
}

type SearchBody = { results?: Array<{ content?: { id?: unknown; title?: unknown; type?: unknown }; resultGlobalContainer?: { title?: unknown } }> } | null;

async function searchPages(atl: Atlassian, cql: string, limit: number): Promise<FoundPage[]> {
  const body = (await confluenceCall(atl, route`/wiki/rest/api/search?${new URLSearchParams({ cql, limit: String(limit) })}`)) as SearchBody;
  const pages: FoundPage[] = [];
  for (const r of body?.results ?? []) {
    const id = String(r.content?.id ?? '');
    if (r.content?.type !== 'page' || !ID.test(id) || typeof r.content.title !== 'string' || pages.some((p) => p.id === id)) continue;
    const space = r.resultGlobalContainer?.title;
    pages.push({ id, title: r.content.title.slice(0, 255), space: typeof space === 'string' ? space.slice(0, 255) : null });
  }
  return pages;
}

/**
 * The pages for one policy version, anywhere on the site the user can see, in two searches run together,
 * so neither kind can crowd the other out of a result: the policy's pages (the sample page by its exact
 * title, `Underwriting policy UL-v3`, or a lender's own with the version as a phrase in the title), and its
 * decision records (`Credit committee decision: UL-v3`, or the version and "decision" in the title).
 * `isDecision` tells a decision record from the policy by its title (core's `isDecisionTitle`), so a page
 * is in one list only. Each list has the exact title first and at most `MAX_PAGES_PER_VERSION` pages.
 */
export async function pagesForVersion(
  atl: Atlassian,
  version: string,
  exact: { policy: string; decision: string },
  isDecision: (title: string) => boolean,
): Promise<VersionPages> {
  if (!POLICY_VERSION.test(version)) throw new Error(`Not a policy version: "${version}"`);
  const phrase = cqlString(`"${version}"`);
  const [policyHits, decisionHits] = await Promise.all([
    searchPages(atl, `type = page AND (title = ${cqlString(exact.policy)} OR title ~ ${phrase})`, MAX_PAGES_PER_VERSION * 3),
    searchPages(atl, `type = page AND (title = ${cqlString(exact.decision)} OR (title ~ ${phrase} AND title ~ "decision"))`, MAX_PAGES_PER_VERSION * 2),
  ]);
  const first = (exactTitle: string, list: FoundPage[]) =>
    list.sort((a, b) => Number(b.title === exactTitle) - Number(a.title === exactTitle) || a.title.localeCompare(b.title)).slice(0, MAX_PAGES_PER_VERSION);
  const isDecisionPage = (p: FoundPage) => p.title === exact.decision || (p.title !== exact.policy && isDecision(p.title));
  return {
    policies: first(exact.policy, policyHits.filter((p) => !isDecisionPage(p))),
    decisions: first(exact.decision, decisionHits.filter(isDecisionPage)),
  };
}
