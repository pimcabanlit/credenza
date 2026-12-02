// The investigation's status, owner and decision log (Phase 5, task 1) on support/fake-book-db.ts and
// support/fake-atlassian.ts: who opened a finding, from the context only; one event for each follow-up
// proposed, approved, rejected and created, none added by a second click or a rerun, and a failed event
// never undoing the follow-up's change; a status changed only by someone who can create issues in the
// follow-up project, with a reason, the event holding what the investigation held; and the activity read
// back, with follow-ups decided before the log existed read from their own rows; and Decision history
// (Phase 6, task 6): the 2024 investigation's whole story in order with who and when, the same as its Activity,
// for it alone and across investigations, and the agent's get-decision-history, which writes nothing.
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, generatePortfolio, parseEvent, parseFinding, type Statement } from '@credenza/core';
import type { FollowUpProject, FollowUpsView } from '../src/shared/follow-ups';
import { FakeAtlassian } from './support/fake-atlassian';
import { fakeBookDb } from './support/fake-book-db';

vi.mock('../src/setup/service', () => ({ isSetupReady: vi.fn(async () => false) }));
vi.mock('../src/db/forge-sql', () => ({ forgeSql: { read: vi.fn(), write: vi.fn() } }));

const { runPropose, runApprove, runReject, runCreateIssue, readFollowUps, SCOPES_PENDING } = await import('../src/investigation/follow-ups');
const { runChangeStatus, runChangeOwner, readActivity, getActivity, changeInvestigationStatus, changeInvestigationOwner } = await import('../src/investigation/decisions');
const { runExplain } = await import('../src/investigation/explain');
const { readDecisionHistory, getDecisionHistory } = await import('../src/investigation/history');
const { getDecisionHistory: agentHistory } = await import('../src/rovo/history');
const { runSaveFinding } = await import('../src/investigation/findings');
const { explainCdrChange } = await import('../src/rovo/actions');
const { addSampleStep } = await import('../src/sample/run');
type FollowUpsDeps = Parameters<typeof runPropose>[2];
type DecisionDeps = Parameters<typeof runChangeStatus>[2];

const config = DEFAULT_CONFIG;
const loans = [...generatePortfolio(config)].map((l) => l.summary);
const PICKS = { target: '2024', baseline: '2023', monthsOnBook: 12 };
const STEP_ID = '00000000-0000-4000-8000-000000000007';

const RISK_TASK: FollowUpProject = {
  projectId: '10000',
  projectKey: 'RISK',
  projectName: 'Credit risk',
  issueTypeId: '10001',
  issueTypeName: 'Task',
  savedBy: 'admin-1',
  savedAt: '2026-12-02T01:14:00.000Z',
};

/** A book with the finding saved by user-1 and explained (so its pages and tickets are stored), and the deps. */
async function setup(options: { explained?: boolean } = {}) {
  const db = fakeBookDb(config, loans);
  const atl = new FakeAtlassian();
  const lines: string[] = [];
  let at = Date.parse('2026-12-02T01:20:00Z');
  const findingDeps = { runner: db.runner, log: () => undefined, now: () => 0, clock: () => new Date((at += 1000)) };
  const saved = await runSaveFinding(PICKS, findingDeps, 'user-1');
  if (saved.outcome !== 'SAVED') throw new Error(`expected SAVED, got ${saved.outcome}`);

  if (options.explained ?? true) {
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
    await runExplain({ findingId: saved.findingId }, { runner: db.runner, atl, confluenceInstalled: () => true, hasScopes: () => true, log: () => undefined, now: () => 0 });
  }
  const sampleIssues = atl.issues.length;
  atl.calls = [];
  db.writes.length = 0;

  const deps: FollowUpsDeps & DecisionDeps = {
    runner: db.runner,
    atl,
    readProject: async () => RISK_TASK,
    isAdmin: async () => false,
    hasScopes: () => true,
    now: () => new Date((at += 1000)),
    log: (l) => lines.push(l),
  };
  const finding = () => parseFinding(db.findings.get(saved.findingId)!);
  const events = () => [...db.events.values()].map(parseEvent);
  return { db, atl, deps, lines, findingId: saved.findingId, finding, events, findingDeps, followUps: () => atl.issues.slice(sampleIssues) };
}

const ready = (v: FollowUpsView) => {
  if (v.outcome !== 'READY') throw new Error(`expected READY, got ${v.outcome}`);
  return v;
};

async function proposeAll(deps: FollowUpsDeps, findingId: string) {
  const view = ready(await readFollowUps({ findingId }, deps));
  const result = await runPropose({ findingId, drafts: view.drafts }, 'user-1', deps);
  expect(result).toMatchObject({ ok: true });
  return ready(result.view).actions;
}

const eventWrites = (writes: Statement[]) => writes.filter((s) => s.query.includes('decision_event'));

describe('who opened an investigation', () => {
  it('is the account the platform gives, kept from the first save, and a new finding is OPEN with no owner', async () => {
    const { db, finding, findingDeps, findingId } = await setup({ explained: false });
    expect(finding()).toMatchObject({ createdBy: 'user-1', status: 'OPEN', ownerAccountId: null, statusChangedBy: null, statusChangedAt: null, eventSeq: 0 });
    // Saved again by someone else, and with an account forged in the payload: the first save stands.
    expect(await runSaveFinding({ ...PICKS, accountId: 'forged', createdBy: 'forged' }, findingDeps, 'user-2')).toMatchObject({ outcome: 'SAVED', findingId, alreadySaved: true });
    expect(finding().createdBy).toBe('user-1');
    expect(db.findings.size).toBe(1);
    expect(db.events.size).toBe(0);
  });

  it('is the person who asked the agent, when the agent saves it', async () => {
    const db = fakeBookDb(config, loans);
    const deps = { runner: db.runner, log: () => undefined, now: () => 0, clock: () => new Date('2026-12-02T02:00:00Z'), linkBase: async () => ({ site: null, page: null }) } as unknown as Parameters<typeof explainCdrChange>[0];
    const { outcome } = await explainCdrChange(deps, { target: '2024', baseline: '2023' }, 'user-7');
    expect(outcome).toBe('FOUND_SAVED');
    expect([...db.findings.values()].map((f) => f.created_by)).toEqual(['user-7']);
  });
});

describe("a follow-up's events", () => {
  it('are one for each change: three proposed, two approved and created, one rejected, and nothing more on a rerun', async () => {
    const { db, deps, findingId, events, finding } = await setup();
    const [limit, income, exceptions] = await proposeAll(deps, findingId);
    expect(events().map((e) => [e.kind, e.to, e.from, e.actorAccountId, e.seq])).toEqual(Array.from({ length: 3 }, () => ['FOLLOW_UP', 'PROPOSED', null, 'user-1', null]));

    expect((await runApprove({ actionId: limit!.actionId, title: limit!.title, description: limit!.description }, 'approver-1', deps)).ok).toBe(true);
    expect((await runApprove({ actionId: income!.actionId, title: income!.title, description: income!.description }, 'approver-1', deps)).ok).toBe(true);
    expect((await runReject({ actionId: exceptions!.actionId }, 'approver-2', deps)).ok).toBe(true);

    const byAction = (id: string) => events().filter((e) => e.actionId === id).map((e) => [e.from, e.to, e.actorAccountId]);
    expect(byAction(limit!.actionId)).toEqual([[null, 'PROPOSED', 'user-1'], ['PROPOSED', 'APPROVED', 'approver-1'], ['APPROVED', 'CREATED', 'approver-1']]);
    expect(byAction(income!.actionId)).toEqual([[null, 'PROPOSED', 'user-1'], ['PROPOSED', 'APPROVED', 'approver-1'], ['APPROVED', 'CREATED', 'approver-1']]);
    expect(byAction(exceptions!.actionId)).toEqual([[null, 'PROPOSED', 'user-1'], ['PROPOSED', 'REJECTED', 'approver-2']]);
    expect(db.events.size).toBe(8);

    // Each event's time is its row's, and it holds the finding's links and the follow-up as it then was.
    const approved = events().find((e) => e.actionId === limit!.actionId && e.to === 'APPROVED')!;
    expect(approved.createdAt).toBe(db.actions.get(limit!.actionId)!.approved_at);
    const created = events().find((e) => e.actionId === limit!.actionId && e.to === 'CREATED')!;
    expect(created.evidence).toEqual({ pages: finding().confluencePageIds, issues: finding().jiraIssueKeys, followUps: [{ actionId: limit!.actionId, status: 'CREATED', jiraKey: 'RISK-340' }], explanationStepId: null });
    expect(finding().jiraIssueKeys.length).toBeGreaterThan(0);

    // Everything run again: refused, and not one more event. No statement touched an event already there.
    for (const a of [limit!, income!, exceptions!]) {
      await runApprove({ actionId: a.actionId, title: 'x', description: 'y' }, 'approver-3', deps);
      await runReject({ actionId: a.actionId }, 'approver-3', deps);
      await runCreateIssue({ actionId: a.actionId }, 'approver-3', deps);
    }
    await runPropose({ findingId, drafts: [{ draft: limit!.draft, title: 'Again', description: 'Again' }] }, 'user-2', deps);
    expect(db.events.size).toBe(8);
    expect(eventWrites(db.writes)).toHaveLength(8);
    expect(eventWrites(db.writes).every((s) => s.query.startsWith('INSERT INTO decision_event'))).toBe(true);
    // A follow-up's event takes no number of the investigation's.
    expect(finding().eventSeq).toBe(0);
  });

  it('are one when two decisions are made at once', async () => {
    const { db, deps, findingId, events } = await setup();
    const [a] = await proposeAll(deps, findingId);
    const racing: FollowUpsDeps = {
      ...deps,
      runner: {
        read: db.runner.read,
        write: async (s) => {
          if (s.query.includes("status = 'REJECTED'")) await runApprove({ actionId: a!.actionId, title: a!.title, description: a!.description }, 'approver-1', deps);
          return db.runner.write(s);
        },
      },
    };
    expect((await runReject({ actionId: a!.actionId }, 'approver-2', racing)).ok).toBe(false);
    expect(events().filter((e) => e.actionId === a!.actionId).map((e) => [e.to, e.actorAccountId])).toEqual([['PROPOSED', 'user-1'], ['APPROVED', 'approver-1'], ['CREATED', 'approver-1']]);
  });

  it('never undo the change when the log cannot be written: it is said in the log line, and read from the row', async () => {
    const { db, deps, findingId, lines, followUps } = await setup();
    const failing: FollowUpsDeps = {
      ...deps,
      runner: {
        read: db.runner.read,
        write: async (s) => {
          if (s.query.includes('decision_event')) throw new Error('Forge SQL is busy');
          return db.runner.write(s);
        },
      },
    };
    const view = ready(await readFollowUps({ findingId }, failing));
    const proposed = await runPropose({ findingId, drafts: view.drafts.slice(0, 1) }, 'user-1', failing);
    expect(proposed.ok).toBe(true);
    const [a] = ready(proposed.view).actions;
    expect(await runApprove({ actionId: a!.actionId, title: a!.title, description: a!.description }, 'approver-1', failing)).toMatchObject({ ok: true, message: null });
    expect(db.actions.get(a!.actionId)).toMatchObject({ status: 'CREATED', jira_key: 'RISK-340' });
    expect(followUps()).toHaveLength(1);
    expect(db.events.size).toBe(0);
    expect(lines.filter((l) => l.includes('event was not written'))).toEqual([
      `Follow-up ${a!.actionId}: its PROPOSED event was not written: Error: Forge SQL is busy`,
      `Follow-up ${a!.actionId}: its APPROVED event was not written: Error: Forge SQL is busy`,
      `Follow-up ${a!.actionId}: its CREATED event was not written: Error: Forge SQL is busy`,
    ]);
    const activity = await readActivity({ findingId }, deps);
    if (activity.outcome !== 'READY') throw new Error('expected READY');
    expect(activity.lines.map((l) => [l.kind, l.to, l.actorAccountId, l.logged])).toEqual([
      ['OPENED', 'OPEN', 'user-1', false],
      ['FOLLOW_UP', 'PROPOSED', 'user-1', false],
      ['FOLLOW_UP', 'APPROVED', 'approver-1', false],
      ['FOLLOW_UP', 'CREATED', 'approver-1', false],
    ]);
  });
});

describe("changing an investigation's status", () => {
  const confirm = (findingId: string, over: object = {}) => ({ findingId, to: 'CONFIRMED', reason: '  UL-v3 raised the cap for band C web loans.\r\n\r\n\r\nThe exceptions agree. ', ...over });

  it('confirms it once, with who, when, the reason and what it held, and shows it in the activity', async () => {
    const { db, deps, findingId, finding, events, lines } = await setup();
    const [limit, , exceptions] = await proposeAll(deps, findingId);
    await runApprove({ actionId: limit!.actionId, title: limit!.title, description: limit!.description }, 'approver-1', deps);
    await runReject({ actionId: exceptions!.actionId }, 'approver-1', deps);
    db.steps.push({ step_id: STEP_ID, account_id: 'user-1', action_key: 'save-explanation', finding_id: findingId, outcome: 'SAVED', figures_json: '[]', numbers_json: '[]', explanation: 'The rise is in band C.', created_at: '2026-12-02 01:25:00' });
    const before = db.events.size;

    // The page sends the finding, the status and the reason; an actor, a time and evidence sent with them are ignored.
    const result = await runChangeStatus({ ...confirm(findingId), actorAccountId: 'forged', at: '2020-01-01 00:00:00', evidence: { pages: ['1'] }, from: 'CLOSED' }, 'manager-1', deps);
    expect(result).toMatchObject({ ok: true, message: null, investigation: { status: 'CONFIRMED', next: ['CLOSED', 'OPEN'], statusChangedBy: 'manager-1', openedBy: 'user-1', ownerAccountId: null } });
    const f = finding();
    expect(f).toMatchObject({ status: 'CONFIRMED', statusChangedBy: 'manager-1', eventSeq: 1 });
    expect(result.investigation!.statusChangedAt).toBe(f.statusChangedAt);
    expect(db.events.size).toBe(before + 1);
    const event = events().find((e) => e.kind === 'STATUS')!;
    expect(event).toMatchObject({ seq: 0, from: 'OPEN', to: 'CONFIRMED', actorAccountId: 'manager-1', actionId: null, createdAt: f.statusChangedAt, reason: 'UL-v3 raised the cap for band C web loans.\n\nThe exceptions agree.' });
    expect(event.evidence.pages).toEqual(f.confluencePageIds);
    expect(event.evidence.issues).toEqual(f.jiraIssueKeys);
    expect(event.evidence.pages.length).toBeGreaterThan(0);
    expect(event.evidence.explanationStepId).toBe(STEP_ID);
    expect(event.evidence.followUps.map((x) => [x.status, x.jiraKey])).toEqual([['CREATED', 'RISK-340'], ['PROPOSED', null], ['REJECTED', null]]);
    // Jira was asked whether this person may, as them.
    expect(deps.atl instanceof FakeAtlassian && deps.atl.calls.some((c) => c.path === '/rest/api/3/mypermissions?projectId=10000&permissions=CREATE_ISSUES')).toBe(true);
    expect(lines.at(-1)).toBe(`Investigation ${findingId}: OPEN to CONFIRMED, event 0`);

    const activity = await readActivity({ findingId }, deps);
    if (activity.outcome !== 'READY') throw new Error('expected READY');
    expect(activity.investigation.status).toBe('CONFIRMED');
    expect(activity.more).toBe(false);
    const last = activity.lines.at(-1)!;
    expect(last).toMatchObject({ kind: 'STATUS', from: 'OPEN', to: 'CONFIRMED', actorAccountId: 'manager-1', at: f.statusChangedAt, reason: 'UL-v3 raised the cap for band C web loans.\n\nThe exceptions agree.', logged: true, followUp: null });
    expect(last.evidence).toEqual(event.evidence);
    expect(activity.lines.map((l) => l.kind)).toEqual(['OPENED', 'FOLLOW_UP', 'FOLLOW_UP', 'FOLLOW_UP', 'FOLLOW_UP', 'FOLLOW_UP', 'FOLLOW_UP', 'STATUS']);
    expect(activity.lines.find((l) => l.to === 'CREATED')!.followUp).toEqual({ actionId: limit!.actionId, title: limit!.title, jiraKey: 'RISK-340' });

    // Confirmed twice is refused, and writes nothing.
    expect(await runChangeStatus(confirm(findingId), 'manager-2', deps)).toMatchObject({ ok: false, message: "This investigation is confirmed, so it can't be changed that way. It is shown as it is now.", investigation: { status: 'CONFIRMED', statusChangedBy: 'manager-1' } });
    expect(db.events.size).toBe(before + 1);
    // Closed, then reopened: each with its reason, numbered in turn.
    expect((await runChangeStatus(confirm(findingId, { to: 'CLOSED', reason: 'Both issues are done.' }), 'manager-1', deps)).ok).toBe(true);
    expect((await runChangeStatus(confirm(findingId, { to: 'OPEN', reason: 'New months of data.' }), 'manager-2', deps)).investigation).toMatchObject({ status: 'OPEN', next: ['CONFIRMED', 'DISMISSED'], statusChangedBy: 'manager-2' });
    expect(events().filter((e) => e.kind === 'STATUS').map((e) => [e.seq, e.from, e.to])).toEqual([[0, 'OPEN', 'CONFIRMED'], [1, 'CONFIRMED', 'CLOSED'], [2, 'CLOSED', 'OPEN']]);
    expect(finding().eventSeq).toBe(3);
  });

  it('refuses anyone who cannot create issues in the follow-up project, and writes nothing', async () => {
    const { db, atl, deps, findingId, finding } = await setup({ explained: false });
    const refused = async (d: DecisionDeps, account: string | null = 'user-1') => (await runChangeStatus(confirm(findingId), account, d)).message;
    atl.cannotCreate.add('10000');
    expect(await refused(deps)).toBe("You can't create issues in Credit risk, so you can't change an investigation. A Jira admin can give you the Create issues permission there.");
    expect((await runChangeOwner({ findingId, take: true }, 'user-1', deps)).ok).toBe(false);
    atl.cannotCreate.clear();
    expect(await refused({ ...deps, readProject: async () => null })).toBe('Changing an investigation needs a follow-up project. A Jira admin picks it in Credenza admin.');
    expect(await refused({ ...deps, hasScopes: () => false })).toBe(SCOPES_PENDING);
    expect(await refused({ ...deps, readProject: async () => ({ ...RISK_TASK, projectId: '99999' }) })).toContain('Jira could not find the follow-up project');
    atl.failNext = { path: '/project/RISK', status: 503, body: { errorMessages: ['Jira is busy'] } };
    expect(await refused(deps)).toBe('Jira refused to check the follow-up project: Jira is busy');
    expect(await refused(deps, null)).toBe('Credenza could not tell who you are. Reload the page and try again.');
    expect(db.writes).toEqual([]);
    expect(finding()).toMatchObject({ status: 'OPEN', eventSeq: 0 });
  });

  it('refuses what it cannot read, a missing or too long reason, and a status it cannot move to', async () => {
    const { db, deps, findingId } = await setup({ explained: false });
    for (const payload of [null, 'x', {}, { findingId: 'nope' }, { findingId: '00000000-0000-8000-8000-000000000000', to: 'CONFIRMED', reason: 'r' }]) {
      expect(await runChangeStatus(payload, 'manager-1', deps)).toEqual({ ok: false, message: 'There is no such investigation. Reload the page to see the investigations as they are.', investigation: null });
    }
    const message = async (over: object) => (await runChangeStatus(confirm(findingId, over), 'manager-1', deps)).message;
    expect(await message({ reason: '' })).toBe('Write a reason for this decision.');
    expect(await message({ reason: undefined })).toBe('Write a reason for this decision.');
    expect(await message({ reason: ['r'] })).toBe('Write a reason for this decision.');
    expect(await message({ reason: 'x'.repeat(2001) })).toBe('Keep the reason to 2,000 characters.');
    for (const to of ['CLOSED', 'OPEN', 'DONE', undefined, "CONFIRMED'; DROP TABLE decision_event; --"]) {
      expect(await message({ to })).toBe("This investigation is open, so it can't be changed that way. It is shown as it is now.");
    }
    expect(db.writes).toEqual([]);
    // A reason is a person's text: stored as written (tidied), through a bound parameter.
    const text = `<script>alert(1)</script> '; DROP TABLE risk_finding; --`;
    expect((await runChangeStatus(confirm(findingId, { to: 'DISMISSED', reason: text }), 'manager-1', deps)).ok).toBe(true);
    const insert = db.writes.find((s) => s.query.startsWith('INSERT INTO decision_event'))!;
    expect(insert.query).not.toContain('script');
    expect(insert.params).toContain(text);
  });

  it('tells the second of two people deciding at once that someone else was first', async () => {
    const { db, deps, findingId, finding, events } = await setup({ explained: false });
    let first: unknown;
    const racing: DecisionDeps = {
      ...deps,
      runner: {
        read: db.runner.read,
        write: async (s) => {
          if (s.query.startsWith('INSERT INTO decision_event') && first === undefined) first = await runChangeStatus(confirm(findingId), 'manager-1', deps);
          return db.runner.write(s);
        },
      },
    };
    const second = await runChangeStatus(confirm(findingId, { to: 'DISMISSED', reason: 'Noise.' }), 'manager-2', racing);
    expect(first).toMatchObject({ ok: true });
    expect(second).toMatchObject({ ok: false, message: 'Someone else changed this investigation first. It is shown as it is now.', investigation: { status: 'CONFIRMED', statusChangedBy: 'manager-1' } });
    expect(events()).toHaveLength(1);
    expect(finding()).toMatchObject({ status: 'CONFIRMED', eventSeq: 1 });
  });

  it('finishes a change that stopped after its event the next time the activity is read', async () => {
    const { db, deps, findingId, finding } = await setup({ explained: false });
    const stopping: DecisionDeps = {
      ...deps,
      runner: {
        read: db.runner.read,
        write: async (s) => {
          if (s.query.startsWith('UPDATE risk_finding SET status')) throw new Error('The function timed out');
          return db.runner.write(s);
        },
      },
    };
    await expect(runChangeStatus(confirm(findingId), 'manager-1', stopping)).rejects.toThrow('timed out');
    expect(finding()).toMatchObject({ status: 'OPEN', eventSeq: 0 });
    const activity = await readActivity({ findingId }, deps);
    expect(activity).toMatchObject({ outcome: 'READY', investigation: { status: 'CONFIRMED', statusChangedBy: 'manager-1' } });
    expect(finding()).toMatchObject({ status: 'CONFIRMED', eventSeq: 1 });
    expect(db.events.size).toBe(1);
  });
});

describe("an investigation's owner", () => {
  it('is the person who takes it, or nobody, each change logged; never an account from the page', async () => {
    const { deps, findingId, events, finding } = await setup({ explained: false });
    expect(await runChangeOwner({ findingId, take: true, owner: 'forged', ownerAccountId: 'forged' }, 'manager-1', deps)).toMatchObject({ ok: true, investigation: { ownerAccountId: 'manager-1', status: 'OPEN', statusChangedBy: null } });
    expect((await runChangeOwner({ findingId, take: true }, 'manager-1', deps)).message).toBe('You already own this investigation.');
    expect(await runChangeOwner({ findingId, take: true }, 'manager-2', deps)).toMatchObject({ ok: true, investigation: { ownerAccountId: 'manager-2' } });
    // Only its owner gives it up.
    expect(await runChangeOwner({ findingId, take: false }, 'manager-1', deps)).toMatchObject({ ok: false, message: "You don't own this investigation, so you can't give it up. You can take it instead.", investigation: { ownerAccountId: 'manager-2' } });
    expect(await runChangeOwner({ findingId, take: false }, 'manager-2', deps)).toMatchObject({ ok: true, investigation: { ownerAccountId: null } });
    expect((await runChangeOwner({ findingId, take: false }, 'manager-2', deps)).message).toBe('This investigation has no owner.');
    expect((await runChangeOwner({ findingId, take: 'yes' }, 'manager-2', deps)).ok).toBe(false);
    expect((await runChangeOwner({ findingId: 'x', take: true }, 'manager-2', deps)).investigation).toBeNull();
    expect((await runChangeOwner({ findingId, take: true }, null, deps)).ok).toBe(false);
    expect(events().map((e) => [e.seq, e.kind, e.from, e.to, e.actorAccountId, e.reason])).toEqual([
      [0, 'OWNER', null, 'manager-1', 'manager-1', null],
      [1, 'OWNER', 'manager-1', 'manager-2', 'manager-2', null],
      [2, 'OWNER', 'manager-2', null, 'manager-2', null],
    ]);
    expect(finding().eventSeq).toBe(3);
  });
});

describe("an investigation's activity", () => {
  it('reads a finding and follow-ups from before the log from their own rows', async () => {
    const { db, deps, findingId } = await setup();
    const [limit, , exceptions] = await proposeAll(deps, findingId);
    await runApprove({ actionId: limit!.actionId, title: limit!.title, description: limit!.description }, 'approver-1', deps);
    await runReject({ actionId: exceptions!.actionId }, 'approver-2', deps);
    // As on the dev site today: the rows are there, the log is empty, and nobody is recorded as opening it.
    db.events.clear();
    const row = db.findings.get(findingId)!;
    db.findings.set(findingId, { ...row, created_by: null });
    const activity = await readActivity({ findingId }, deps);
    if (activity.outcome !== 'READY') throw new Error('expected READY');
    expect(activity.investigation).toMatchObject({ status: 'OPEN', openedBy: null, openedAt: row.created_at, next: ['CONFIRMED', 'DISMISSED'] });
    expect(activity.lines.map((l) => [l.kind, l.to, l.actorAccountId, l.logged, l.evidence])).toEqual([
      ['OPENED', 'OPEN', null, false, null],
      ['FOLLOW_UP', 'PROPOSED', 'user-1', false, null],
      ['FOLLOW_UP', 'PROPOSED', 'user-1', false, null],
      ['FOLLOW_UP', 'PROPOSED', 'user-1', false, null],
      ['FOLLOW_UP', 'APPROVED', 'approver-1', false, null],
      ['FOLLOW_UP', 'CREATED', 'approver-1', false, null],
      ['FOLLOW_UP', 'REJECTED', 'approver-2', false, null],
    ]);
    expect(db.events.size).toBe(0);
  });

  it('answers NOT_FOUND for what is not there, and nothing before setup is complete', async () => {
    const { deps } = await setup({ explained: false });
    for (const payload of [null, {}, { findingId: 'x' }, { findingId: '00000000-0000-8000-8000-000000000000' }]) expect(await readActivity(payload, deps)).toEqual({ outcome: 'NOT_FOUND' });
    expect(await getActivity({ findingId: 'x' })).toEqual({ outcome: 'NO_SETUP' });
    expect(await changeInvestigationStatus({}, 'manager-1')).toMatchObject({ ok: false, investigation: null, message: 'Credenza is still setting up its tables. Try again once setup is complete.' });
    expect(await changeInvestigationOwner({}, 'manager-1')).toMatchObject({ ok: false, investigation: null });
  });
});

describe('Decision history', () => {
  /** The 2024 investigation's whole story: saved, three follow-ups proposed, two approved and created, one rejected, confirmed. */
  async function story() {
    const s = await setup();
    const [limit, income, exceptions] = await proposeAll(s.deps, s.findingId);
    await runApprove({ actionId: limit!.actionId, title: limit!.title, description: limit!.description }, 'approver-1', s.deps);
    await runApprove({ actionId: income!.actionId, title: income!.title, description: income!.description }, 'approver-1', s.deps);
    await runReject({ actionId: exceptions!.actionId }, 'approver-2', s.deps);
    expect((await runChangeStatus({ findingId: s.findingId, to: 'CONFIRMED', reason: 'UL-v3 raised the cap for band C web loans.' }, 'manager-1', s.deps)).ok).toBe(true);
    return { ...s, limit: limit!, income: income!, exceptions: exceptions! };
  }

  it("reads the 2024 investigation's whole story back in order, with who and when, the same as its Activity", async () => {
    const { db, deps, findingId, limit, income, exceptions } = await story();
    const writes = db.writes.length;
    const activity = await readActivity({ findingId }, deps);
    if (activity.outcome !== 'READY') throw new Error('expected READY');

    const one = await readDecisionHistory({ findingId }, { runner: deps.runner, log: () => undefined });
    if (one.outcome !== 'READY') throw new Error('expected READY');
    const lines = [...one.lines].reverse();
    expect(lines.map((l) => [l.kind, l.to, l.actorAccountId, l.followUp?.actionId ?? null])).toEqual([
      ['OPENED', 'OPEN', 'user-1', null],
      // Proposed together in one second: the log keeps them in a fixed order, the same as Activity's.
      ['FOLLOW_UP', 'PROPOSED', 'user-1', expect.any(String)],
      ['FOLLOW_UP', 'PROPOSED', 'user-1', expect.any(String)],
      ['FOLLOW_UP', 'PROPOSED', 'user-1', expect.any(String)],
      ['FOLLOW_UP', 'APPROVED', 'approver-1', limit.actionId],
      ['FOLLOW_UP', 'CREATED', 'approver-1', limit.actionId],
      ['FOLLOW_UP', 'APPROVED', 'approver-1', income.actionId],
      ['FOLLOW_UP', 'CREATED', 'approver-1', income.actionId],
      ['FOLLOW_UP', 'REJECTED', 'approver-2', exceptions.actionId],
      ['STATUS', 'CONFIRMED', 'manager-1', null],
    ]);
    expect(new Set(lines.filter((l) => l.to === 'PROPOSED').map((l) => l.followUp!.actionId))).toEqual(new Set([limit.actionId, income.actionId, exceptions.actionId]));
    // Each line's time never goes back, and every one is from the log but the opening.
    expect(lines.every((l, i) => i === 0 || l.at >= lines[i - 1]!.at)).toBe(true);
    expect(lines.filter((l) => !l.logged).map((l) => l.kind)).toEqual(['OPENED']);
    expect(lines.find((l) => l.kind === 'STATUS')!.reason).toBe('UL-v3 raised the cap for band C web loans.');
    expect(lines.filter((l) => l.to === 'CREATED').map((l) => l.followUp!.jiraKey)).toEqual(['RISK-340', 'RISK-341']);
    // Exactly its Activity, newest first, with the investigation named.
    expect(lines.map(({ findingId: id, investigation, ...line }) => (expect(id).toBe(findingId), expect(investigation).toBe('Channel: Web, Risk band: C, Income: Not verified'), line))).toEqual(activity.lines);
    expect(one).toMatchObject({ findingId, cutoff: null, more: false });
    expect(one.investigations.map((i) => i.findingId)).toEqual([findingId]);

    // Across investigations, the same lines in the same order.
    const all = await readDecisionHistory({}, { runner: deps.runner, log: () => undefined });
    if (all.outcome !== 'READY') throw new Error('expected READY');
    expect(all.findingId).toBeNull();
    expect(all.lines).toEqual(one.lines);
    expect(all).toMatchObject({ cutoff: null, more: false });
    // Reads only.
    expect(db.writes.length).toBe(writes);
  });

  it('answers NOT_FOUND for an id it cannot read or that is not there, and nothing before setup is complete', async () => {
    const { deps } = await story();
    const d = { runner: deps.runner, log: () => undefined };
    expect(await readDecisionHistory({ findingId: "x' OR 1=1" }, d)).toEqual({ outcome: 'NOT_FOUND' });
    expect(await readDecisionHistory({ findingId: '00000000-0000-8000-8000-000000000000' }, d)).toEqual({ outcome: 'NOT_FOUND' });
    expect((await readDecisionHistory(null, d)).outcome).toBe('READY');
    expect(await getDecisionHistory({})).toEqual({ outcome: 'NO_SETUP' });
  });

  it("gives the agent the story in counts, people as you or a person, reasons quoted, a link to the page, and writes nothing", async () => {
    const { db, deps, findingId } = await story();
    // manager-1 takes it: an owner change, whose from and to are people too.
    expect((await runChangeOwner({ findingId, take: true }, 'manager-1', deps)).ok).toBe(true);
    const writes = db.writes.length;
    const agentDeps = { runner: deps.runner, log: () => undefined, linkBase: async () => ({ site: 'https://example.atlassian.net', page: '/jira/apps/app/env' }) } as unknown as Parameters<typeof agentHistory>[0];

    const mine = await agentHistory(agentDeps, { findingId }, 'approver-1');
    expect(mine.outcome).toBe('READY');
    expect(mine.response.summary).toMatch(/^For Channel: Web, Risk band: C, Income: Not verified: 1 status change, 1 owner change, 8 follow-up changes, 1 investigation opened, newest first\./);
    const items = mine.response.items as Array<{ by: string; kind: string; to: string | null }>;
    expect(items.map((i) => [i.kind, i.to, i.by])).toEqual([
      ['OWNER', 'a person', 'a person'],
      ['STATUS', 'CONFIRMED', 'a person'],
      ['FOLLOW_UP', 'REJECTED', 'a person'],
      ['FOLLOW_UP', 'CREATED', 'you'],
      ['FOLLOW_UP', 'APPROVED', 'you'],
      ['FOLLOW_UP', 'CREATED', 'you'],
      ['FOLLOW_UP', 'APPROVED', 'you'],
      ['FOLLOW_UP', 'PROPOSED', 'a person'],
      ['FOLLOW_UP', 'PROPOSED', 'a person'],
      ['FOLLOW_UP', 'PROPOSED', 'a person'],
      ['OPENED', 'OPEN', 'a person'],
    ]);
    // No account id reaches the agent; the reason and titles are quoted text only.
    expect(JSON.stringify(mine.response)).not.toMatch(/approver-1|approver-2|manager-1|user-1/);
    expect(mine.response.summary).not.toContain('UL-v3 raised');
    expect(mine.response.quoted.find((q) => q.source.startsWith('Reason written'))!.text).toBe('UL-v3 raised the cap for band C web loans.');
    expect(mine.response.links).toEqual([{ title: "The investigation's Decision history in Credenza, with each person's name", url: `https://example.atlassian.net/jira/apps/app/env/history/${findingId}` }]);

    const every = await agentHistory(agentDeps, {}, 'someone-else');
    expect(every.response.summary).toMatch(/^Across 1 investigation: /);
    expect(every.response.links[0]!.url).toBe('https://example.atlassian.net/jira/apps/app/env/history');
    expect((await agentHistory(agentDeps, { findingId: 'nope' }, 'x')).outcome).toBe('REFUSED');
    expect(db.writes.length).toBe(writes);
  });
});
