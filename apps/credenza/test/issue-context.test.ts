// The Credenza panel on a follow-up issue (docs/build-plan.md, stretch goal 1) on support/fake-book-db.ts:
// the 2024 against 2023 investigation saved from the generated book, and follow-ups as Credenza stores them.
// An issue Credenza created shows its investigation, the figures as saved and who approved it; any other key,
// or a key that isn't one, shows nothing from Credenza's tables. The key is the platform's context, never the
// payload or the issue's property, and no access or no setup is refused before any read. The status is the
// decision log's, as the investigation page shows it. The panel's words.
// The panel read on an issue made through the whole approve flow is in follow-ups.test.ts ("the issue's panel").

import { describe, expect, it, vi } from 'vitest';
import { changeStatus, DEFAULT_CONFIG, generatePortfolio, type ActionRow, type Statement } from '@credenza/core';
import { ACCESS_TEXT } from '../src/access/access';
import type { Access } from '../src/shared/access';
import type { IssueContextView } from '../src/shared/issue-context';
import { investigationPath, PANEL_TEXT, panelFacts } from '../src/frontend/issue-context-text';
import { parseRoute } from '../src/frontend/routing';
import { fakeBookDb } from './support/fake-book-db';

vi.mock('../src/setup/service', () => ({ isSetupReady: vi.fn(async () => true) }));
vi.mock('../src/db/forge-sql', () => ({ forgeSql: { read: vi.fn(), write: vi.fn() } }));
vi.mock('../src/access/service', () => ({ forgeAccess: vi.fn(async () => ({ state: 'OPEN', isAdmin: false })) }));

const { readIssueContext, issueKeyOf } = await import('../src/investigation/issue-context');
const { runSaveFinding, uuidFor } = await import('../src/investigation/findings');
type Deps = Parameters<typeof readIssueContext>[1];

const loans = [...generatePortfolio(DEFAULT_CONFIG)].map((l) => l.summary);

const action = (n: number, findingId: string, patch: Partial<ActionRow> = {}): ActionRow => ({
  action_id: `00000000-0000-8000-8000-00000000000${n}`,
  finding_id: findingId,
  title: `Follow-up ${n}`,
  description: 'Text',
  draft: 'EXCEPTIONS',
  owner_account_id: 'acc-owner',
  status: 'CREATED',
  jira_key: `LEO-39${n}`,
  proposed_by: 'acc-proposer',
  proposed_at: '2026-12-03 01:00:00',
  approved_by: 'acc-approver',
  approved_at: '2026-12-03 01:10:00',
  due_date: '2026-12-20',
  ...patch,
});

/** The book with the 2024 investigation saved, follow-up 5 created as LEO-395, and the panel's deps. */
async function setup(options: { ready?: boolean } = {}) {
  const db = fakeBookDb(DEFAULT_CONFIG, loans);
  const saved = await runSaveFinding({ target: '2024', baseline: '2023', monthsOnBook: 12 }, { runner: db.runner, log: () => undefined, now: () => 0, clock: () => new Date('2026-12-03T01:00:00Z') });
  if (saved.outcome !== 'SAVED') throw new Error(`expected SAVED, got ${saved.outcome}`);
  const findingId = saved.findingId;
  db.actions.set(action(5, findingId).action_id, action(5, findingId));
  db.reads.length = 0;
  const access = vi.fn(async (): Promise<Access> => ({ state: 'OPEN', isAdmin: false }));
  const setupReady = vi.fn(async () => options.ready ?? true);
  const lines: string[] = [];
  const deps: Deps = { runner: db.runner, access, setupReady, log: (l) => lines.push(l) };
  return { db, deps, access, setupReady, lines, findingId };
}

const linked = (v: IssueContextView) => {
  if (v.outcome !== 'LINKED') throw new Error(`expected LINKED, got ${v.outcome}`);
  return v;
};

describe("the follow-up issue's Credenza panel", () => {
  it('shows the investigation behind an issue Credenza created, its figures as saved and who approved it, writing nothing', async () => {
    const { db, deps, findingId } = await setup();
    db.writes.length = 0;
    const view = linked(await readIssueContext('LEO-395', deps));
    expect(view.finding).toMatchObject({ findingId, target: '2024', baseline: '2023', monthsOnBook: 12, status: 'OPEN' });
    expect(view.followUp).toEqual({ proposedBy: 'acc-proposer', proposedAt: '2026-12-03 01:00:00', approvedBy: 'acc-approver', approvedAt: '2026-12-03 01:10:00' });
    // The follow-up by the key, then the investigation as the page reads it (and whether a status change is owed).
    expect(db.reads[0]).toMatchObject({ query: expect.stringMatching(/FROM finding_action WHERE jira_key = \? AND status = 'CREATED' LIMIT 2$/), params: ['LEO-395'] });
    expect(db.reads[1]).toMatchObject({ query: expect.stringMatching(/FROM risk_finding WHERE finding_id = \?/), params: [findingId] });
    expect(db.reads.slice(2).every((r) => /FROM decision_event/.test(r.query))).toBe(true);
    expect(db.writes).toEqual([]);

    // The words: the segment the drill-down ended on, the figures exactly as the investigation saved them.
    const facts = panelFacts(view, 'Asia/Manila');
    expect(facts).toEqual({
      name: 'Channel: Web, Risk band: C, Income: Not verified',
      cohorts: '2024 against 2023, at 12 months',
      dataTo: 'The figures as saved, with data to October 2025.',
      figures: [
        { label: '2023, CDR at 12 months', value: '18.17%' },
        { label: '2024, CDR at 12 months', value: '27.75%' },
        { label: 'Change', value: '+9.58 points' },
      ],
      people: [
        { verb: 'Proposed by', accountId: 'acc-proposer', when: 'Dec 3, 2026, 9:00 AM' },
        { verb: 'Approved by', accountId: 'acc-approver', when: 'Dec 3, 2026, 9:10 AM' },
      ],
    });
  });

  it("shows nothing from Credenza's tables for an issue it didn't create, one not created yet, two with one key, or an investigation that's gone", async () => {
    const { db, deps, findingId, lines } = await setup();
    // An exception ticket, or any other issue.
    expect(await readIssueContext('LEO-82', deps)).toEqual({ outcome: 'NOT_LINKED' });
    // Approved, with a key written by hand, but never created by Credenza.
    db.actions.set(action(6, findingId).action_id, action(6, findingId, { status: 'APPROVED' }));
    expect(await readIssueContext('LEO-396', deps)).toEqual({ outcome: 'NOT_LINKED' });
    // Two created with one key: refused, not guessed between.
    db.actions.set(action(7, findingId).action_id, action(7, findingId, { jira_key: 'LEO-395' }));
    expect(await readIssueContext('LEO-395', deps)).toEqual({ outcome: 'NOT_LINKED' });
    db.actions.delete(action(7, findingId).action_id);
    expect((await readIssueContext('LEO-395', deps)).outcome).toBe('LINKED');
    // The investigation's row is gone.
    db.findings.delete(findingId);
    expect(await readIssueContext('LEO-395', deps)).toEqual({ outcome: 'NOT_LINKED' });
    expect(lines.some((l) => l.includes('was not found'))).toBe(true);
  });

  it("refuses a key that isn't one before asking Jira or reading a table", async () => {
    const { db, deps, access, setupReady } = await setup();
    const longest = `${'A'.repeat(26)}-12345`;
    for (const bad of [null, '', 'leo-395', 'LEO-395 ', "LEO-1' OR '1'='1", 'LEO-395; DROP TABLE finding_action', `A${longest}`]) {
      expect(await readIssueContext(bad, deps), String(bad)).toEqual({ outcome: 'NOT_LINKED' });
    }
    expect(access).not.toHaveBeenCalled();
    expect(setupReady).not.toHaveBeenCalled();
    expect(db.reads).toEqual([]);
    // 32 characters, the column's width, is still a key.
    expect(await readIssueContext(longest, deps)).toEqual({ outcome: 'NOT_LINKED' });
    expect(db.reads.map((r) => r.params)).toEqual([[longest]]);
  });

  it('says why it is closed to someone who may not open Credenza, before any read', async () => {
    const { db, deps, access, setupReady } = await setup();
    for (const state of ['DENIED', 'NO_PROJECT', 'UNCHECKED'] as const) {
      access.mockResolvedValueOnce({ state, isAdmin: false });
      expect(await readIssueContext('LEO-395', deps)).toEqual({ outcome: 'NO_ACCESS', state, message: ACCESS_TEXT[state] });
    }
    expect(setupReady).not.toHaveBeenCalled();
    expect(db.reads).toEqual([]);
  });

  it("shows the investigation's status as its decision log has it, finishing a change that stopped before the row followed", async () => {
    const { db, deps, findingId } = await setup();
    const stopping = {
      read: db.runner.read,
      write: async (st: Statement) => {
        if (st.query.startsWith('UPDATE risk_finding SET status')) throw new Error('The function timed out');
        return db.runner.write(st);
      },
    };
    const confirm = { findingId, to: 'CONFIRMED' as const, reason: 'UL-v3 raised the cap for band C web loans.', actorAccountId: 'manager-1', at: '2026-12-04 02:00:00' };
    await expect(changeStatus(stopping, confirm, uuidFor)).rejects.toThrow('timed out');
    expect(db.findings.get(findingId)).toMatchObject({ status: 'OPEN' });
    const view = linked(await readIssueContext('LEO-395', deps));
    expect(view.finding).toMatchObject({ status: 'CONFIRMED', statusChangedBy: 'manager-1' });
    expect(db.findings.get(findingId)).toMatchObject({ status: 'CONFIRMED' });
  });

  it('waits for setup before reading the tables', async () => {
    const { db, deps } = await setup({ ready: false });
    expect(await readIssueContext('LEO-395', deps)).toEqual({ outcome: 'NOT_READY' });
    expect(db.reads).toEqual([]);
  });

  it("takes the issue from the platform's context, never the payload", async () => {
    const { db } = await setup();
    const { forgeSql } = await import('../src/db/forge-sql');
    vi.mocked(forgeSql.read).mockImplementation(db.runner.read);
    const { issueContextHandler } = await import('../src/resolvers/issue-context');
    const call = (payload: unknown, context: unknown) => issueContextHandler({ call: { functionKey: 'getIssueContext', payload }, context: context as never });
    const view = (await call({ issueKey: 'LEO-82' }, { extension: { type: 'jira:issueContext', issue: { key: 'LEO-395', id: '10395' } } })) as IssueContextView;
    expect(view.outcome).toBe('LINKED');
    expect(await call({ issueKey: 'LEO-395' }, { extension: { issue: { key: 'LEO-82' } } })).toEqual({ outcome: 'NOT_LINKED' });
    expect(await call({ issueKey: 'LEO-395', extension: { issue: { key: 'LEO-395' } } }, {})).toEqual({ outcome: 'NOT_LINKED' });
    expect(issueKeyOf({ extension: { issue: { key: 'LEO-395' } } })).toBe('LEO-395');
    for (const context of [null, undefined, {}, { extension: null }, { extension: { issue: { key: 395 } } }]) expect(issueKeyOf(context)).toBeNull();
  });

  it("opens the investigation's Summary and its Analysis, and never says a segment caused anything", () => {
    const id = 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1';
    expect(investigationPath(id)).toBe(`/investigations/${id}`);
    expect(investigationPath(id, 'analysis')).toBe(`/investigations/${id}/analysis`);
    expect(parseRoute(investigationPath(id, 'analysis'))).toEqual({ section: 'investigations', findingId: id, part: 'analysis' });
    expect(parseRoute(investigationPath(id))).toEqual({ section: 'investigations', findingId: id, part: null });
    for (const text of Object.values(PANEL_TEXT)) expect(text).not.toMatch(/\bcaus/i);
    expect(PANEL_TEXT.open).toBe('Open the investigation');
  });
});
