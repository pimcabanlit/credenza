// A small Teamwork Graph behind the app's `GraphRequest` seam, answering the one `credenza_relatedWork`
// request (src/atlassian/graph.ts) from what a test puts in it: the pages each page links to, each page's
// owners and contributors, and the issues each issue links to, by numeric id. It reads the ids from the
// request's variables, as the real graph does, so an ARI for another site or a malformed one finds
// nothing. `unanswered` names aliases to answer with null and an error, as a failing curated query does;
// `fail` makes the whole call throw or answer only errors. Every request is recorded.

import type { GraphRequest, GraphResult } from '../../src/atlassian/graph';

export interface FakeGraphPage {
  pageId: string;
  title: string;
}

export interface FakeGraphUser {
  accountId: string;
  name: string;
}

export interface FakeGraphIssue {
  key: string;
  summary: string;
}

export class FakeGraph {
  readonly requests: Array<{ query: string; variables: Record<string, unknown> }> = [];
  pageTitles = new Map<string, string>();
  pageLinks = new Map<string, FakeGraphPage[]>();
  owners = new Map<string, FakeGraphUser[]>();
  contributors = new Map<string, FakeGraphUser[]>();
  issueLinks = new Map<string, FakeGraphIssue[]>();
  unanswered = new Set<string>();
  fail: 'throw' | 'errors' | null = null;

  constructor(readonly cloudId: string) {}

  request: GraphRequest = async (query, variables) => {
    this.requests.push({ query, variables });
    if (this.fail === 'throw') throw new Error('Teamwork Graph answered 503');
    if (this.fail === 'errors') return { errors: [{ message: 'Not available', extensions: { errorType: 'FEATURE_UNAVAILABLE' } }] };
    const data: Record<string, unknown> = {};
    const errors: GraphResult['errors'] = [];
    const pageId = (v: unknown) => (typeof v === 'string' ? new RegExp(`^ari:cloud:confluence:${this.cloudId}:page/(\\d+)$`).exec(v)?.[1] : undefined);
    const issueId = (v: unknown) => (typeof v === 'string' ? new RegExp(`^ari:cloud:jira:${this.cloudId}:issue/(\\d+)$`).exec(v)?.[1] : undefined);
    const edges = (nodes: object[], typename: string) => ({ edges: nodes.map((n) => ({ cursor: 'c', node: { __typename: typename, ...n } })) });
    const answer = (alias: string, value: unknown) => {
      if (this.unanswered.has(alias)) {
        data[alias] = null;
        errors.push({ message: 'An operation is not implemented', extensions: { classification: 'OperationNotSupported' } });
      } else data[alias] = value;
    };
    for (const [name, value] of Object.entries(variables)) {
      const p = /^p(\d+)$/.exec(name);
      if (p) {
        const id = pageId(value);
        answer(`pageLinks${p[1]}`, edges(id ? (this.pageLinks.get(id) ?? []) : [], 'ConfluencePage'));
        answer(`pageOwners${p[1]}`, edges(id ? (this.owners.get(id) ?? []) : [], 'AtlassianUser'));
        answer(`pageContributors${p[1]}`, edges(id ? (this.contributors.get(id) ?? []) : [], 'AtlassianUser'));
      }
      const i = /^i(\d+)$/.exec(name);
      if (i) {
        const id = issueId(value);
        answer(`issueLinks${i[1]}`, edges(id ? (this.issueLinks.get(id) ?? []) : [], 'JiraWorkItem'));
      }
    }
    if (Array.isArray(variables.pages)) {
      data.pages = variables.pages.map((ari) => {
        const id = pageId(ari);
        const title = id ? this.pageTitles.get(id) : undefined;
        return { id: ari, data: id && title ? { __typename: 'ConfluencePage', pageId: id, title } : null };
      });
    }
    return errors.length > 0 ? { data, errors } : { data };
  };
}
