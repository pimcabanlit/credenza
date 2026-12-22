// A small in-memory Jira and Confluence behind the app's `Atlassian` seam, after Qorren's
// test/support/fake-atlassian.ts: projects with issue types, issues with labels, the JQL label searches
// (one project's, paged, and `labels in (...)` across projects; both blind to new issues while `indexed`
// is false, as Jira's index lags a write), bulk create; Confluence spaces, the CQL title searches (a
// space's exact title, and a policy version's pages site-wide; with the same lag) and page create, which
// refuses a second page with the same title in a space as Confluence does; and the user's Create issues
// permission by project (`mypermissions`, refused for the projects in `cannotCreate`); one issue's
// create with its properties, the bulk fetch of issues by key (leaving out those in `hidden`), and the search for an issue by its `credenza-action` property (with the
// same lag; `loseNextCreateAnswer` makes an issue and then answers 504, as a timeout would). Every request is recorded, so a
// test can say exactly what was written. Anything else answers 404.

import type { Route } from '@forge/api';
import type { Atlassian, ProductResponse } from '../../src/atlassian/client';

export interface Call {
  product: 'jira' | 'confluence';
  method: string;
  path: string;
  body: unknown;
}

interface FakeIssue {
  /** Jira's numeric id. */
  id: string;
  key: string;
  projectId: string;
  summary: string;
  labels: string[];
  description: unknown;
  issueTypeId: string;
  /** Issue properties set when it was created, by key. */
  properties: Record<string, unknown>;
  /** Visible to JQL: false until the index catches up. */
  indexed: boolean;
  assignee?: string | null;
  dueDate?: string | null;
  /** The status's name and Jira's category for it; To Do (new) when made. */
  status?: { name: string; category: 'new' | 'indeterminate' | 'done' };
}

interface FakePage {
  id: string;
  spaceId: string;
  title: string;
  body: string;
  indexed: boolean;
}

const respond = (status: number, body?: unknown): ProductResponse => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (body === undefined ? '' : JSON.stringify(body)),
});

export class FakeAtlassian implements Atlassian {
  calls: Call[] = [];
  projects = [
    {
      id: '10000',
      key: 'RISK',
      name: 'Credit risk',
      issueTypes: [
        { id: '10003', name: 'Subtask', subtask: true, hierarchyLevel: -1 },
        { id: '10001', name: 'Task', subtask: false, hierarchyLevel: 0 },
        { id: '10002', name: 'Epic', subtask: false, hierarchyLevel: 1 },
      ],
    },
    { id: '10010', key: 'OPS', name: 'Operations', issueTypes: [{ id: '10011', name: 'Story', subtask: false, hierarchyLevel: 0 }] },
  ];
  spaces = [
    { id: '98305', key: 'POL', name: 'Credit policy', type: 'global' },
    { id: '98306', key: 'ENG', name: 'Engineering', type: 'global' },
  ];
  issues: FakeIssue[] = [];
  pages: FakePage[] = [];
  /** Project ids the user can see but not create issues in. */
  cannotCreate = new Set<string>();
  /** Issue keys the user can't see: the bulk fetch leaves them out. */
  hidden = new Set<string>();
  /** Make the next single issue, then answer 504 as if the call timed out. */
  loseNextCreateAnswer = false;
  /** Whether new issues and pages are visible to search at once. */
  indexed = true;
  /** The fields on the create screen, for every project and issue type. */
  createScreen = new Set(['project', 'issuetype', 'summary', 'description', 'labels', 'assignee', 'duedate']);
  /** Accounts Jira refuses as an assignee. */
  unassignable = new Set<string>();
  /** Refuse issues in a bulk call at these positions (0-based), with this message. */
  refuse: { at: number[]; message: string } | null = null;
  /** Answer the next call to a path containing this with an error status. */
  failNext: { path: string; status: number; body?: unknown } | null = null;
  private next = 20_000;

  jira = async (path: Route, init?: { method?: string; body?: string }) => this.handle('jira', path, init);
  confluence = async (path: Route, init?: { method?: string; body?: string }) => this.handle('confluence', path, init);

  writes(product?: 'jira' | 'confluence'): Call[] {
    return this.calls.filter((c) => c.method !== 'GET' && !c.path.includes('/search/jql') && !c.path.includes('/issue/bulkfetch') && (!product || c.product === product));
  }

  /** The index catches up: everything made so far is searchable. */
  catchUp(): void {
    for (const i of this.issues) i.indexed = true;
    for (const p of this.pages) p.indexed = true;
  }

  private id(): string {
    this.next += 1;
    return String(this.next);
  }

  private async handle(product: 'jira' | 'confluence', path: Route, init?: { method?: string; body?: string }): Promise<ProductResponse> {
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    this.calls.push({ product, method, path: path.value, body });
    if (this.failNext && path.value.includes(this.failNext.path)) {
      const { status, body: errorBody } = this.failNext;
      this.failNext = null;
      return respond(status, errorBody ?? { errorMessages: ['Something went wrong'] });
    }
    const [p = '', q = ''] = path.value.split('?');
    const query = new URLSearchParams(q);
    return product === 'jira' ? this.jiraCall(method, p, query, body) : this.confluenceCall(method, p, query, body);
  }

  private jiraCall(method: string, p: string, query: URLSearchParams, body?: Record<string, unknown>): ProductResponse {
    if (method === 'GET' && p === '/rest/api/3/project/search') return respond(200, { values: this.projects, isLast: true });
    const projectPath = /^\/rest\/api\/3\/project\/([A-Z0-9_]+)$/.exec(p);
    if (method === 'GET' && projectPath) {
      const project = this.projects.find((x) => x.key === projectPath[1]);
      return project ? respond(200, project) : respond(404, { errorMessages: ['No project could be found'] });
    }
    if (method === 'GET' && p === '/rest/api/3/mypermissions') {
      const project = this.projects.find((x) => x.id === query.get('projectId'));
      if (!project) return respond(404, { errorMessages: ['No project could be found'] });
      if (query.get('permissions') !== 'CREATE_ISSUES') return respond(400, { errorMessages: ['Unexpected permissions'] });
      return respond(200, { permissions: { CREATE_ISSUES: { key: 'CREATE_ISSUES', havePermission: !this.cannotCreate.has(project.id) } } });
    }
    if (method === 'POST' && p === '/rest/api/3/search/jql') return this.search(body ?? {});
    const meta = /^\/rest\/api\/3\/issue\/createmeta\/(\d+)\/issuetypes\/(\d+)$/.exec(p);
    if (method === 'GET' && meta) {
      const project = this.projects.find((x) => x.id === meta[1]);
      if (!project || !project.issueTypes.some((t) => t.id === meta[2])) return respond(404, { errorMessages: ['Issue type not found'] });
      if (this.cannotCreate.has(project.id)) return respond(403, { errorMessages: ['You do not have permission to create issues in this project.'] });
      const fields = [...this.createScreen].map((fieldId) => ({ fieldId, key: fieldId, name: fieldId, operations: ['set'], required: fieldId === 'summary', schema: {} }));
      return respond(200, { fields, maxResults: 200, startAt: 0, total: fields.length });
    }
    if (method === 'POST' && p === '/rest/api/3/issue') {
      const { fields, properties } = body as {
        fields: { project: { id: string }; issuetype: { id: string }; summary: string; labels: string[]; description: unknown; assignee?: { accountId: string }; duedate?: string };
        properties?: Array<{ key: string; value: unknown }>;
      };
      const project = this.projects.find((x) => x.id === fields.project.id);
      if (!project) return respond(400, { errors: { project: 'valid project is required' } });
      if (!project.issueTypes.some((t) => t.id === fields.issuetype.id)) return respond(400, { errors: { issuetype: 'The issue type selected is invalid.' } });
      for (const f of Object.keys(fields)) if (!this.createScreen.has(f)) return respond(400, { errors: { [f]: `Field '${f}' cannot be set. It is not on the appropriate screen, or unknown.` } });
      if (fields.assignee && this.unassignable.has(fields.assignee.accountId)) return respond(400, { errors: { assignee: `User '${fields.assignee.accountId}' cannot be assigned issues.` } });
      const key = `${project.key}-${this.issues.filter((i) => i.projectId === project.id).length + 1}`;
      const id = this.id();
      this.issues.push({
        id,
        key,
        projectId: project.id,
        summary: fields.summary,
        labels: fields.labels,
        description: fields.description,
        issueTypeId: fields.issuetype.id,
        properties: Object.fromEntries((properties ?? []).map((x) => [x.key, x.value])),
        indexed: this.indexed,
        assignee: fields.assignee?.accountId ?? null,
        dueDate: fields.duedate ?? null,
        status: { name: 'To Do', category: 'new' },
      });
      if (this.loseNextCreateAnswer) {
        this.loseNextCreateAnswer = false;
        return respond(504, { errorMessages: ['Gateway timeout'] });
      }
      return respond(201, { id, key });
    }
    if (method === 'POST' && p === '/rest/api/3/issue/bulkfetch') {
      const keys = (body?.issueIdsOrKeys ?? []) as string[];
      const found = this.issues.filter((i) => keys.includes(i.key) && !this.hidden.has(i.key));
      const missing = keys.filter((k) => !found.some((i) => i.key === k));
      const wanted = new Set((body?.fields ?? []) as string[]);
      const fieldsOf = (i: FakeIssue) => ({
        ...(wanted.has('summary') ? { summary: i.summary } : {}),
        ...(wanted.has('status') ? { status: { name: i.status?.name ?? 'To Do', statusCategory: { key: i.status?.category ?? 'new' } } } : {}),
        ...(wanted.has('assignee') ? { assignee: i.assignee ? { accountId: i.assignee, displayName: 'Someone' } : null } : {}),
        ...(wanted.has('duedate') ? { duedate: i.dueDate ?? null } : {}),
      });
      return respond(200, { issues: found.map((i) => ({ id: i.id, key: i.key, fields: fieldsOf(i) })), issueErrors: missing.length ? [{ errorMessages: ['Issue does not exist or you do not have permission to see it.'] }] : [] });
    }
    if (method === 'POST' && p === '/rest/api/3/issue/bulk') {
      const updates = (body?.issueUpdates ?? []) as Array<{ fields: { project: { id: string }; issuetype: { id: string }; summary: string; labels: string[]; description: unknown } }>;
      const issues: Array<{ id: string; key: string }> = [];
      const errors: unknown[] = [];
      updates.forEach((u, index) => {
        if (this.refuse?.at.includes(index)) {
          errors.push({ status: 400, failedElementNumber: index, elementErrors: { errorMessages: [], errors: { labels: this.refuse.message } } });
          return;
        }
        const project = this.projects.find((x) => x.id === u.fields.project.id)!;
        const key = `${project.key}-${this.issues.filter((i) => i.projectId === project.id).length + 1}`;
        const id = this.id();
        this.issues.push({ id, key, projectId: project.id, summary: u.fields.summary, labels: u.fields.labels, description: u.fields.description, issueTypeId: u.fields.issuetype.id, properties: {}, indexed: this.indexed });
        issues.push({ id, key });
      });
      return respond(201, { issues, errors });
    }
    return respond(404, { errorMessages: [`No fake for ${method} ${p}`] });
  }

  /** `labels in ("A", "B") ORDER BY key ASC` across projects, an issue by its action property, or a project's label search below. */
  private search(body: Record<string, unknown>): ProductResponse {
    const byAction = /^project = (\d+) AND labels = "credenza-follow-up" AND issue\.property\['credenza-action'\]\.actionId = "([0-9a-f-]{36})" ORDER BY created ASC$/.exec(String(body.jql));
    if (byAction) {
      const found = this.issues.filter(
        (i) => i.indexed && i.projectId === byAction[1] && i.labels.includes('credenza-follow-up') && (i.properties['credenza-action'] as { actionId?: string } | undefined)?.actionId === byAction[2],
      );
      return respond(200, { issues: found.slice(0, Number(body.maxResults ?? 50)).map((i) => ({ key: i.key, fields: { summary: i.summary } })), isLast: true });
    }
    const anyOf = /^labels in \(((?:"[A-Za-z0-9-]+"(?:, )?)+)\) ORDER BY key ASC$/.exec(String(body.jql));
    if (anyOf) {
      const wanted = new Set([...anyOf[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!));
      const found = this.issues.filter((i) => i.indexed && i.labels.some((l) => wanted.has(l)));
      const byKey = (a: FakeIssue, b: FakeIssue) => a.key.localeCompare(b.key, 'en', { numeric: true });
      const page = found.sort(byKey).slice(0, Math.min(Number(body.maxResults ?? 50), 100));
      return respond(200, { issues: page.map((i) => ({ key: i.key, fields: { summary: i.summary, status: { name: 'To Do' } } })), isLast: true });
    }
    return this.projectSearch(body);
  }

  /** `project = "KEY" AND labels = "label" ORDER BY key ASC`, 100 at most a page, with a page token. */
  private projectSearch(body: Record<string, unknown>): ProductResponse {
    const m = /^project = "([A-Z0-9_]+)" AND labels = "([a-z0-9-]+)" ORDER BY key ASC$/.exec(String(body.jql));
    if (!m) return respond(400, { errorMessages: [`Unexpected JQL: ${String(body.jql)}`] });
    const project = this.projects.find((x) => x.key === m[1]);
    const found = this.issues.filter((i) => i.projectId === project?.id && i.labels.includes(m[2]!) && i.indexed);
    const size = Math.min(Number(body.maxResults ?? 50), 100);
    const start = Number(body.nextPageToken ?? 0);
    const page = found.slice(start, start + size);
    const isLast = start + size >= found.length;
    return respond(200, { issues: page.map((i) => ({ key: i.key, fields: { labels: i.labels } })), isLast, ...(isLast ? {} : { nextPageToken: String(start + size) }) });
  }

  private confluenceCall(method: string, p: string, query: URLSearchParams, body?: Record<string, unknown>): ProductResponse {
    if (method === 'GET' && p === '/wiki/api/v2/spaces') {
      const keys = query.get('keys');
      const type = query.get('type');
      const spaces = this.spaces.filter((s) => (!keys || keys.split(',').includes(s.key)) && (!type || s.type === type));
      return respond(200, { results: spaces, _links: {} });
    }
    if (method === 'GET' && p === '/wiki/rest/api/search') {
      const cql = query.get('cql') ?? '';
      const unquote = (t: string) => t.replace(/\\(.)/g, '$1');
      const listed = (hits: FakePage[]) => {
        const limit = Number(query.get('limit') ?? 25);
        return respond(200, {
          results: hits.slice(0, limit).map((x) => ({ content: { id: x.id, type: 'page', title: x.title }, title: x.title, resultGlobalContainer: { title: this.spaces.find((sp) => sp.id === x.spaceId)?.name } })),
        });
      };
      // A policy version's pages: the exact title, or the version as a phrase in the title.
      const site = /^type = page AND \(title = "((?:[^"\\]|\\.)*)" OR title ~ "\\"([A-Za-z0-9._-]+)\\""\)$/.exec(cql);
      if (site) return listed(this.pages.filter((x) => x.indexed && (x.title === unquote(site[1]!) || x.title.includes(site[2]!))));
      // Its decision records: the exact title, or the version and the word "decision" (the search stems it).
      const decided = /^type = page AND \(title = "((?:[^"\\]|\\.)*)" OR \(title ~ "\\"([A-Za-z0-9._-]+)\\"" AND title ~ "decision"\)\)$/.exec(cql);
      if (decided) return listed(this.pages.filter((x) => x.indexed && (x.title === unquote(decided[1]!) || (x.title.includes(decided[2]!) && /\bdecisions?\b/i.test(x.title)))));
      const m = /^space = "([^"]+)" AND type = page AND title = "((?:[^"\\]|\\.)*)"$/.exec(query.get('cql') ?? '');
      if (!m) return respond(400, { message: `Unexpected CQL: ${query.get('cql')}` });
      const space = this.spaces.find((s) => s.key === m[1]);
      const title = m[2]!.replace(/\\(.)/g, '$1');
      const hits = this.pages.filter((x) => x.spaceId === space?.id && x.title === title && x.indexed);
      return respond(200, { results: hits.map((x) => ({ content: { id: x.id, type: 'page', title: x.title }, title: x.title })) });
    }
    if (method === 'POST' && p === '/wiki/api/v2/pages') {
      const { spaceId, title, body: content } = body as { spaceId: string; title: string; body: { value: string } };
      if (this.pages.some((x) => x.spaceId === spaceId && x.title === title)) {
        return respond(400, { errors: [{ status: 400, code: 'BAD_REQUEST', title: 'A page with this title already exists: A page already exists with the same TITLE in this space' }] });
      }
      const page = { id: this.id(), spaceId, title, body: content.value, indexed: this.indexed };
      this.pages.push(page);
      return respond(200, { id: page.id, title, spaceId });
    }
    return respond(404, { message: `No fake for ${method} ${p}` });
  }
}
