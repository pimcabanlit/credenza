// The one seam between Credenza and the Jira and Confluence REST APIs, after Qorren's
// src/atlassian/client.ts, which runs on the same site. Every call is made as the signed-in user
// (asUser), so Jira's and Confluence's own permissions decide what a person can see and change, and
// every path is a Route built with `route`, which refuses `/`, `?`, `#` and `..` in an interpolated
// value. Tests pass a fake `Atlassian` instead of the Forge one.
//
// A missing scope, or a user who has not yet allowed Credenza to act for them, throws Forge's
// NeedsAuthenticationError. Code that catches errors rethrows that one (`rethrowAuth`), so the
// platform can show its consent prompt instead of a vague failure.

import api, { getAppContext, permissions, type Route } from '@forge/api';
import { isAuthError } from './admin';

export interface ProductResponse {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
}

export type ProductRequest = (path: Route, init?: { method?: string; body?: string; headers?: Record<string, string> }) => Promise<ProductResponse>;

export interface Atlassian {
  jira: ProductRequest;
  confluence: ProductRequest;
}

/** The Forge client, acting as the user behind the current resolver call. */
export function asUserClient(): Atlassian {
  return {
    jira: (path, init) => api.asUser().requestJira(path, init),
    confluence: (path, init) => api.asUser().requestConfluence(path, init),
  };
}

/** A call that answered with an error status. `detail` is Jira's or Confluence's own message, shortened. */
export class ProductError extends Error {
  constructor(
    readonly product: 'Jira' | 'Confluence',
    readonly status: number,
    readonly detail: string,
  ) {
    super(`${product} answered ${status}${detail ? `: ${detail}` : ''}`);
    this.name = 'ProductError';
  }
}

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

/** Calls the product and returns its JSON body (null for an empty one), or throws ProductError. */
async function call(product: 'Jira' | 'Confluence', request: ProductRequest, path: Route, method: string, body?: unknown): Promise<unknown> {
  const response = await request(path, { method, headers: JSON_HEADERS, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const raw = await response.text();
  if (!response.ok) throw new ProductError(product, response.status, errorDetail(raw));
  if (raw.trim() === '') return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new ProductError(product, response.status, 'The answer was not JSON');
  }
}

export const jiraCall = (atl: Atlassian, path: Route, method = 'GET', body?: unknown) => call('Jira', atl.jira, path, method, body);
export const confluenceCall = (atl: Atlassian, path: Route, method = 'GET', body?: unknown) => call('Confluence', atl.confluence, path, method, body);

/** Jira's `errorMessages` and `errors`, or Confluence's `errors[].title` or `message`, in at most 300 characters. */
export function errorDetail(raw: string): string {
  try {
    const body = JSON.parse(raw) as { errorMessages?: unknown; errors?: unknown; message?: unknown };
    const parts: string[] = [];
    if (Array.isArray(body.errorMessages)) parts.push(...body.errorMessages.filter((m): m is string => typeof m === 'string'));
    if (Array.isArray(body.errors)) {
      for (const e of body.errors) if (e && typeof e === 'object' && typeof (e as { title?: unknown }).title === 'string') parts.push((e as { title: string }).title);
    } else if (body.errors && typeof body.errors === 'object') {
      for (const [k, v] of Object.entries(body.errors)) if (typeof v === 'string') parts.push(`${k}: ${v}`);
    }
    if (parts.length === 0 && typeof body.message === 'string') parts.push(body.message);
    return parts.join(' ').slice(0, 300);
  } catch {
    return '';
  }
}

export function rethrowAuth(error: unknown): void {
  if (isAuthError(error)) throw error;
}

/** A sentence for the screen from a failed call; the caller logs the detail. */
export function failureText(what: string, error: unknown): string {
  if (error instanceof ProductError) {
    if (error.status === 401 || error.status === 403) return `${error.product} did not allow Credenza to ${what}. You may not have the permission it needs.`;
    if (error.status === 404) return `${error.product} could not find what Credenza needed to ${what}.`;
    return `${error.product} refused to ${what}${error.detail ? `: ${error.detail}` : '.'}`;
  }
  return `Credenza could not ${what}. Try again in a moment.`;
}

/** The scopes the sample content needs, checked before the admin page offers it (an upgrade may be pending). */
export const JIRA_WRITE_SCOPES = ['read:jira-work', 'write:jira-work'] as const;
export const CONFLUENCE_SCOPES = ['search:confluence', 'read:space:confluence', 'write:page:confluence'] as const;

/** True when the installed version has been granted every scope in the list. */
export function hasScopes(scopes: readonly string[]): boolean {
  try {
    return scopes.every((s) => permissions.hasScope(s));
  } catch (error) {
    // Outside the Forge runtime (tests, local tools) there is nothing to check against.
    console.log(`[credenza-atlassian] Could not check the scopes: ${error instanceof Error ? error.message : String(error)}`);
    return true;
  }
}

/**
 * Whether one of the installation's contexts is Confluence. The runtime passes the contexts through as
 * it received them: on Forge they are plain objects (no `toString()` giving the ARI, despite the type),
 * so this reads `resourceOwner` or any ARI inside the object, and accepts a bare ARI string too
 * (Qorren's forge-setup.md records the shape).
 */
export function isConfluenceContext(context: unknown): boolean {
  if (typeof context === 'string') return context.startsWith('ari:cloud:confluence::');
  if (typeof context !== 'object' || context === null) return false;
  const owner = (context as { resourceOwner?: unknown }).resourceOwner;
  if (typeof owner === 'string' && owner.toLowerCase() === 'confluence') return true;
  const own = (context as { toString?: unknown }).toString;
  const text = typeof own === 'function' && own !== Object.prototype.toString ? String(context) : JSON.stringify(context);
  return text.includes('ari:cloud:confluence::');
}

/** True when the app is also installed in Confluence on this site: then Confluence is "connected". */
export function confluenceInstalled(): boolean {
  let contexts: unknown[];
  try {
    contexts = (getAppContext().installation?.contexts ?? []) as unknown[];
  } catch (error) {
    console.log(`[credenza-atlassian] No app context: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
  return contexts.some(isConfluenceContext);
}
