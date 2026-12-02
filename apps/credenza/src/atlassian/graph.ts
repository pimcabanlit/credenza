// Teamwork Graph (Preview), read as the person asking (Phase 4, task 4; docs/architecture.md, "Related
// work"). One GraphQL request of curated queries, which need no registration (Qorren had to register
// persisted Cypher queries in TWG Labs in November; these fields have been on the schema since):
//
// - per policy page: the pages it links to (`confluencePageLinkedConfluencePages`), its owners and its
//   contributors (`confluencePageOwners`, `confluencePageContributors`);
// - per Jira issue: what the graph links it to (`jiraWorkItemHierarchy` with no `kinds`: its links, parent
//   and children, in one direction, from the issue outwards);
// - the policy pages themselves (`objects`), for their titles.
//
// Checked on one-atlas-cfcv on Dec 2 (docs/forge-setup.md, "What was verified"): 46 aliased fields in
// one request answered in about 1 second; a page id that doesn't exist answers empty, not as an error;
// and passing `kinds` failed with "In evaluation not implemented yet", so no `kinds` is sent. The
// operation name must look like `<company>_<operation>`.
//
// Every id in the request is a GraphQL variable built here from a checked number and the site's cloud id,
// never text pasted into the query. Only the fields below are selected: no email, no description. What
// comes back is the site's own text, checked field by field and cut to length, and shown as text only.

import api from '@forge/api';

export type GraphResult = { data?: Record<string, unknown> | null; errors?: Array<Record<string, unknown>> };
export type GraphRequest = (query: string, variables: Record<string, unknown>) => Promise<GraphResult>;

export const GRAPH_OPERATION = 'credenza_relatedWork';

/** The graph's object types Credenza reads, one scope each (Teamwork Graph's scope reference). */
export const GRAPH_SCOPES = ['read:graph:page:confluence', 'read:graph:issue:jira', 'read:graph:user:atlassian'] as const;

/** The graph answered with an HTTP error status. */
export class GraphError extends Error {
  constructor(readonly status: number) {
    super(`Teamwork Graph answered ${status}`);
    this.name = 'GraphError';
  }
}

/** The Forge client: Teamwork Graph calls always run as the user. */
export const asUserGraph: GraphRequest = async (query, variables) => {
  const response = await api.asUser().requestTeamworkGraph(query, variables, GRAPH_OPERATION);
  if (!response.ok) throw new GraphError(response.status);
  return (await response.json()) as GraphResult;
};

const CLOUD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMBER_ID = /^\d{1,20}$/;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,30}-\d{1,10}$/;
const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;

export const isCloudId = (value: unknown): value is string => typeof value === 'string' && CLOUD_ID.test(value);

export const pageAri = (cloudId: string, pageId: string) => `ari:cloud:confluence:${cloudId}:page/${pageId}`;
export const issueAri = (cloudId: string, issueId: string) => `ari:cloud:jira:${cloudId}:issue/${issueId}`;

/** The most results asked for per item: Teamwork Graph's limit is 25. */
export const PER_ITEM = 10;

/** A starting issue: its key, and Jira's numeric id for its ARI. */
export interface StartIssue {
  key: string;
  id: string;
}

export interface RelatedQuery {
  query: string;
  variables: Record<string, unknown>;
}

const USER = '... on AtlassianUser { accountId name }';
const PAGE = '... on ConfluencePage { pageId title }';
const ISSUE = '... on JiraWorkItem { key summary }';
const edges = (fragment: string) => `edges { node { __typename ${fragment} } }`;

/** The one request: an alias per page and issue query, with each id a variable. Refuses an id it didn't check. */
export function relatedWorkQuery(cloudId: string, pageIds: readonly string[], issues: readonly StartIssue[]): RelatedQuery {
  if (!isCloudId(cloudId)) throw new Error('Not a cloud id');
  if (pageIds.some((id) => !NUMBER_ID.test(id)) || issues.some((i) => !NUMBER_ID.test(i.id) || !ISSUE_KEY.test(i.key))) throw new Error('Not a page or issue id');
  const declared: string[] = [];
  const fields: string[] = [];
  const variables: Record<string, unknown> = {};
  pageIds.forEach((id, n) => {
    variables[`p${n}`] = pageAri(cloudId, id);
    declared.push(`$p${n}: ID!`);
    fields.push(`pageLinks${n}: confluencePageLinkedConfluencePages(id: $p${n}, first: ${PER_ITEM}) { ${edges(PAGE)} }`);
    fields.push(`pageOwners${n}: confluencePageOwners(id: $p${n}, first: ${PER_ITEM}) { ${edges(USER)} }`);
    fields.push(`pageContributors${n}: confluencePageContributors(id: $p${n}, first: ${PER_ITEM}) { ${edges(USER)} }`);
  });
  issues.forEach((issue, n) => {
    variables[`i${n}`] = issueAri(cloudId, issue.id);
    declared.push(`$i${n}: ID!`);
    fields.push(`issueLinks${n}: jiraWorkItemHierarchy(id: $i${n}, first: ${PER_ITEM}) { ${edges(ISSUE)} }`);
  });
  if (pageIds.length > 0) {
    variables.pages = pageIds.map((id) => pageAri(cloudId, id));
    declared.push('$pages: [ID!]!');
    fields.push(`pages: objects(ids: $pages) { id data { __typename ${PAGE} } }`);
  }
  if (fields.length === 0) throw new Error('Nothing to ask');
  return { query: `query ${GRAPH_OPERATION}(${declared.join(', ')}) { ${fields.join(' ')} }`, variables };
}

/** Site text on one line, cut to `max` characters; null when it is not text. */
function clean(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  if (text === '') return null;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export interface GraphPage {
  id: string;
  title: string;
}

export interface GraphIssue {
  key: string;
  summary: string;
}

export interface GraphPerson {
  accountId: string;
  name: string;
}

/** What the graph said about each starting page and issue. `failed` counts the queries that came back with no answer. */
export interface ParsedRelated {
  /** By starting page id. */
  pages: Map<string, { title: string | null; links: GraphPage[]; owners: GraphPerson[]; contributors: GraphPerson[] }>;
  /** By starting issue key. */
  issues: Map<string, GraphIssue[]>;
  asked: number;
  failed: number;
  /** The graph's error classifications, for the log only. */
  errorTypes: string[];
  /** The first few errors with the query each is about and the graph's own words, for the log only. */
  errorNotes: string[];
}

/** The nodes of one connection, or null when the field has no answer. */
function nodes(value: unknown): Record<string, unknown>[] | null {
  if (!value || typeof value !== 'object') return null;
  const list = (value as { edges?: unknown }).edges;
  if (!Array.isArray(list)) return null;
  return list.flatMap((e) => {
    const node = e && typeof e === 'object' ? (e as { node?: unknown }).node : null;
    return node && typeof node === 'object' ? [node as Record<string, unknown>] : [];
  });
}

const asPage = (n: Record<string, unknown>): GraphPage | null => {
  const id = typeof n.pageId === 'string' || typeof n.pageId === 'number' ? String(n.pageId) : '';
  const title = clean(n.title, 255);
  return NUMBER_ID.test(id) && title ? { id, title } : null;
};
const asIssue = (n: Record<string, unknown>): GraphIssue | null => {
  const key = typeof n.key === 'string' ? n.key : '';
  return ISSUE_KEY.test(key) ? { key, summary: clean(n.summary, 255) ?? '' } : null;
};
const asPerson = (n: Record<string, unknown>): GraphPerson | null => {
  const accountId = typeof n.accountId === 'string' ? n.accountId : '';
  const name = clean(n.name, 100);
  return ACCOUNT_ID.test(accountId) && name ? { accountId, name } : null;
};

function many<T>(value: unknown, as: (n: Record<string, unknown>) => T | null): T[] | null {
  const list = nodes(value);
  return list === null
    ? null
    : list.flatMap((n) => {
        const v = as(n);
        return v === null ? [] : [v];
      });
}

/** Reads the graph's answer to `relatedWorkQuery` for the same pages and issues. Pure. */
export function parseRelated(answer: GraphResult | null, pageIds: readonly string[], issues: readonly StartIssue[]): ParsedRelated {
  const data = answer?.data && typeof answer.data === 'object' ? answer.data : {};
  const out: ParsedRelated = { pages: new Map(), issues: new Map(), asked: 0, failed: 0, errorTypes: [], errorNotes: [] };
  const take = <T>(value: unknown, as: (n: Record<string, unknown>) => T | null): T[] => {
    out.asked += 1;
    const list = many(value, as);
    if (list === null) out.failed += 1;
    return list ?? [];
  };

  const titles = new Map<string, string>();
  if (Array.isArray(data.pages)) {
    for (const o of data.pages) {
      const d = o && typeof o === 'object' ? (o as { data?: unknown }).data : null;
      const page = d && typeof d === 'object' ? asPage(d as Record<string, unknown>) : null;
      if (page) titles.set(page.id, page.title);
    }
  }
  pageIds.forEach((id, n) => {
    out.pages.set(id, {
      title: titles.get(id) ?? null,
      links: take(data[`pageLinks${n}`], asPage),
      owners: take(data[`pageOwners${n}`], asPerson),
      contributors: take(data[`pageContributors${n}`], asPerson),
    });
  });
  issues.forEach((issue, n) => out.issues.set(issue.key, take(data[`issueLinks${n}`], asIssue)));

  for (const e of answer?.errors ?? []) {
    const ext = e.extensions && typeof e.extensions === 'object' ? (e.extensions as Record<string, unknown>) : {};
    const type = [ext.errorType, ext.classification, ext.code].find((v) => typeof v === 'string');
    out.errorTypes.push(typeof type === 'string' ? type.slice(0, 60) : 'UNKNOWN');
    if (out.errorNotes.length < 3) {
      const at = Array.isArray(e.path) ? e.path.slice(0, 4).map(String).join('.') : 'the request';
      out.errorNotes.push(`${at}: ${clean(e.message, 200) ?? 'no message'}`);
    }
  }
  return out;
}
