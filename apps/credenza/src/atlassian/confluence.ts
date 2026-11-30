// Confluence, as the user: the spaces an admin can pick, a page found by its exact title, and a page
// created. Scopes: read:space:confluence (spaces), search:confluence (the CQL search) and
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

/** The site's global spaces the user can see, by name; `truncated` when there are more than 100. */
export async function listSpaces(atl: Atlassian): Promise<{ spaces: Space[]; truncated: boolean }> {
  const query = new URLSearchParams({ limit: '100', status: 'current', type: 'global', sort: 'name' });
  const body = (await confluenceCall(atl, route`/wiki/api/v2/spaces?${query}`)) as { results?: Array<Parameters<typeof space>[0]>; _links?: { next?: unknown } } | null;
  return { spaces: (body?.results ?? []).map(space).filter((s): s is Space => s !== null), truncated: Boolean(body?._links?.next) };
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
