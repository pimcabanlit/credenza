// A finding's related work from Teamwork Graph (Phase 4, task 4), on support/fake-book-db.ts,
// support/fake-atlassian.ts and support/fake-graph.ts. The done-when, as far as code can show it: the 2024
// finding lists what the graph links to its policy pages, exception tickets and follow-up issues, and with
// the graph unavailable it shows a plain message. Then each outcome, a partial answer, the starting points
// (only issues Jira lets the person see, Explain first when nothing is stored), the request's ids as
// variables, and the tab's words.
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, generatePortfolio, parseFinding } from '@credenza/core';
import { FakeAtlassian } from './support/fake-atlassian';
import { fakeBookDb } from './support/fake-book-db';
import { FakeGraph } from './support/fake-graph';

vi.mock('../src/setup/service', () => ({ isSetupReady: vi.fn(async () => false) }));
vi.mock('../src/db/forge-sql', () => ({ forgeSql: { read: vi.fn(), write: vi.fn() } }));

const { runRelated, getRelatedWork, MAX_START_TICKETS } = await import('../src/investigation/related');
const { runExplain } = await import('../src/investigation/explain');
const { runSaveFinding } = await import('../src/investigation/findings');
const { addSampleStep } = await import('../src/sample/run');
const { relatedWorkQuery, parseRelated, GRAPH_SCOPES, GRAPH_OPERATION } = await import('../src/atlassian/graph');
const { CAPTION, NOTHING_LINKED, fromWords, relatedNotReady, startedLine } = await import('../src/frontend/related-text');
type RelatedDeps = Parameters<typeof runRelated>[1];

const config = DEFAULT_CONFIG;
const loans = [...generatePortfolio(config)].map((l) => l.summary);
const PICKS = { target: '2024', baseline: '2023', monthsOnBook: 12 };
const CLOUD = 'bba6b7a2-938b-47ba-957d-b9a70916bed2';
const PIM = { accountId: '712020:d879ecc7-32ca-4260-bbda-e7b1e325361a', name: 'Pim Cabanlit' };
const RISK_OFFICER = { accountId: '712020:aaaaaaaa-0000-4000-8000-000000000001', name: 'Risk Officer' };

/** A book with the 2024 finding saved, the sample pages and tickets, Explain run once (it stores the links), and the deps. */
async function setup(options: { explain?: boolean; sample?: boolean; scopes?: (s: readonly string[]) => boolean; cloudId?: unknown } = {}) {
  const db = fakeBookDb(config, loans);
  const atl = new FakeAtlassian();
  const graph = new FakeGraph(CLOUD);
  const lines: string[] = [];
  let at = Date.parse('2026-12-02T03:00:00Z');
  const saved = await runSaveFinding(PICKS, { runner: db.runner, log: () => undefined, now: () => 0, clock: () => new Date((at += 1000)) });
  if (saved.outcome !== 'SAVED') throw new Error(`expected SAVED, got ${saved.outcome}`);
  if (options.sample ?? true) {
    let stored: unknown = null;
    for (let i = 0; i < 50; i += 1) {
      const r = await addSampleStep(
        {
          atl,
          isAdmin: async () => true,
          setupReady: async () => true,
          runner: db.runner,
          store: { read: async () => structuredClone(stored) as never, save: async (rec) => void (stored = structuredClone(rec)) },
          confluenceInstalled: () => true,
          hasScopes: () => true,
          now: () => new Date((at += 1000)),
          log: () => undefined,
        },
        { spaceKey: 'POL', projectKey: 'RISK', confirmed: true },
        'admin-1',
      );
      if (!r.ok) throw new Error(r.message ?? 'sample step refused');
      if (r.done) break;
    }
  }
  const deps: RelatedDeps = {
    runner: db.runner,
    atl,
    graph: graph.request,
    cloudId: options.cloudId === undefined ? CLOUD : options.cloudId,
    confluenceInstalled: () => true,
    hasScopes: options.scopes ?? (() => true),
    log: (l) => lines.push(l),
    now: () => 0,
  };
  if (options.explain ?? true) await runExplain({ findingId: saved.findingId }, deps);
  const finding = parseFinding(db.findings.get(saved.findingId)!);
  atl.calls = [];
  db.writes.length = 0;
  const page = (title: string) => atl.pages.find((p) => p.title === title)!;
  const issue = (key: string) => atl.issues.find((i) => i.key === key)!;
  return { db, atl, graph, deps, lines, finding, page, issue };
}

/** The finding's follow-up, approved and created as a Jira issue in RISK. */
function createdFollowUp(s: Awaited<ReturnType<typeof setup>>): string {
  const key = `RISK-${s.atl.issues.filter((i) => i.projectId === '10000').length + 1}`;
  s.atl.issues.push({ id: '77001', key, projectId: '10000', summary: 'Review the UL-v3 exceptions', labels: ['credenza-follow-up'], description: null, issueTypeId: '10001', properties: {}, indexed: true });
  s.db.actions.set('11111111-1111-4111-8111-111111111111', {
    action_id: '11111111-1111-4111-8111-111111111111',
    finding_id: s.finding.findingId,
    title: 'Review the UL-v3 exceptions',
    description: 'Check each one.',
    draft: 'EXCEPTIONS',
    owner_account_id: null,
    status: 'CREATED',
    jira_key: key,
    proposed_by: 'analyst-1',
    proposed_at: '2026-12-02 03:10:00',
    approved_by: 'approver-1',
    approved_at: '2026-12-02 03:12:00',
  });
  return key;
}

const ready = <T extends { outcome: string }>(v: T) => {
  if (v.outcome !== 'READY') throw new Error(`expected READY, got ${v.outcome}`);
  return v as Extract<T, { outcome: 'READY' }>;
};

describe("a finding's related work from Teamwork Graph", () => {
  it('lists the pages, work items and people the graph links to the policy pages, tickets and follow-up issues', async () => {
    const s = await setup();
    const { finding, graph, page, issue } = s;
    const ulV2 = page('Underwriting policy UL-v2');
    const ulV3 = page('Underwriting policy UL-v3');
    // The decision pages are starting points too (Phase 5, task 4).
    const decisions = [page('Credit committee decision: UL-v2').id, page('Credit committee decision: UL-v3').id];
    expect(finding.confluencePageIds.sort()).toEqual([ulV2.id, ulV3.id, ...decisions].sort());
    expect(finding.jiraIssueKeys).toHaveLength(11);
    const followUp = createdFollowUp(s);
    const [first, second] = finding.jiraIssueKeys;

    graph.pageTitles.set(ulV2.id, ulV2.title).set(ulV3.id, ulV3.title).set(decisions[0]!, 'Credit committee decision: UL-v2').set(decisions[1]!, 'Credit committee decision: UL-v3');
    graph.pageLinks.set(ulV3.id, [{ pageId: ulV2.id, title: ulV2.title }, { pageId: '555', title: 'Credit committee minutes, March' }]);
    graph.owners.set(ulV3.id, [PIM]);
    graph.contributors.set(ulV3.id, [PIM, RISK_OFFICER]).set(ulV2.id, [RISK_OFFICER]);
    graph.issueLinks.set(issue(first!).id, [{ key: 'OPS-12', summary: 'Branch override review' }]);
    graph.issueLinks.set(issue(second!).id, [{ key: 'OPS-12', summary: 'Branch override review' }]);
    // The follow-up issue links to an exception ticket and to itself, and UL-v3 to UL-v2: the finding's own, never listed.
    graph.issueLinks.set('77001', [{ key: first!, summary: 'Exception' }, { key: followUp, summary: 'Itself' }]);

    const view = ready(await runRelated({ findingId: finding.findingId }, s.deps));
    expect(view.partial).toBe(false);
    expect(view.started.pages.sort()).toEqual(['Credit committee decision: UL-v2', 'Credit committee decision: UL-v3', 'Underwriting policy UL-v2', 'Underwriting policy UL-v3']);
    expect(view.started.issues).toEqual([...finding.jiraIssueKeys, followUp]);
    expect(view.pages).toEqual([
      { id: '555', title: 'Credit committee minutes, March', href: '/wiki/pages/viewpage.action?pageId=555', from: ['Underwriting policy UL-v3'] },
    ]);
    // Repeats merged, with every ticket it was linked from.
    expect(view.issues).toEqual([{ key: 'OPS-12', summary: 'Branch override review', href: '/browse/OPS-12', from: [first, second] }]);
    // Owners first; both roles on one page said once.
    expect(view.people).toEqual([
      { ...PIM, roles: ['Owner and contributor of Underwriting policy UL-v3'] },
      { ...RISK_OFFICER, roles: expect.arrayContaining(['Contributor to Underwriting policy UL-v3', 'Contributor to Underwriting policy UL-v2']) },
    ]);
    // One request to the graph, and nothing written anywhere.
    expect(graph.requests).toHaveLength(1);
    expect(s.atl.writes()).toEqual([]);
    expect(s.db.writes).toEqual([]);
    expect(s.lines.at(-1)).toMatch(/^Finding [0-9a-f-]{36}: from 4 pages and 12 of 12 issues, 1 pages, 1 issues and 2 people; 0 of 24 queries unanswered, in 0 ms$/);
    // The log line names nothing from the site.
    expect(s.lines.join('\n')).not.toMatch(/Pim|Risk Officer|minutes|Branch/);
  });

  it('asks in one request, each id a variable built from a checked number and the cloud id', async () => {
    const s = await setup();
    await runRelated({ findingId: s.finding.findingId }, s.deps);
    const { query, variables } = s.graph.requests[0]!;
    expect(query.startsWith(`query ${GRAPH_OPERATION}(`)).toBe(true);
    expect(query).not.toMatch(/ari:cloud/);
    expect(query).not.toMatch(/email|description|kinds/);
    expect(Object.values(variables).flat().every((v) => typeof v === 'string' && new RegExp(`^ari:cloud:(confluence|jira):${CLOUD}:(page|issue)/\\d+$`).test(v))).toBe(true);
    expect(() => relatedWorkQuery('not-a-cloud', ['1'], [])).toThrow('Not a cloud id');
    expect(() => relatedWorkQuery(CLOUD, ['1) { x }'], [])).toThrow('Not a page or issue id');
    expect(() => relatedWorkQuery(CLOUD, [], [{ key: 'RISK-1', id: '1 OR 1' }])).toThrow('Not a page or issue id');
  });

  it('says nothing is linked when the graph links nothing yet, as on the dev site today', async () => {
    const s = await setup();
    const view = ready(await runRelated({ findingId: s.finding.findingId }, s.deps));
    expect([view.pages, view.issues, view.people]).toEqual([[], [], []]);
    expect(NOTHING_LINKED).toBe('Nothing linked yet.');
  });

  it('says so plainly when the graph is unavailable: a failed call, only errors, or every query unanswered', async () => {
    const s = await setup();
    for (const fail of ['throw', 'errors', 'all'] as const) {
      s.graph.fail = null;
      s.graph.unanswered.clear();
      if (fail === 'all') for (const n of Array.from({ length: 20 }, (_, i) => i)) for (const a of ['pageLinks', 'pageOwners', 'pageContributors', 'issueLinks']) s.graph.unanswered.add(`${a}${n}`);
      else s.graph.fail = fail;
      const view = await runRelated({ findingId: s.finding.findingId }, s.deps);
      expect(view).toEqual({ outcome: 'UNAVAILABLE' });
      expect(relatedNotReady(view)).toBe(
        "Teamwork Graph didn't answer, so related work can't be shown now. The Policies and Exception tickets sections still list what Jira and Confluence search found.",
      );
    }
  });

  it('shows what came back when only part of the request failed, and says so', async () => {
    const s = await setup();
    const ulV3 = s.page('Underwriting policy UL-v3');
    s.graph.owners.set(ulV3.id, [PIM]);
    s.graph.unanswered.add('issueLinks0').add('pageLinks0');
    const view = ready(await runRelated({ findingId: s.finding.findingId }, s.deps));
    expect(view.partial).toBe(true);
    expect(view.people.map((p) => p.name)).toEqual(['Pim Cabanlit']);
    expect(s.lines.at(-1)).toMatch(/2 of 23 queries unanswered, errors OperationNotSupported/);
  });

  it('asks nothing until a site admin accepts the graph scopes', async () => {
    const s = await setup({ scopes: (scopes) => !scopes.some((x) => x.startsWith('read:graph:')) });
    expect(await runRelated({ findingId: s.finding.findingId }, s.deps)).toEqual({ outcome: 'SCOPES_PENDING' });
    expect(s.graph.requests).toEqual([]);
    expect(GRAPH_SCOPES).toEqual(['read:graph:page:confluence', 'read:graph:issue:jira', 'read:graph:user:atlassian']);
  });

  it('starts only from issues Jira lets the person see, and from at most 15 tickets', async () => {
    const s = await setup();
    s.atl.hidden.add(s.finding.jiraIssueKeys[0]!);
    const view = ready(await runRelated({ findingId: s.finding.findingId }, s.deps));
    expect(view.started.issues).toEqual(s.finding.jiraIssueKeys.slice(1));
    expect(MAX_START_TICKETS).toBe(15);
    // The ids were read in one bulk fetch, as the person; a key Jira doesn't know is left out, not an error.
    expect(s.atl.calls.filter((c) => c.path === '/rest/api/3/issue/bulkfetch')).toHaveLength(1);
  });

  it("runs Explain's searches first when the finding has stored no pages or tickets", async () => {
    const s = await setup({ explain: false });
    expect(s.finding.confluencePageIds).toEqual([]);
    const view = ready(await runRelated({ findingId: s.finding.findingId }, s.deps));
    expect(view.started.pages).toHaveLength(4);
    expect(view.started.issues).toHaveLength(11);
  });

  it('has nothing to start from without policy pages, tickets or follow-up issues', async () => {
    const s = await setup({ sample: false });
    const view = await runRelated({ findingId: s.finding.findingId }, s.deps);
    expect(view).toEqual({ outcome: 'NOTHING_TO_START' });
    expect(relatedNotReady(view)).toMatch(/^Credenza found no policy pages or exception tickets for this finding/);
    expect(s.graph.requests).toEqual([]);
  });

  it('refuses an unknown finding, and gives up plainly without a cloud id from the context', { timeout: 30_000 }, async () => {
    const s = await setup();
    expect(await runRelated({ findingId: 'nope' }, s.deps)).toEqual({ outcome: 'NOT_FOUND' });
    expect(await runRelated({ findingId: '00000000-0000-8000-8000-000000000000' }, s.deps)).toEqual({ outcome: 'NOT_FOUND' });
    const noCloud = await setup({ cloudId: 'ari:cloud:jira::site/x' });
    expect(await runRelated({ findingId: noCloud.finding.findingId }, noCloud.deps)).toEqual({ outcome: 'UNAVAILABLE' });
    expect(noCloud.graph.requests).toEqual([]);
  });

  it("passes Forge's consent error on, so Jira can ask the person", async () => {
    const s = await setup();
    const consent = Object.assign(new Error('needs consent'), { name: 'NeedsAuthenticationError' });
    s.deps.graph = async () => {
      throw consent;
    };
    await expect(runRelated({ findingId: s.finding.findingId }, s.deps)).rejects.toBe(consent);
  });

  it('keeps only well-formed fields from the graph, cut to length, and never an email', () => {
    const parsed = parseRelated(
      {
        data: {
          pageLinks0: { edges: [{ node: { pageId: '12', title: `  A   very ${'long '.repeat(80)} title` } }, { node: { pageId: 'x', title: 'bad id' } }] },
          pageOwners0: { edges: [{ node: { accountId: 'abc:1', name: 'Ann', email: 'ann@example.com' } }, { node: { accountId: 'bad id!', name: 'Bob' } }] },
          pageContributors0: null,
          issueLinks0: { edges: [{ node: { key: 'not a key', summary: 'x' } }, { node: { key: 'OPS-1', summary: 7 } }] },
        },
      },
      ['99'],
      [{ key: 'RISK-1', id: '5' }],
    );
    const p = parsed.pages.get('99')!;
    expect(p.links).toHaveLength(1);
    expect(p.links[0]!.title.length).toBe(255);
    expect(p.owners).toEqual([{ accountId: 'abc:1', name: 'Ann' }]);
    expect(parsed.issues.get('RISK-1')).toEqual([{ key: 'OPS-1', summary: '' }]);
    expect([parsed.asked, parsed.failed]).toEqual([4, 1]);
  });

  it('is NO_SETUP before Credenza is set up', async () => {
    expect(await getRelatedWork({ findingId: '00000000-0000-8000-8000-000000000000' }, CLOUD)).toEqual({ outcome: 'NO_SETUP' });
  });
});

describe('the Related work tab', () => {
  it('says what it asked about, where each item was linked from, and why there is nothing to list', () => {
    expect(CAPTION).toMatch(/^From Teamwork Graph, as you can see it\./);
    const base = { outcome: 'READY' as const, pages: [], issues: [], people: [], partial: false };
    expect(startedLine({ ...base, started: { pages: ['A', 'B'], issues: ['RISK-1'] } })).toBe('Asked about 2 policy and decision pages and 1 ticket or follow-up issue you can see.');
    expect(startedLine({ ...base, started: { pages: [], issues: ['RISK-1', 'RISK-2'] } })).toBe('Asked about 2 tickets and follow-up issues you can see.');
    expect(fromWords(['RISK-1', 'RISK-2'])).toBe('RISK-1, RISK-2');
    expect(fromWords(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 more');
    expect(relatedNotReady({ outcome: 'SCOPES_PENDING' })).toMatch(/^A site admin needs to accept Credenza's Teamwork Graph permissions/);
    expect(relatedNotReady({ outcome: 'NOT_FOUND' })).toBe('There is no finding at this address.');
    expect(relatedNotReady({ ...base, started: { pages: [], issues: [] } })).toBeNull();
  });
});
