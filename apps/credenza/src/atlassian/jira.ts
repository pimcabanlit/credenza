// Jira, as the user: the projects an admin can create issues in, with their standard issue types,
// whether the user may create issues in one, the sample tickets already there (by label), the tickets
// created 50 at a time, and the tickets labelled with a finding's exception numbers. Scopes:
// read:jira-work (projects, permissions, the JQL searches) and write:jira-work (the bulk create).

import { route } from '@forge/api';
import { jiraCall, ProductError, type Atlassian } from './client';

export interface IssueTypeChoice {
  id: string;
  name: string;
}

export interface Project {
  id: string;
  key: string;
  name: string;
  /** The issue type the sample tickets are made as: Task when the project has it. */
  issueTypeId: string | null;
  /** The project's standard issue types (not sub-tasks, not epics), in Jira's order. */
  issueTypes: IssueTypeChoice[];
}

export const PROJECT_KEY = /^[A-Z][A-Z0-9_]{1,30}$/;
const ID = /^\d{1,20}$/;
/** Jira's bulk create takes at most 50 issues a call. */
export const BULK_MAX = 50;
/** At most this many pages of 100 are read for the labels already there. */
const MAX_SEARCH_PAGES = 20;

interface IssueType {
  id?: unknown;
  name?: unknown;
  subtask?: unknown;
  hierarchyLevel?: unknown;
}

/** The standard issue types: not sub-tasks, not epics or anything above them. */
export function standardTypes(types: readonly IssueType[]): IssueTypeChoice[] {
  return types
    .filter((t) => t.subtask !== true && (t.hierarchyLevel === undefined || t.hierarchyLevel === 0) && ID.test(String(t.id)))
    .map((t) => ({ id: String(t.id), name: typeof t.name === 'string' && t.name.trim() !== '' ? t.name.slice(0, 255) : String(t.id) }));
}

/** Task when the project has it, otherwise its first standard (not sub-task, not epic) type. */
export function ticketType(types: readonly IssueType[]): string | null {
  const standard = standardTypes(types);
  return (standard.find((t) => t.name === 'Task') ?? standard[0])?.id ?? null;
}

function project(p: { id?: unknown; key?: unknown; name?: unknown; issueTypes?: IssueType[] }): Project | null {
  const id = String(p.id ?? '');
  const key = String(p.key ?? '');
  if (!ID.test(id) || !PROJECT_KEY.test(key)) return null;
  const types = p.issueTypes ?? [];
  return { id, key, name: typeof p.name === 'string' && p.name.trim() !== '' ? p.name.slice(0, 255) : key, issueTypeId: ticketType(types), issueTypes: standardTypes(types) };
}

/** The projects the user can create issues in, by name; `truncated` when there are more than 50. */
export async function listProjects(atl: Atlassian): Promise<{ projects: Project[]; truncated: boolean }> {
  const query = new URLSearchParams({ action: 'create', expand: 'issueTypes', orderBy: 'name', maxResults: '50' });
  const body = (await jiraCall(atl, route`/rest/api/3/project/search?${query}`)) as { values?: Array<Parameters<typeof project>[0]>; isLast?: unknown } | null;
  return { projects: (body?.values ?? []).map(project).filter((p): p is Project => p !== null), truncated: body?.isLast === false };
}

/** One project by key, with its issue types, or null when the user can't see it. */
export async function projectByKey(atl: Atlassian, key: string): Promise<Project | null> {
  if (!PROJECT_KEY.test(key)) return null;
  try {
    const body = (await jiraCall(atl, route`/rest/api/3/project/${key}?${new URLSearchParams({ expand: 'issueTypes' })}`)) as Parameters<typeof project>[0] | null;
    const found = body ? project(body) : null;
    return found?.key === key ? found : null;
  } catch (error) {
    if ((error as { status?: unknown }).status === 404) return null;
    throw error;
  }
}

/**
 * Whether the user may create issues in the project (Jira's Create issues permission there). Jira
 * answers 404 for a project the user can't see, which is a no too.
 */
export async function canCreateIssues(atl: Atlassian, projectId: string): Promise<boolean> {
  if (!ID.test(projectId)) return false;
  try {
    const body = (await jiraCall(atl, route`/rest/api/3/mypermissions?${new URLSearchParams({ projectId, permissions: 'CREATE_ISSUES' })}`)) as {
      permissions?: { CREATE_ISSUES?: { havePermission?: unknown } };
    } | null;
    return body?.permissions?.CREATE_ISSUES?.havePermission === true;
  } catch (error) {
    if ((error as { status?: unknown }).status === 404) return false;
    throw error;
  }
}

/**
 * Every label on the project's issues that also carry `marker`: the exception numbers already made.
 * Jira's index can lag a create by a few seconds, so the caller adds what it made itself.
 */
export async function labelsWith(atl: Atlassian, projectKey: string, marker: string): Promise<Set<string>> {
  if (!PROJECT_KEY.test(projectKey)) throw new Error(`Not a project key: "${projectKey}"`);
  if (!/^[a-z0-9-]{1,64}$/.test(marker)) throw new Error(`Not a label: "${marker}"`);
  const labels = new Set<string>();
  let nextPageToken: string | undefined;
  for (let page = 0; page < MAX_SEARCH_PAGES; page += 1) {
    const body = (await jiraCall(atl, route`/rest/api/3/search/jql`, 'POST', {
      jql: `project = "${projectKey}" AND labels = "${marker}" ORDER BY key ASC`,
      fields: ['labels'],
      maxResults: 100,
      ...(nextPageToken ? { nextPageToken } : {}),
    })) as { issues?: Array<{ fields?: { labels?: unknown } }>; nextPageToken?: unknown; isLast?: unknown } | null;
    for (const issue of body?.issues ?? []) {
      const own = issue.fields?.labels;
      if (Array.isArray(own)) for (const l of own) if (typeof l === 'string' && l !== marker) labels.add(l);
    }
    if (body?.isLast !== false || typeof body.nextPageToken !== 'string') return labels;
    nextPageToken = body.nextPageToken;
  }
  throw new Error(`More than ${MAX_SEARCH_PAGES * 100} issues are labelled ${marker} in ${projectKey}`);
}

export interface NewTicket {
  summary: string;
  /** Paragraphs separated by a blank line. */
  description: string;
  labels: string[];
}

/** Atlassian Document Format: one paragraph per blank-line-separated block. */
export function adf(text: string): unknown {
  const blocks = text
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b !== '');
  return { type: 'doc', version: 1, content: blocks.map((b) => ({ type: 'paragraph', content: [{ type: 'text', text: b.slice(0, 30_000) }] })) };
}

export interface BulkResult {
  /** The tickets Jira made, in the order sent: their index in `tickets` and their key. */
  created: Array<{ index: number; key: string }>;
  /** The first refusal, in Jira's words, when one or more were not made. */
  failure: string | null;
}

/** Up to 50 tickets in one call. Jira makes what it can and says which ones it refused. */
export async function createTickets(atl: Atlassian, projectId: string, issueTypeId: string, tickets: readonly NewTicket[]): Promise<BulkResult> {
  if (!ID.test(projectId) || !ID.test(issueTypeId)) throw new Error('Not a project or issue type id');
  if (tickets.length === 0) return { created: [], failure: null };
  if (tickets.length > BULK_MAX) throw new Error(`At most ${BULK_MAX} tickets a call`);
  const body = (await jiraCall(atl, route`/rest/api/3/issue/bulk`, 'POST', {
    issueUpdates: tickets.map((t) => ({
      fields: {
        project: { id: projectId },
        issuetype: { id: issueTypeId },
        summary: t.summary.replace(/\s+/g, ' ').trim().slice(0, 255),
        description: adf(t.description),
        labels: t.labels,
      },
    })),
  })) as {
    issues?: Array<{ key?: unknown }>;
    errors?: Array<{ failedElementNumber?: unknown; elementErrors?: { errorMessages?: unknown; errors?: unknown } }>;
  } | null;
  const failed = new Set((body?.errors ?? []).map((e) => Number(e.failedElementNumber)));
  // Jira lists the issues it made in the order sent, leaving out the refused ones.
  const made = (body?.issues ?? []).map((i) => String(i.key ?? ''));
  const created: BulkResult['created'] = [];
  let next = 0;
  tickets.forEach((_, index) => {
    if (failed.has(index)) return;
    const key = made[next++];
    if (key && /^[A-Z][A-Z0-9_]+-\d+$/.test(key)) created.push({ index, key });
  });
  const first = body?.errors?.[0]?.elementErrors;
  const words = first
    ? [
        ...(Array.isArray(first.errorMessages) ? first.errorMessages.filter((m): m is string => typeof m === 'string') : []),
        ...(first.errors && typeof first.errors === 'object' ? Object.entries(first.errors).map(([k, v]) => `${k}: ${String(v)}`) : []),
      ].join(' ')
    : '';
  return { created, failure: failed.size > 0 ? words.slice(0, 300) || 'Jira did not say why.' : null };
}

/** A ticket the search found. The summary and status are the site's own text: shown as text only. */
export interface FoundTicket {
  key: string;
  summary: string;
  status: string | null;
}

/** An exception number as a label: the only labels the search asks for. */
const EXCEPTION_LABEL = /^CRX-\d{2}Q[1-4]-\d{7}$/;
/** The most tickets one search shows. */
export const MAX_TICKETS = 50;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,30}-\d{1,10}$/;

/** The tickets, in any project the user can see, labelled with one of these exception numbers, by key. */
export async function ticketsLabelled(atl: Atlassian, labels: readonly string[]): Promise<FoundTicket[]> {
  if (labels.length === 0) return [];
  if (labels.length > MAX_TICKETS || labels.some((l) => !EXCEPTION_LABEL.test(l))) throw new Error('Not a list of exception numbers');
  const body = (await jiraCall(atl, route`/rest/api/3/search/jql`, 'POST', {
    jql: `labels in (${labels.map((l) => `"${l}"`).join(', ')}) ORDER BY key ASC`,
    fields: ['summary', 'status'],
    maxResults: MAX_TICKETS,
  })) as { issues?: Array<{ key?: unknown; fields?: { summary?: unknown; status?: { name?: unknown } } }> } | null;
  return (body?.issues ?? []).flatMap((i) => {
    const key = String(i.key ?? '');
    if (!ISSUE_KEY.test(key)) return [];
    const status = i.fields?.status?.name;
    return [{ key, summary: typeof i.fields?.summary === 'string' ? i.fields.summary.slice(0, 255) : '', status: typeof status === 'string' ? status.slice(0, 64) : null }];
  });
}

/** The issue property on each follow-up issue Credenza creates, indexed by the manifest's `credenza-action-property`. */
export const ACTION_PROPERTY = 'credenza-action';
/** The label on each follow-up issue. */
export const FOLLOW_UP_LABEL = 'credenza-follow-up';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface NewFollowUpIssue {
  projectId: string;
  issueTypeId: string;
  summary: string;
  /** Paragraphs separated by a blank line. */
  description: string;
  actionId: string;
  findingId: string;
  /** Sent only when the create screen has the field (`createFields`). */
  assignee?: string | null;
  /** `YYYY-MM-DD`; sent only when the create screen has the field. */
  dueDate?: string | null;
}

/** Whether the follow-up project's create screen, for its issue type, takes an assignee and a due date. */
export interface CreateFields {
  assignee: boolean;
  dueDate: boolean;
}

const ACCOUNT = /^[A-Za-z0-9:_-]{1,128}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The fields Jira's create screen has for an issue type in a project, asked as the user (who needs Create
 * issues there): only whether `assignee` and `duedate` are among them. One page of 200 is more than a
 * create screen holds.
 */
export async function createFields(atl: Atlassian, projectId: string, issueTypeId: string): Promise<CreateFields> {
  if (!ID.test(projectId) || !ID.test(issueTypeId)) throw new Error('Not a project or issue type id');
  const body = (await jiraCall(atl, route`/rest/api/3/issue/createmeta/${projectId}/issuetypes/${issueTypeId}?${new URLSearchParams({ maxResults: '200' })}`)) as {
    fields?: Array<{ fieldId?: unknown }>;
    results?: Array<{ fieldId?: unknown }>;
  } | null;
  const ids = new Set([...(body?.fields ?? []), ...(body?.results ?? [])].map((f) => f.fieldId));
  return { assignee: ids.has('assignee'), dueDate: ids.has('duedate') };
}

/**
 * What Jira said about each of the assignee and due date when it refused a create: a 400 whose field errors
 * name them (`assignee: …`, `duedate: …`, as `errorDetail` joins them). Nothing was created. Null when the
 * refusal was about something else.
 */
export function refusedFields(error: unknown): { assignee: string | null; dueDate: string | null } | null {
  if (!(error instanceof ProductError) || error.status !== 400) return null;
  const said = (field: string) => {
    const m = new RegExp(`(?:^|\\s)${field}:\\s*(.*?)(?=\\s+[a-z][A-Za-z0-9_]*:\\s|$)`).exec(error.detail);
    return m ? m[1]!.trim().replace(/\.$/, '').slice(0, 200) : null;
  };
  const found = { assignee: said('assignee'), dueDate: said('duedate') };
  return found.assignee !== null || found.dueDate !== null ? found : null;
}

/**
 * Creates one follow-up issue, with the `credenza-action` property set in the same call, so the issue
 * can always be found again by its action. Returns its key. The assignee and due date go in only when
 * given; the caller sends only what the create screen has.
 */
export async function createFollowUpIssue(atl: Atlassian, issue: NewFollowUpIssue): Promise<string> {
  if (!ID.test(issue.projectId) || !ID.test(issue.issueTypeId)) throw new Error('Not a project or issue type id');
  if (!UUID.test(issue.actionId) || !UUID.test(issue.findingId)) throw new Error('Not an action or finding id');
  if (issue.assignee && !ACCOUNT.test(issue.assignee)) throw new Error('Not an account id');
  if (issue.dueDate && !DAY.test(issue.dueDate)) throw new Error('Not a date');
  const body = (await jiraCall(atl, route`/rest/api/3/issue`, 'POST', {
    fields: {
      project: { id: issue.projectId },
      issuetype: { id: issue.issueTypeId },
      summary: issue.summary.replace(/\s+/g, ' ').trim().slice(0, 255),
      description: adf(issue.description),
      labels: [FOLLOW_UP_LABEL],
      ...(issue.assignee ? { assignee: { accountId: issue.assignee } } : {}),
      ...(issue.dueDate ? { duedate: issue.dueDate } : {}),
    },
    properties: [{ key: ACTION_PROPERTY, value: { actionId: issue.actionId, findingId: issue.findingId } }],
  })) as { key?: unknown } | null;
  const key = String(body?.key ?? '');
  if (!ISSUE_KEY.test(key)) throw new Error('Jira did not return the new issue key');
  return key;
}

/**
 * The follow-up issue made before for this action, if Jira has indexed it yet: in the follow-up
 * project, with Credenza's label and the action's property. Null when there is none. Anyone who can
 * edit an issue can set a property on it, so the project and label narrow the search to issues made
 * the way Credenza makes them.
 */
export async function issueForAction(atl: Atlassian, actionId: string, projectId: string): Promise<string | null> {
  if (!UUID.test(actionId)) throw new Error('Not an action id');
  if (!ID.test(projectId)) throw new Error('Not a project id');
  const body = (await jiraCall(atl, route`/rest/api/3/search/jql`, 'POST', {
    jql: `project = ${projectId} AND labels = "${FOLLOW_UP_LABEL}" AND issue.property['${ACTION_PROPERTY}'].actionId = "${actionId}" ORDER BY created ASC`,
    fields: ['summary'],
    maxResults: 1,
  })) as { issues?: Array<{ key?: unknown }> } | null;
  const key = String(body?.issues?.[0]?.key ?? '');
  return ISSUE_KEY.test(key) ? key : null;
}

/** A Jira issue's key and numeric id, as the user can see it. */
export interface IssueId {
  key: string;
  id: string;
}

/** Jira's bulk fetch takes at most 100 issues. */
export const MAX_BULK_FETCH = 100;

/**
 * The numeric ids of these issues, through Jira's bulk fetch as the user (read:jira-work): an issue they
 * can't see, or one deleted since, is simply left out (a JQL `key in` search would fail on it). In the
 * order asked.
 */
export async function issuesByKey(atl: Atlassian, keys: readonly string[]): Promise<IssueId[]> {
  if (keys.length === 0) return [];
  if (keys.length > MAX_BULK_FETCH || keys.some((k) => !ISSUE_KEY.test(k))) throw new Error('Not a list of issue keys');
  const body = (await jiraCall(atl, route`/rest/api/3/issue/bulkfetch`, 'POST', { issueIdsOrKeys: keys, fields: ['summary'] })) as {
    issues?: Array<{ key?: unknown; id?: unknown }>;
  } | null;
  const found = new Map<string, string>();
  for (const i of body?.issues ?? []) {
    const key = typeof i.key === 'string' ? i.key : '';
    const id = typeof i.id === 'string' || typeof i.id === 'number' ? String(i.id) : '';
    if (ISSUE_KEY.test(key) && ID.test(id)) found.set(key, id);
  }
  return keys.flatMap((key) => (found.has(key) ? [{ key, id: found.get(key)! }] : []));
}

/** Where a follow-up's issue stands in Jira now, as the viewer sees it. */
export interface IssueState {
  key: string;
  /** The status's name, as the project calls it. */
  status: string;
  /** Jira's status category: new (To do), indeterminate (In progress) or done. */
  category: 'new' | 'indeterminate' | 'done';
  assignee: string | null;
  /** `YYYY-MM-DD`, or null. */
  dueDate: string | null;
}

const CATEGORIES = ['new', 'indeterminate', 'done'] as const;

/**
 * The status, assignee and due date of up to 100 issues, through bulk fetch as the user: an issue they
 * can't see, or one Jira no longer has, is left out. Every field is checked; anything else is dropped.
 */
export async function issueStates(atl: Atlassian, keys: readonly string[]): Promise<IssueState[]> {
  if (keys.length === 0) return [];
  if (keys.length > MAX_BULK_FETCH || keys.some((k) => !ISSUE_KEY.test(k))) throw new Error('Not a list of issue keys');
  const body = (await jiraCall(atl, route`/rest/api/3/issue/bulkfetch`, 'POST', { issueIdsOrKeys: keys, fields: ['status', 'assignee', 'duedate'] })) as {
    issues?: Array<{ key?: unknown; fields?: { status?: { name?: unknown; statusCategory?: { key?: unknown } }; assignee?: { accountId?: unknown } | null; duedate?: unknown } }>;
  } | null;
  const found = new Map<string, IssueState>();
  for (const i of body?.issues ?? []) {
    const key = typeof i.key === 'string' ? i.key : '';
    const f = i.fields ?? {};
    const category = f.status?.statusCategory?.key;
    if (!ISSUE_KEY.test(key) || !(CATEGORIES as readonly unknown[]).includes(category)) continue;
    const name = typeof f.status?.name === 'string' && f.status.name.trim() !== '' ? f.status.name.trim().slice(0, 60) : String(category);
    const assignee = typeof f.assignee?.accountId === 'string' && ACCOUNT.test(f.assignee.accountId) ? f.assignee.accountId : null;
    const dueDate = typeof f.duedate === 'string' && DAY.test(f.duedate) ? f.duedate : null;
    found.set(key, { key, status: name, category: category as IssueState['category'], assignee, dueDate });
  }
  return keys.flatMap((key) => (found.has(key) ? [found.get(key)!] : []));
}
