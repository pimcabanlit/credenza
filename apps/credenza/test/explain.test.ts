// Explain a finding (Phase 3, task 5): the 2024 against 2023 finding (Web, band C, income not verified)
// lists the loans by policy from the book, the UL-v2 and UL-v3 pages the sample step wrote, and the
// tickets labelled with the segment's exception numbers; each search that can't run (no Confluence, a
// scope still pending, a failed call) says so and the rest still shows; the ids and keys found are added
// to the finding and never dropped. On support/fake-book-db.ts and support/fake-atlassian.ts.
import { describe, expect, it, vi } from 'vitest';
import { cohortsFor, DEFAULT_CONFIG, generatePortfolio, matchesFilter, observedMonths, parseFinding, type LoanSummary, type SegmentFilter } from '@credenza/core';
import { FakeAtlassian } from './support/fake-atlassian';
import { fakeBookDb } from './support/fake-book-db';

vi.mock('../src/setup/service', () => ({ isSetupReady: vi.fn(async () => false) }));
vi.mock('../src/db/forge-sql', () => ({ forgeSql: { read: vi.fn(), write: vi.fn() } }));

const { runExplain, explainFinding, searchedFor, searchedForDecisions, EXPLAIN_CONFLUENCE_SCOPES } = await import('../src/investigation/explain');
const { runSaveFinding } = await import('../src/investigation/findings');
const { addSampleStep } = await import('../src/sample/run');
const { blockedText, newestFirst, policyRows, ticketLines } = await import('../src/frontend/explain-text');
type ExplainDeps = Parameters<typeof runExplain>[1];

const config = DEFAULT_CONFIG;
const loans = [...generatePortfolio(config)].map((l) => l.summary);
const PICKS = { target: '2024', baseline: '2023', monthsOnBook: 12 };

/** The loans of a group in the segment observed for 12 months, as the engine counts them. */
function segmentLoans(group: string, segment: SegmentFilter): LoanSummary[] {
  const cohorts = new Set(cohortsFor(group));
  return loans.filter((l) => cohorts.has(l.origination.cohort) && matchesFilter(l.origination, segment) && observedMonths(l, config.asOfPeriod) >= 12);
}

/** A fresh book database with the finding saved, a fake site, and the Explain step's deps over them. */
async function setup(options: { sample?: boolean; confluence?: boolean; scopes?: (s: readonly string[]) => boolean } = {}) {
  const db = fakeBookDb(config, loans);
  const atl = new FakeAtlassian();
  const lines: string[] = [];
  let at = Date.parse('2026-11-30T07:50:12Z');
  const saved = await runSaveFinding(PICKS, { runner: db.runner, log: () => undefined, now: () => 0, clock: () => new Date((at += 1000)) });
  if (saved.outcome !== 'SAVED') throw new Error(`expected SAVED, got ${saved.outcome}`);
  const finding = parseFinding(db.findings.get(saved.findingId)!);

  if (options.sample ?? true) {
    // The admin's sample step on the same site: the policy pages in POL, the tickets in RISK.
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
  atl.calls = [];
  db.writes.length = 0;
  const deps: ExplainDeps = {
    runner: db.runner,
    atl,
    confluenceInstalled: () => options.confluence ?? true,
    hasScopes: options.scopes ?? (() => true),
    log: (l) => lines.push(l),
    now: () => 0,
  };
  return { db, atl, deps, lines, finding };
}

const ready = <T extends { outcome: string }>(v: T) => {
  if (v.outcome !== 'READY') throw new Error(`expected READY, got ${v.outcome}`);
  return v as Extract<T, { outcome: 'READY' }>;
};

describe('explaining a finding', () => {
  it('lists the loans by policy, the UL-v2 and UL-v3 pages, and the tickets of its exception numbers, and stores the links', async () => {
    const { db, atl, deps, lines, finding } = await setup();
    const view = ready(await runExplain({ findingId: finding.findingId }, deps));

    // The loans by policy, each group's as the engine counts them.
    for (const [i, group] of ['2024', '2023'].entries()) {
      const want = new Map<string, { loans: number; exceptions: number }>();
      for (const l of segmentLoans(group, finding.segment)) {
        const p = want.get(l.origination.policyVersion) ?? { loans: 0, exceptions: 0 };
        p.loans += 1;
        if (l.origination.exceptionRef !== null) p.exceptions += 1;
        want.set(l.origination.policyVersion, p);
      }
      expect(view.policies[i]!.group).toBe(group);
      expect(view.policies[i]!.versions).toEqual([...want.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([policyVersion, p]) => ({ policyVersion, ...p })));
    }
    expect(view.policies[0]!.versions.map((v) => v.policyVersion)).toEqual(['UL-v2', 'UL-v3']);
    expect(view.policies[1]!.versions.map((v) => v.policyVersion)).toEqual(['UL-v2']);

    // The pages, one per version, found by their title anywhere on the site.
    if (view.pages.state !== 'READY') throw new Error(view.pages.state);
    expect(view.pages.versions.map((v) => [v.policyVersion, v.pages.map((p) => [p.title, p.space])])).toEqual([
      ['UL-v2', [['Underwriting policy UL-v2', 'Credit policy']]],
      ['UL-v3', [['Underwriting policy UL-v3', 'Credit policy']]],
    ]);
    const ulV3 = view.pages.versions[1]!.pages[0]!;
    expect(ulV3.href).toBe(`/wiki/pages/viewpage.action?pageId=${ulV3.id}`);

    // The past decisions (Phase 5, task 4): the committee's page for each version, from the same search, and
    // never under Policies.
    if (view.decisions.state !== 'READY') throw new Error(view.decisions.state);
    expect(view.decisions.versions.map((v) => [v.policyVersion, v.pages.map((p) => [p.title, p.space])])).toEqual([
      ['UL-v2', [['Credit committee decision: UL-v2', 'Credit policy']]],
      ['UL-v3', [['Credit committee decision: UL-v3', 'Credit policy']]],
    ]);
    expect(view.decisions.versions[1]!.searchedFor).toBe('Pages titled "Credit committee decision: UL-v3", or with "UL-v3" and "decision" in the title');
    expect(newestFirst(view.decisions.versions).map((v) => v.policyVersion)).toEqual(['UL-v3', 'UL-v2']);
    expect(view.decisions.versions[1]!.pages[0]!.id).not.toBe(ulV3.id);

    // The tickets: one per exception number on 2024's loans in the segment, 11 on the default book.
    const refs = segmentLoans('2024', finding.segment)
      .map((l) => l.origination.exceptionRef)
      .filter((r): r is string => r !== null)
      .sort();
    expect(refs).toHaveLength(11);
    if (view.tickets.state !== 'READY') throw new Error(view.tickets.state);
    expect(view.tickets.refs).toEqual(refs);
    expect(view.tickets.tickets).toHaveLength(11);
    for (const t of view.tickets.tickets) {
      expect(t.summary).toMatch(/^CRX-\d{2}Q[1-4]-\d{7}: debt-to-income exception for loan C\d{2}Q[1-4]\d{7}$/);
      expect(t.href).toBe(`/browse/${t.key}`);
      expect(refs).toContain(t.summary.slice(0, 16));
    }

    // Four searches in Confluence (policies and decisions for each version) and one in Jira, nothing written to either.
    expect(atl.calls.filter((c) => c.product === 'confluence').map((c) => c.method)).toEqual(['GET', 'GET', 'GET', 'GET']);
    expect(atl.writes()).toEqual([]);

    // The links on the finding, in one UPDATE; a second look writes nothing.
    const linked = parseFinding(db.findings.get(finding.findingId)!);
    // The policy pages and the decision pages.
    expect(linked.confluencePageIds).toHaveLength(4);
    expect(linked.jiraIssueKeys).toEqual([...view.tickets.tickets.map((t) => t.key)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })));
    expect(linked.current).toBe(finding.current);
    expect(db.writes).toHaveLength(1);
    await runExplain({ findingId: finding.findingId }, deps);
    expect(db.writes).toHaveLength(1);
    expect(lines[0]).toBe(`Finding ${finding.findingId}: versions UL-v2, UL-v3, pages 2, past decisions 2, tickets 11 of 11, in 0 ms`);
  });

  it("tells a lender's own decision record from its policy pages by the title, the sample's page first", async () => {
    const { atl, deps, finding } = await setup();
    const spaceId = atl.pages[0]!.spaceId;
    atl.pages.push(
      { id: '30001', spaceId, title: 'Board decisions on UL-v3, 2024', body: '', indexed: true },
      { id: '30002', spaceId, title: 'UL-v3 rollout notes', body: '', indexed: true },
      { id: '30003', spaceId, title: 'Credit decision policy UL-v3', body: '', indexed: true },
    );
    atl.calls = [];
    const view = ready(await runExplain({ findingId: finding.findingId }, deps));
    if (view.pages.state !== 'READY' || view.decisions.state !== 'READY') throw new Error('expected both READY');
    // A policy about decisions stays a policy.
    expect(view.pages.versions[1]!.pages.map((p) => p.title)).toEqual(['Underwriting policy UL-v3', 'Credit decision policy UL-v3', 'UL-v3 rollout notes']);
    expect(view.decisions.versions[1]!.pages.map((p) => p.title)).toEqual(['Credit committee decision: UL-v3', 'Board decisions on UL-v3, 2024']);
    // Two searches per version, policies and decisions, so neither crowds the other out.
    expect(atl.calls.filter((c) => c.product === 'confluence')).toHaveLength(4);
  });

  it('says what it searched for when nothing is on the site, and stores nothing', async () => {
    const { db, deps, finding } = await setup({ sample: false });
    const view = ready(await runExplain({ findingId: finding.findingId }, deps));
    if (view.pages.state !== 'READY' || view.tickets.state !== 'READY') throw new Error('expected both READY');
    expect(view.pages.versions).toEqual([
      { policyVersion: 'UL-v2', searchedFor: searchedFor('UL-v2'), pages: [] },
      { policyVersion: 'UL-v3', searchedFor: searchedFor('UL-v3'), pages: [] },
    ]);
    expect(view.decisions).toEqual({
      state: 'READY',
      versions: [
        { policyVersion: 'UL-v2', searchedFor: searchedForDecisions('UL-v2'), pages: [] },
        { policyVersion: 'UL-v3', searchedFor: searchedForDecisions('UL-v3'), pages: [] },
      ],
    });
    expect(searchedFor('UL-v3')).toBe('Pages titled "Underwriting policy UL-v3", or with "UL-v3" in the title');
    expect(view.tickets.tickets).toEqual([]);
    expect(ticketLines(view.tickets, '2024')).toEqual(['Credenza looked for tickets labelled with the 11 exception numbers on 2024\'s loans in this segment and found none you can see.']);
    expect(db.writes).toEqual([]);
  });

  it('says when Confluence is not connected, searches Jira all the same, and keeps the page links already stored', async () => {
    const first = await setup();
    await runExplain({ findingId: first.finding.findingId }, first.deps);
    const stored = parseFinding(first.db.findings.get(first.finding.findingId)!).confluencePageIds;
    expect(stored).toHaveLength(4);

    first.atl.calls = [];
    const view = ready(await runExplain({ findingId: first.finding.findingId }, { ...first.deps, confluenceInstalled: () => false }));
    expect(view.pages).toEqual({ state: 'NOT_CONNECTED' });
    expect(view.decisions).toEqual({ state: 'NOT_CONNECTED' });
    expect(blockedText(view.decisions as never, 'decisions')).toBe("Credenza isn't connected to Confluence on this site, so it can't look for the past decisions.");
    expect(view.tickets.state).toBe('READY');
    expect(first.atl.calls.filter((c) => c.product === 'confluence')).toEqual([]);
    expect(parseFinding(first.db.findings.get(first.finding.findingId)!).confluencePageIds).toEqual(stored);
    expect(blockedText(view.pages as never, 'pages')).toBe("Credenza isn't connected to Confluence on this site, so it can't look for the policy pages.");
  });

  it('says when a scope is still pending an upgrade, for each product on its own', async () => {
    const { deps, finding } = await setup({ scopes: (s) => !s.includes(EXPLAIN_CONFLUENCE_SCOPES[0]) });
    const view = ready(await runExplain({ findingId: finding.findingId }, deps));
    expect(view.pages).toEqual({ state: 'SCOPES_PENDING' });
    expect(view.tickets.state).toBe('READY');
    expect(blockedText({ state: 'SCOPES_PENDING' }, 'pages')).toBe("Credenza's latest version needs permission to search Confluence. A site admin allows it by upgrading the app, then the policy pages show here.");

    const jiraPending = ready(await runExplain({ findingId: finding.findingId }, { ...deps, hasScopes: (s) => !s.includes('read:jira-work') }));
    expect(jiraPending.tickets).toEqual({ state: 'SCOPES_PENDING' });
    expect(jiraPending.pages.state).toBe('READY');
  });

  it('says in plain words when a search fails, logs it, and still shows the rest', async () => {
    const { atl, deps, lines, finding } = await setup();
    atl.failNext = { path: '/wiki/rest/api/search', status: 500 };
    const view = ready(await runExplain({ findingId: finding.findingId }, deps));
    expect(view.pages).toEqual({ state: 'FAILED', message: 'Confluence refused to search Confluence for the policy pages and past decisions: Something went wrong' });
    expect(view.decisions).toEqual(view.pages);
    expect(view.tickets.state).toBe('READY');
    expect(view.policies[0]!.versions.length).toBeGreaterThan(0);
    expect(lines.join('\n')).toContain('Could not search Confluence');

    atl.failNext = { path: '/rest/api/3/search/jql', status: 403 };
    const jiraFailed = ready(await runExplain({ findingId: finding.findingId }, deps));
    expect(jiraFailed.tickets).toEqual({ state: 'FAILED', message: 'Jira did not allow Credenza to search Jira for the exception tickets. You may not have the permission it needs.' });
    expect(jiraFailed.pages.state).toBe('READY');
  });

  it('passes a consent error on, so the platform can ask the viewer to allow access', async () => {
    const { atl, deps, finding } = await setup();
    const consent = Object.assign(new Error('Authentication required'), { name: 'NeedsAuthenticationError' });
    atl.confluence = async () => {
      throw consent;
    };
    await expect(runExplain({ findingId: finding.findingId }, deps)).rejects.toBe(consent);
  });

  it('refuses an unknown finding, and reads nothing by policy while no book is loaded', async () => {
    const { db, deps, finding } = await setup({ sample: false });
    expect(await runExplain({ findingId: 'not-an-id' }, deps)).toEqual({ outcome: 'NOT_FOUND' });
    expect(await runExplain({ findingId: '00000000-0000-8000-8000-000000000000' }, deps)).toEqual({ outcome: 'NOT_FOUND' });
    expect(await runExplain(null, deps)).toEqual({ outcome: 'NOT_FOUND' });
    db.reload({ config, loans }, '2026-11-30 09:00:00', 'RUNNING');
    expect(await runExplain({ findingId: finding.findingId }, deps)).toEqual({ outcome: 'NO_BOOK' });
    expect(await explainFinding({ findingId: finding.findingId })).toEqual({ outcome: 'NO_SETUP' });
  });
});

describe("the Explain tabs' words", () => {
  it('lays out the loans by policy, baseline then target, with 0 where a group has none', () => {
    expect(
      policyRows([
        { group: '2024', versions: [{ policyVersion: 'UL-v2', loans: 40, exceptions: 1 }, { policyVersion: 'UL-v3', loans: 1627, exceptions: 10 }] },
        { group: '2023', versions: [{ policyVersion: 'UL-v2', loans: 169, exceptions: 2 }] },
      ]),
    ).toEqual([
      { policyVersion: 'UL-v2', baselineLoans: '169', baselineExceptions: '2', targetLoans: '40', targetExceptions: '1' },
      { policyVersion: 'UL-v3', baselineLoans: '0', baselineExceptions: '0', targetLoans: '1,627', targetExceptions: '10' },
    ]);
  });

  it('says what the ticket search found, the first 50, old numbers, and a segment with no exception', () => {
    const t = (n: number, more = false, old = 0, found = n) => ({
      state: 'READY' as const,
      refs: Array.from({ length: n }, (_, i) => `CRX-24Q1-${String(i).padStart(7, '0')}`),
      more,
      old,
      tickets: Array.from({ length: found }, (_, i) => ({ key: `RISK-${i + 1}`, summary: '', status: null, href: '' })),
    });
    expect(ticketLines(t(11), '2024')).toEqual(["11 tickets are labelled with the 11 exception numbers on 2024's loans in this segment."]);
    expect(ticketLines(t(1), '2024')).toEqual(["1 ticket is labelled with the 1 exception number on 2024's loans in this segment."]);
    expect(ticketLines(t(50, true, 0, 48), '2024')).toEqual(["48 tickets are labelled with the 50 exception numbers on 2024's loans in this segment (the first 50)."]);
    expect(ticketLines(t(0), '2024')).toEqual(['No loan of 2024 in this segment was booked with an exception.']);
    expect(ticketLines(t(0, false, 3), '2024')).toEqual([
      '3 exception numbers are from a book loaded by an earlier version of Credenza, which no ticket carries. Load the book again to search for them.',
    ]);
    expect(blockedText({ state: 'FAILED', message: 'Jira refused.' }, 'tickets')).toBe('Jira refused.');
  });
});
