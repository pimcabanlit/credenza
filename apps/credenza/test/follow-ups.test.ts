// A finding's follow-ups (Phase 3, task 7) on support/fake-book-db.ts and support/fake-atlassian.ts:
// drafted from the 2024 against 2023 finding after Explain stored its tickets, proposed as edited,
// then approved or rejected by someone who can create issues in the follow-up project. The done-when:
// approving two of three creates exactly two issues with the approved text, rejecting creates none,
// and running the creation again creates nothing new. Then each refusal, and an answer Jira lost.
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, generatePortfolio, parseFinding } from '@credenza/core';
import type { FollowUpProject, FollowUpsResult, FollowUpsView } from '../src/shared/follow-ups';
import { FakeAtlassian } from './support/fake-atlassian';
import { fakeBookDb } from './support/fake-book-db';

vi.mock('../src/setup/service', () => ({ isSetupReady: vi.fn(async () => false) }));
vi.mock('../src/db/forge-sql', () => ({ forgeSql: { read: vi.fn(), write: vi.fn() } }));

const { runPropose, runApprove, runReject, runCreateIssue, readFollowUps, actionIdFor, NO_PROJECT, SCOPES_PENDING } = await import('../src/investigation/follow-ups');
const { runExplain } = await import('../src/investigation/explain');
const { readRemediation } = await import('../src/investigation/remediation');
const { runSaveFinding } = await import('../src/investigation/findings');
const { addSampleStep } = await import('../src/sample/run');
const { readIssueContext } = await import('../src/investigation/issue-context');
type FollowUpsDeps = Parameters<typeof runPropose>[2];

const config = DEFAULT_CONFIG;
const loans = [...generatePortfolio(config)].map((l) => l.summary);
const PICKS = { target: '2024', baseline: '2023', monthsOnBook: 12 };

const RISK_TASK: FollowUpProject = {
  projectId: '10000',
  projectKey: 'RISK',
  projectName: 'Credit risk',
  issueTypeId: '10001',
  issueTypeName: 'Task',
  savedBy: 'admin-1',
  savedAt: '2026-12-02T01:14:00.000Z',
};

/** A book with the finding saved and explained (so its exception tickets are stored), and the tab's deps. */
async function setup(options: { project?: FollowUpProject | null; admin?: boolean; scopes?: boolean } = {}) {
  const db = fakeBookDb(config, loans);
  const atl = new FakeAtlassian();
  const lines: string[] = [];
  let at = Date.parse('2026-12-02T01:20:00Z');
  const saved = await runSaveFinding(PICKS, { runner: db.runner, log: () => undefined, now: () => 0, clock: () => new Date((at += 1000)) });
  if (saved.outcome !== 'SAVED') throw new Error(`expected SAVED, got ${saved.outcome}`);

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
  const finding = parseFinding(db.findings.get(saved.findingId)!);
  const sampleIssues = atl.issues.length;
  atl.calls = [];
  db.writes.length = 0;

  const deps: FollowUpsDeps = {
    runner: db.runner,
    atl,
    readProject: async () => (options.project === undefined ? RISK_TASK : options.project),
    isAdmin: async () => options.admin ?? false,
    hasScopes: () => options.scopes ?? true,
    now: () => new Date((at += 1000)),
    log: (l) => lines.push(l),
  };
  return { db, atl, deps, lines, finding, sampleIssues, followUps: () => atl.issues.slice(sampleIssues) };
}

const ready = (v: FollowUpsView) => {
  if (v.outcome !== 'READY') throw new Error(`expected READY, got ${v.outcome}`);
  return v;
};
const viewOf = (r: FollowUpsResult) => ready(r.view);

/** Proposes every draft as written, by user-1. */
async function proposeAll(deps: FollowUpsDeps, findingId: string) {
  const view = ready(await readFollowUps({ findingId }, deps));
  const result = await runPropose({ findingId, drafts: view.drafts }, 'user-1', deps);
  expect(result).toMatchObject({ ok: true, message: null });
  return viewOf(result);
}

/** The same deps two minutes on. */
const later = (deps: FollowUpsDeps): FollowUpsDeps => ({ ...deps, now: () => new Date(deps.now().getTime() + 120_000) });

const paragraphs = (adf: unknown) => (adf as { content: Array<{ content: Array<{ text: string }> }> }).content.map((p) => p.content[0]!.text);

describe("a finding's follow-ups", () => {
  it('drafts three from the finding, its policies and its exception tickets', async () => {
    const { deps, finding, atl } = await setup();
    const view = ready(await readFollowUps({ findingId: finding.findingId }, deps));
    expect(view.drafts.map((d) => [d.draft, d.title])).toEqual([
      ['POLICY_LIMIT', "Review UL-v3's debt-to-income cap for Risk band C, Web"],
      ['INCOME_CHECKS', "Review UL-v3's income verification for Risk band C, Web"],
      ['EXCEPTIONS', 'Review the 11 exceptions booked under UL-v3 in this segment'],
    ]);
    // The exceptions draft names the tickets Explain found.
    expect(view.drafts[2]!.description).toContain(finding.jiraIssueKeys[0]!);
    expect(finding.jiraIssueKeys).toHaveLength(11);
    expect(view).toMatchObject({ project: { projectKey: 'RISK', projectName: 'Credit risk', issueTypeName: 'Task' }, approve: { state: 'READY' }, draftsBlocked: null, actions: [], more: false });
    // Nothing waits for a decision, so Jira isn't asked.
    expect(atl.calls).toEqual([]);
  });

  it('approving two of three creates exactly two issues with the approved text, rejecting creates none, and running it again creates nothing', async () => {
    const { db, atl, deps, finding, followUps, lines } = await setup();
    const proposed = await proposeAll(deps, finding.findingId);
    expect(proposed.drafts).toEqual([]);
    expect(proposed.actions.map((a) => [a.draft, a.status, a.proposedBy])).toEqual([
      ['POLICY_LIMIT', 'PROPOSED', 'user-1'],
      ['INCOME_CHECKS', 'PROPOSED', 'user-1'],
      ['EXCEPTIONS', 'PROPOSED', 'user-1'],
    ]);
    expect(atl.writes()).toEqual([]);
    const [limit, income, exceptions] = proposed.actions;

    // The cap's text edited in the dialog: that is what the issue carries.
    const approved = await runApprove({ actionId: limit!.actionId, title: 'Return the band C web DTI cap to 40%', description: 'Edited by the approver.\n\nSecond paragraph.' }, 'approver-1', deps);
    expect(approved).toMatchObject({ ok: true, message: null });
    const income1 = await runApprove({ actionId: income!.actionId, title: income!.title, description: income!.description }, 'approver-1', deps);
    expect(income1.ok).toBe(true);
    const rejected = await runReject({ actionId: exceptions!.actionId }, 'approver-2', deps);
    expect(rejected).toMatchObject({ ok: true, message: null });

    const issues = followUps();
    expect(issues.map((i) => [i.key, i.summary, i.labels, i.issueTypeId])).toEqual([
      ['RISK-340', 'Return the band C web DTI cap to 40%', ['credenza-follow-up'], '10001'],
      ['RISK-341', income!.title, ['credenza-follow-up'], '10001'],
    ]);
    expect(paragraphs(issues[0]!.description)).toEqual([
      'Edited by the approver.',
      'Second paragraph.',
      'From a Credenza finding: Channel: Web, Risk band: C, Income: Not verified; 2024 against 2023, at 12 months.',
    ]);
    expect(issues[0]!.properties).toEqual({ 'credenza-action': { actionId: limit!.actionId, findingId: finding.findingId } });

    const view = viewOf(rejected);
    expect(view.actions.map((a) => [a.status, a.jiraKey, a.href, a.decidedBy])).toEqual([
      ['CREATED', 'RISK-340', '/browse/RISK-340', 'approver-1'],
      ['CREATED', 'RISK-341', '/browse/RISK-341', 'approver-1'],
      ['REJECTED', null, null, 'approver-2'],
    ]);
    expect(view.actions[0]!.title).toBe('Return the band C web DTI cap to 40%');
    // Stored as approved: the row's text is the edited text.
    expect(db.actions.get(limit!.actionId)).toMatchObject({ title: 'Return the band C web DTI cap to 40%', description: 'Edited by the approver.\n\nSecond paragraph.' });

    // Running everything again creates nothing new, and each says why.
    const before = atl.issues.length;
    for (const a of view.actions) {
      const again = [await runApprove({ actionId: a.actionId, title: 'x', description: 'y' }, 'approver-1', deps), await runReject({ actionId: a.actionId }, 'approver-1', deps), await runCreateIssue({ actionId: a.actionId }, 'approver-1', deps)];
      for (const r of again) expect(r.ok).toBe(false);
    }
    expect((await runCreateIssue({ actionId: limit!.actionId }, 'approver-1', deps)).message).toBe('This follow-up was already approved and its issue created.');
    expect((await runApprove({ actionId: exceptions!.actionId, title: 'x', description: 'y' }, 'approver-1', deps)).message).toBe('This follow-up was already rejected.');
    expect(await runPropose({ findingId: finding.findingId, drafts: [{ draft: limit!.draft, title: 'Again', description: 'Again' }] }, 'user-1', deps)).toMatchObject({
      ok: false,
      message: 'One of the follow-ups was already proposed. Reload the page to see it.',
    });
    expect(atl.issues.length).toBe(before);
    expect(db.actions.size).toBe(3);
    expect(lines.filter((l) => l.includes('issue RISK-'))).toEqual([`Follow-up ${limit!.actionId}: issue RISK-340 created`, `Follow-up ${income!.actionId}: issue RISK-341 created`]);
  });

  it("the issue's panel: each issue made shows its investigation and its approver, and a sample ticket shows nothing", async () => {
    const { db, atl, deps, finding, followUps } = await setup();
    const [limit, income, exceptions] = (await proposeAll(deps, finding.findingId)).actions;
    await runApprove({ actionId: limit!.actionId, title: limit!.title, description: limit!.description }, 'approver-1', deps);
    await runApprove({ actionId: income!.actionId, title: income!.title, description: income!.description }, 'approver-2', deps);
    await runReject({ actionId: exceptions!.actionId }, 'approver-3', deps);
    const panelDeps = { runner: db.runner, access: async () => ({ state: 'OPEN' as const, isAdmin: false }), setupReady: async () => true, log: () => undefined };
    const made = followUps().map((i) => i.key);
    expect(made).toEqual(['RISK-340', 'RISK-341']);
    for (const [key, approver] of [['RISK-340', 'approver-1'], ['RISK-341', 'approver-2']] as const) {
      const view = await readIssueContext(key, panelDeps);
      expect(view, key).toMatchObject({ outcome: 'LINKED', finding: { findingId: finding.findingId, currentValue: finding.current, baselineValue: finding.baseline }, followUp: { proposedBy: 'user-1', approvedBy: approver } });
    }
    // An exception ticket the sample step made carries no property, so Jira draws no panel; asked anyway, it shows nothing.
    const ticket = atl.issues.find((i) => !made.includes(i.key))!;
    expect(ticket.properties ?? {}).not.toHaveProperty('credenza-action');
    expect(await readIssueContext(ticket.key, panelDeps)).toEqual({ outcome: 'NOT_LINKED' });
  });

  it('proposes a draft once, under the id its finding and kind give it, as edited', async () => {
    const { db, deps, finding } = await setup();
    const view = ready(await readFollowUps({ findingId: finding.findingId }, deps));
    const one = { ...view.drafts[0]!, title: '  Return the cap\n to 40%  ', description: 'Why.\n\n\n\nWhat to decide.\u0007' };
    const result = await runPropose({ findingId: finding.findingId, drafts: [one] }, 'user-1', deps);
    expect(result.ok).toBe(true);
    const id = actionIdFor(finding.findingId, 'POLICY_LIMIT');
    expect([...db.actions.keys()]).toEqual([id]);
    expect(db.actions.get(id)).toMatchObject({ title: 'Return the cap to 40%', description: 'Why.\n\nWhat to decide.', status: 'PROPOSED', draft: 'POLICY_LIMIT', proposed_by: 'user-1' });
    // The other two are still offered.
    expect(viewOf(result).drafts.map((d) => d.draft)).toEqual(['INCOME_CHECKS', 'EXCEPTIONS']);
  });

  it('refuses a proposal it cannot read, a draft it did not write, and an empty one, and writes nothing', async () => {
    const { db, deps, finding } = await setup();
    const view = ready(await readFollowUps({ findingId: finding.findingId }, deps));
    const d = view.drafts[0]!;
    const cases: Array<[unknown, string | null, string]> = [
      [{ findingId: 'nope', drafts: [d] }, 'user-1', 'There is no such finding.'],
      [{ findingId: '00000000-0000-8000-8000-000000000000', drafts: [d] }, 'user-1', 'There is no such finding.'],
      [{ findingId: finding.findingId, drafts: [d] }, null, 'Credenza could not tell who you are. Reload the page and try again.'],
      [{ findingId: finding.findingId, drafts: [] }, 'user-1', 'Keep at least one follow-up to propose.'],
      [{ findingId: finding.findingId, drafts: 'all' }, 'user-1', 'Keep at least one follow-up to propose.'],
      [{ findingId: finding.findingId, drafts: [d, d, d, d, d] }, 'user-1', 'Credenza drafts at most four follow-ups for a finding.'],
      [{ findingId: finding.findingId, drafts: [d, d] }, 'user-1', 'One of the follow-ups is not one Credenza drafted for this finding. Reload the page and try again.'],
      [{ findingId: finding.findingId, drafts: [{ ...d, draft: 'POLICY_REVIEW' }] }, 'user-1', 'One of the follow-ups is not one Credenza drafted for this finding. Reload the page and try again.'],
      [{ findingId: finding.findingId, drafts: [{ ...d, draft: 'DROP TABLE' }] }, 'user-1', 'One of the follow-ups is not one Credenza drafted for this finding. Reload the page and try again.'],
      [{ findingId: finding.findingId, drafts: [{ ...d, title: '   ' }] }, 'user-1', 'Give the follow-up a title.'],
      [{ findingId: finding.findingId, drafts: [{ ...d, description: 'x'.repeat(5001) }] }, 'user-1', 'Keep the description to 5,000 characters.'],
      [{ findingId: finding.findingId, drafts: [null] }, 'user-1', 'One of the follow-ups is not one Credenza drafted for this finding. Reload the page and try again.'],
    ];
    for (const [payload, account, message] of cases) expect((await runPropose(payload, account, deps)).message).toBe(message);
    expect(db.actions.size).toBe(0);
    expect(db.writes).toEqual([]);
  });

  it('takes nothing from an approval but the action id, the title and the description', async () => {
    const { db, atl, deps, finding, followUps } = await setup();
    const [a] = (await proposeAll(deps, finding.findingId)).actions;
    const forged = { actionId: a!.actionId, title: a!.title, description: a!.description, status: 'CREATED', jiraKey: 'X-1', projectId: '10010', issueTypeId: '10011', approvedBy: 'someone-else', findingId: 'f' };
    expect((await runApprove(forged, 'approver-1', deps)).ok).toBe(true);
    expect(followUps()[0]).toMatchObject({ projectId: '10000', issueTypeId: '10001' });
    expect(db.actions.get(a!.actionId)).toMatchObject({ approved_by: 'approver-1', status: 'CREATED', jira_key: followUps()[0]!.key });
    expect(atl.calls.filter((c) => c.method === 'POST' && c.path === '/rest/api/3/issue')).toHaveLength(1);
  });
});

describe('who may approve and reject', () => {
  // Two setups (a book, the sample tickets and Explain, twice) can take more than Vitest's 5 seconds on CI.
  it("says so when no follow-up project is saved, and offers a Jira admin the way to it; nothing is decided", async () => {
    for (const admin of [false, true]) {
      const { db, atl, deps, finding } = await setup({ project: null, admin });
      const view = await proposeAll(deps, finding.findingId);
      expect(view.project).toBeNull();
      expect(view.approve).toEqual({ state: 'NO_PROJECT', isAdmin: admin });
      const a = view.actions[0]!;
      expect((await runApprove({ actionId: a.actionId, title: a.title, description: a.description }, 'approver-1', deps)).message).toBe(NO_PROJECT);
      expect((await runReject({ actionId: a.actionId }, 'approver-1', deps)).message).toBe(NO_PROJECT);
      expect(NO_PROJECT).toBe('Approving needs a follow-up project. A Jira admin picks it in Credenza admin.');
      expect(db.actions.get(a.actionId)!.status).toBe('PROPOSED');
      expect(atl.writes()).toEqual([]);
    }
  }, 30_000);

  it("refuses someone who can't create issues in the follow-up project, and asks Jira as them", async () => {
    const { db, atl, deps, finding } = await setup();
    atl.cannotCreate.add('10000');
    const view = await proposeAll(deps, finding.findingId);
    expect(view.approve).toEqual({ state: 'NO_PERMISSION' });
    expect(atl.calls.some((c) => c.path === '/rest/api/3/mypermissions?projectId=10000&permissions=CREATE_ISSUES')).toBe(true);
    const a = view.actions[0]!;
    const refused = await runReject({ actionId: a.actionId }, 'user-1', deps);
    expect(refused.message).toBe("You can't create issues in Credit risk, so you can't approve or reject follow-ups. A Jira admin can give you the Create issues permission there.");
    expect(db.actions.get(a.actionId)!.status).toBe('PROPOSED');
    expect(atl.writes()).toEqual([]);
  });

  it('says what changed when the saved project or its issue type is gone, or the new scopes are pending', async () => {
    const { atl, deps, finding } = await setup();
    const a = (await proposeAll(deps, finding.findingId)).actions[0]!;
    const approve = (d: FollowUpsDeps) => runApprove({ actionId: a.actionId, title: a.title, description: a.description }, 'approver-1', d);

    expect((await approve({ ...deps, readProject: async () => ({ ...RISK_TASK, projectKey: 'GONE' }) })).message).toBe(
      "Jira could not find the follow-up project Credit risk (GONE), or you can't see it. A Jira admin can pick it again in Credenza admin.",
    );
    // A project deleted and another made with its key is not the one saved.
    expect((await approve({ ...deps, readProject: async () => ({ ...RISK_TASK, projectId: '99999' }) })).message).toContain("Jira could not find the follow-up project Credit risk (RISK)");
    expect((await approve({ ...deps, readProject: async () => ({ ...RISK_TASK, issueTypeId: '10002', issueTypeName: 'Epic' }) })).message).toBe(
      'Credit risk no longer has the issue type Epic. A Jira admin can pick another in Credenza admin.',
    );
    const pending = { ...deps, hasScopes: () => false };
    expect((await approve(pending)).message).toBe(SCOPES_PENDING);
    expect(ready(await readFollowUps({ findingId: finding.findingId }, pending)).approve).toEqual({ state: 'SCOPES_PENDING' });

    atl.failNext = { path: '/project/RISK', status: 503, body: { errorMessages: ['Jira is busy'] } };
    expect((await approve(deps)).message).toBe('Jira refused to check the follow-up project: Jira is busy');
    expect(atl.writes()).toEqual([]);
  });

  it('refuses an unknown action, a missing account, and a second decision', async () => {
    const { deps, finding } = await setup();
    const a = (await proposeAll(deps, finding.findingId)).actions[0]!;
    expect(await runApprove({ actionId: 'nope', title: 't', description: 'd' }, 'approver-1', deps)).toMatchObject({ ok: false, view: { outcome: 'NOT_FOUND' } });
    expect(await runReject(null, 'approver-1', deps)).toMatchObject({ ok: false, view: { outcome: 'NOT_FOUND' } });
    expect((await runReject({ actionId: '00000000-0000-8000-8000-000000000000' }, 'approver-1', deps)).message).toBe('There is no such follow-up. Reload the page to see the follow-ups as they are.');
    expect((await runReject({ actionId: a.actionId }, null, deps)).message).toBe('Credenza could not tell who you are. Reload the page and try again.');
    expect((await runApprove({ actionId: a.actionId, title: '', description: 'd' }, 'approver-1', deps)).message).toBe('Give the follow-up a title.');
    expect((await runCreateIssue({ actionId: a.actionId }, 'approver-1', deps)).message).toBe('This follow-up is waiting for a decision.');
    expect((await runReject({ actionId: a.actionId }, 'approver-1', deps)).ok).toBe(true);
    expect((await runReject({ actionId: a.actionId }, 'approver-2', deps)).message).toBe('This follow-up was already rejected.');
  });

  it('lets one of two decisions made at once win: the other changes nothing', async () => {
    const { db, atl, deps, finding, followUps } = await setup();
    const a = (await proposeAll(deps, finding.findingId)).actions[0]!;
    // The reject reads the action as PROPOSED, then the approval lands before its UPDATE does.
    const racing: FollowUpsDeps = {
      ...deps,
      runner: {
        read: db.runner.read,
        write: async (s) => {
          if (s.query.includes("status = 'REJECTED'")) await runApprove({ actionId: a.actionId, title: a.title, description: a.description }, 'approver-1', deps);
          return db.runner.write(s);
        },
      },
    };
    const lost = await runReject({ actionId: a.actionId }, 'approver-2', racing);
    expect(lost).toMatchObject({ ok: false, message: 'Someone else decided this follow-up first.' });
    expect(db.actions.get(a.actionId)).toMatchObject({ status: 'CREATED', approved_by: 'approver-1' });
    expect(followUps()).toHaveLength(1);
    expect(atl.writes().filter((c) => c.path === '/rest/api/3/issue')).toHaveLength(1);
  });
});

describe('when Jira fails to create the issue', () => {
  it('keeps the approval, says so, and "Create the issue" makes it once', async () => {
    const { db, deps, finding, followUps } = await setup();
    const a = (await proposeAll(deps, finding.findingId)).actions[0]!;
    (deps.atl as FakeAtlassian).failNext = { path: '/rest/api/3/issue', status: 400, body: { errors: { summary: 'Field required' } } };
    const approved = await runApprove({ actionId: a.actionId, title: a.title, description: a.description }, 'approver-1', deps);
    expect(approved.ok).toBe(false);
    expect(approved.message).toBe('Approved. Jira refused to create the issue: summary: Field required Use "Create the issue" to try again in a minute.');
    expect(db.actions.get(a.actionId)!.status).toBe('APPROVED');
    expect(viewOf(approved).actions[0]).toMatchObject({ status: 'APPROVED', jiraKey: null, decidedBy: 'approver-1' });
    expect(followUps()).toEqual([]);

    // At once, the retry waits for Jira's search to catch up; a minute later it creates the issue.
    expect((await runCreateIssue({ actionId: a.actionId }, 'approver-2', deps)).message).toBe('Jira may still be making this issue. Try "Create the issue" again in a minute, so it is not made twice.');
    expect(followUps()).toEqual([]);
    const retried = await runCreateIssue({ actionId: a.actionId }, 'approver-2', later(deps));
    expect(retried).toMatchObject({ ok: true, message: null });
    expect(followUps().map((i) => i.summary)).toEqual([a.title]);
    expect(db.actions.get(a.actionId)).toMatchObject({ status: 'CREATED', jira_key: followUps()[0]!.key, approved_by: 'approver-1' });
  });

  it('lets one of two "Create the issue" clicks at once go ahead', async () => {
    const { db, atl, deps, finding, followUps } = await setup();
    const a = (await proposeAll(deps, finding.findingId)).actions[0]!;
    atl.failNext = { path: '/rest/api/3/issue', status: 503, body: { errorMessages: ['Jira is busy'] } };
    expect((await runApprove({ actionId: a.actionId, title: a.title, description: a.description }, 'approver-1', deps)).ok).toBe(false);
    atl.indexed = false;
    const both = await Promise.all([runCreateIssue({ actionId: a.actionId }, 'approver-1', later(deps)), runCreateIssue({ actionId: a.actionId }, 'approver-2', later(deps))]);
    expect(both.map((r) => r.ok).sort()).toEqual([false, true]);
    expect(both.find((r) => !r.ok)?.message).toBe('Jira may still be making this issue. Try "Create the issue" again in a minute, so it is not made twice.');
    expect(followUps()).toHaveLength(1);
    expect(db.actions.get(a.actionId)).toMatchObject({ status: 'CREATED', jira_key: followUps()[0]!.key });
  });

  it("doesn't take an issue that carries the action's property outside the follow-up project or without Credenza's label", async () => {
    const { db, atl, deps, finding, followUps } = await setup();
    const a = (await proposeAll(deps, finding.findingId)).actions[0]!;
    // Someone who can edit issues elsewhere sets the property on one in OPS, and on one in RISK without the label.
    const planted = { 'credenza-action': { actionId: a.actionId, findingId: finding.findingId } };
    atl.issues.push({ id: '90001', key: 'OPS-1', projectId: '10010', summary: 'Planted', labels: [], description: null, issueTypeId: '10011', properties: planted, indexed: true });
    atl.issues.push({ id: '90002', key: 'RISK-999', projectId: '10000', summary: 'Planted', labels: ['other'], description: null, issueTypeId: '10001', properties: planted, indexed: true });
    const before = atl.issues.length;
    expect((await runApprove({ actionId: a.actionId, title: a.title, description: a.description }, 'approver-1', deps)).ok).toBe(true);
    expect(atl.issues).toHaveLength(before + 1);
    const made = atl.issues.at(-1)!;
    expect(made).toMatchObject({ projectId: '10000', labels: ['credenza-follow-up'], summary: a.title });
    expect(db.actions.get(a.actionId)!.jira_key).toBe(made.key);
    expect(followUps().map((i) => i.key)).toContain(made.key);
  });

  it('finds the issue Jira made when its answer was lost, rather than making a second', async () => {
    const { db, atl, deps, finding, followUps } = await setup();
    const a = (await proposeAll(deps, finding.findingId)).actions[0]!;
    atl.loseNextCreateAnswer = true;
    atl.indexed = false;
    const approved = await runApprove({ actionId: a.actionId, title: a.title, description: a.description }, 'approver-1', deps);
    expect(approved.ok).toBe(false);
    expect(approved.message).toMatch(/^Approved\. .*Use "Create the issue" to try again in a minute\.$/);
    expect(followUps()).toHaveLength(1);
    expect(db.actions.get(a.actionId)!.status).toBe('APPROVED');

    // Jira's search catches up within the minute the retry waits.
    atl.catchUp();
    const retried = await runCreateIssue({ actionId: a.actionId }, 'approver-1', later(deps));
    expect(retried.ok).toBe(true);
    expect(followUps()).toHaveLength(1);
    expect(db.actions.get(a.actionId)).toMatchObject({ status: 'CREATED', jira_key: followUps()[0]!.key });
    expect(atl.calls.filter((c) => c.method === 'POST' && c.path === '/rest/api/3/issue')).toHaveLength(1);
  });
});

describe('the tab before there is anything to draft from', () => {
  it('says why no drafts can be written, and still shows what was proposed', async () => {
    const { db, deps, finding } = await setup();
    await proposeAll(deps, finding.findingId);
    db.reload({ config, loans }, '2026-12-02 02:00:00', 'RUNNING');
    const view = ready(await readFollowUps({ findingId: finding.findingId }, deps));
    expect(view.drafts).toEqual([]);
    expect(view.draftsBlocked).toBe('Load the synthetic book to draft follow-ups: they are written from the loans behind the finding.');
    expect(view.actions).toHaveLength(3);
    expect(await readFollowUps({ findingId: 'nope' }, deps)).toEqual({ outcome: 'NOT_FOUND' });
  });
});

describe("the tab's words", () => {
  it('says where follow-ups go, and why the viewer cannot approve when they cannot', async () => {
    const { projectLine, approveNote, approveLead } = await import('../src/frontend/follow-ups-text');
    const project = { projectKey: 'LEO', projectName: 'Legal Team', issueTypeName: 'Task' };
    expect(projectLine({ project })).toBe('Approved follow-ups go to Legal Team (LEO) as Task, created as the person who approves them.');
    expect(projectLine({ project: null })).toBe('No follow-up project is saved yet, so follow-ups can be proposed but not approved.');
    expect(approveLead({ project })).toBe('Credenza creates a Task in Legal Team (LEO), as you, with this title and text.');
    expect(approveNote({ state: 'READY' })).toBeNull();
    expect(approveNote({ state: 'NO_PROJECT', isAdmin: true })).toMatchObject({ toAdmin: true, text: 'Pick the Jira project follow-ups go to in Credenza admin, under Follow-up project.' });
    expect(approveNote({ state: 'NO_PROJECT', isAdmin: false })).toMatchObject({ toAdmin: false });
    expect(approveNote({ state: 'NO_PERMISSION' })?.text).toBe("You can't create issues in the follow-up project, so you can propose follow-ups but not approve or reject them.");
    expect(approveNote({ state: 'FAILED', message: 'Jira is busy' })).toEqual({ appearance: 'warning', text: 'Jira is busy', toAdmin: false });
  });

  it('counts the drafts, names who did what and when, and checks an edit before it is sent', async () => {
    const { actionLines, draftsIntro, editProblem, emptyLine, paragraphs, proposeLabel } = await import('../src/frontend/follow-ups-text');
    expect(draftsIntro(3)).toBe('3 follow-ups drafted from this finding. Edit them or leave any out, then propose them.');
    expect(draftsIntro(1)).toBe('1 follow-up drafted from this finding. Edit it, then propose it.');
    expect([proposeLabel(1), proposeLabel(2)]).toEqual(['Propose 1 follow-up', 'Propose 2 follow-ups']);
    const a = {
      actionId: 'a',
      title: 'T',
      description: 'One.\n\n\nTwo.',
      draft: 'POLICY_LIMIT',
      status: 'CREATED' as const,
      jiraKey: 'LEO-341',
      href: '/browse/LEO-341',
      proposedBy: 'user-1',
      proposedAt: '2026-12-02 01:18:00',
      decidedBy: 'approver-1',
      decidedAt: '2026-12-02 01:20:00',
      asDrafted: true,
      assignee: null,
      dueDate: null,
    };
    expect(actionLines(a, 'Asia/Manila')).toEqual([
      { verb: 'Proposed by', accountId: 'user-1', when: 'Dec 2, 2026, 9:18 AM' },
      { verb: 'Approved by', accountId: 'approver-1', when: 'Dec 2, 2026, 9:20 AM' },
    ]);
    expect(actionLines({ ...a, status: 'REJECTED' }, 'UTC')[1]).toMatchObject({ verb: 'Rejected by', when: 'Dec 2, 2026, 1:20 AM' });
    expect(actionLines({ ...a, status: 'PROPOSED', decidedBy: null, decidedAt: null }, 'UTC')).toHaveLength(1);
    expect(paragraphs(a.description)).toEqual(['One.', 'Two.']);
    expect([editProblem('T', 'D'), editProblem(' ', 'D'), editProblem('T', ''), editProblem('x'.repeat(256), 'D'), editProblem('T', 'x'.repeat(5001))]).toEqual([
      null,
      'Give the follow-up a title.',
      'Give the follow-up a description.',
      'Keep the title to 255 characters.',
      'Keep the description to 5,000 characters.',
    ]);
    expect(emptyLine({ drafts: [], actions: [], draftsBlocked: 'Load the book.' })).toBe('Load the book.');
    expect(emptyLine({ drafts: [], actions: [a], draftsBlocked: null })).toBeNull();
  });
});

// Phase 6, task 5: an assignee and a due date picked in the approve dialog go on the issue where Jira's
// create screen takes them; otherwise Credenza keeps them and says what the issue left out.
describe('an assignee and a due date', () => {
  async function proposedOne() {
    const s = await setup();
    const proposed = await proposeAll(s.deps, s.finding.findingId);
    s.atl.calls = [];
    return { ...s, action: proposed.actions[0]! };
  }
  const approveWith = (deps: FollowUpsDeps, a: { actionId: string; title: string; description: string }, extra: Record<string, unknown>) =>
    runApprove({ actionId: a.actionId, title: a.title, description: a.description, ...extra }, 'approver-1', deps);

  it('approving with both creates the issue with both, and keeps them on the follow-up', async () => {
    const { deps, atl, action, followUps, finding } = await proposedOne();
    // The dialog is told beforehand which fields the create screen takes.
    const before = ready(await readFollowUps({ findingId: finding.findingId }, deps));
    expect(before.approve).toEqual({ state: 'READY', fields: { assignee: true, dueDate: true } });
    atl.calls = [];

    const result = await approveWith(deps, action, { assignee: 'assignee-7', dueDate: '2026-12-09' });
    expect(result).toMatchObject({ ok: true, message: null });
    const [issue] = followUps();
    expect(issue).toMatchObject({ assignee: 'assignee-7', dueDate: '2026-12-09' });
    const create = atl.calls.find((c) => c.method === 'POST' && c.path === '/rest/api/3/issue')!;
    expect((create.body as { fields: Record<string, unknown> }).fields).toMatchObject({ assignee: { accountId: 'assignee-7' }, duedate: '2026-12-09' });
    // Asked of Jira as the approver, on the follow-up project's issue type.
    expect(atl.calls.some((c) => c.method === 'GET' && c.path.startsWith('/rest/api/3/issue/createmeta/10000/issuetypes/10001'))).toBe(true);
    expect(viewOf(result).actions.find((a) => a.actionId === action.actionId)).toMatchObject({ status: 'CREATED', assignee: 'assignee-7', dueDate: '2026-12-09' });
  });

  it('leaves out a field the create screen lacks, keeps it in Credenza, and says so', async () => {
    const { deps, atl, action, followUps, finding } = await proposedOne();
    atl.createScreen.delete('duedate');
    expect(ready(await readFollowUps({ findingId: finding.findingId }, deps)).approve).toEqual({ state: 'READY', fields: { assignee: true, dueDate: false } });
    const result = await approveWith(deps, action, { assignee: 'assignee-7', dueDate: '2026-12-01' });
    expect(result.ok).toBe(true);
    expect(result.message).toBe(
      "Jira doesn't let you set a due date when creating a Task in Credit risk (the create screen has no field for it, or you lack the permission), so the issue was made without it. Credenza keeps what you picked, and Remediation shows it.",
    );
    expect(followUps()[0]).toMatchObject({ assignee: 'assignee-7', dueDate: null });
    expect(viewOf(result).actions[0]).toMatchObject({ status: 'CREATED', dueDate: '2026-12-01' });
  });

  it('makes the issue unassigned when Jira refuses the assignee, once, and says why', async () => {
    const { deps, atl, action, followUps } = await proposedOne();
    atl.unassignable.add('assignee-7');
    const result = await approveWith(deps, action, { assignee: 'assignee-7', dueDate: '2026-12-09' });
    expect(result.ok).toBe(true);
    expect(result.message).toBe("Jira would not assign the issue (User 'assignee-7' cannot be assigned issues), so it was made unassigned. Assign it in Jira.");
    expect(followUps()).toHaveLength(1);
    expect(followUps()[0]).toMatchObject({ assignee: null, dueDate: '2026-12-09' });
  });

  it('refuses an assignee or a date it cannot read, and changes nothing', async () => {
    const { deps, atl, action, db } = await proposedOne();
    for (const [extra, message] of [
      [{ dueDate: '2026-02-30' }, 'The due date is not a date Credenza can read. Pick it again from the calendar.'],
      [{ dueDate: '1999-01-01' }, 'Pick a due date between 2020 and 2100.'],
      [{ assignee: '<script>' }, 'Credenza could not read the assignee. Pick them again.'],
      [{ assignee: ['a', 'b'] }, 'Credenza could not read the assignee. Pick them again.'],
    ] as const) {
      expect(await approveWith(deps, action, extra)).toMatchObject({ ok: false, message });
    }
    expect(atl.writes()).toEqual([]);
    expect(db.actions.get(action.actionId)).toMatchObject({ status: 'PROPOSED', owner_account_id: null });
  });

  it("sends both when the create screen can't be read, and Jira's answer decides", async () => {
    const { deps, atl, action, followUps, lines } = await proposedOne();
    atl.failNext = { path: '/rest/api/3/issue/createmeta', status: 503 };
    const result = await approveWith(deps, action, { assignee: 'assignee-7', dueDate: '2026-12-09' });
    expect(result).toMatchObject({ ok: true, message: null });
    expect(followUps()).toHaveLength(1);
    expect(followUps()[0]).toMatchObject({ assignee: 'assignee-7', dueDate: '2026-12-09' });
    expect(lines.some((l) => l.startsWith('Could not read the create screen'))).toBe(true);
  });

  it("makes the issue without a due date Jira refuses when the create screen couldn't be read", async () => {
    const { deps, atl, action, followUps } = await proposedOne();
    atl.createScreen.delete('duedate');
    atl.unassignable.add('assignee-7');
    atl.failNext = { path: '/rest/api/3/issue/createmeta', status: 503 };
    const result = await approveWith(deps, action, { assignee: 'assignee-8', dueDate: '2026-12-09' });
    expect(result.ok).toBe(true);
    expect(result.message).toBe("Jira would not take the due date (Field 'duedate' cannot be set. It is not on the appropriate screen, or unknown), so it was made without one. Credenza keeps the date.");
    expect(followUps()).toEqual([expect.objectContaining({ assignee: 'assignee-8', dueDate: null })]);
  });

  it('counts as refused only a field it sent, whatever else Jira names', async () => {
    const { deps, atl, action, followUps } = await proposedOne();
    atl.createScreen.delete('assignee');
    // Jira names the due date it was sent, and the assignee it wasn't.
    const original = atl.jira;
    let creates = 0;
    atl.jira = async (path, init) => {
      if (init?.method === 'POST' && path.value === '/rest/api/3/issue' && creates++ === 0) return { ok: false, status: 400, text: async () => '{"errors":{"duedate":"Due date is not allowed.","assignee":"Field cannot be set."}}' };
      return original(path, init);
    };
    const result = await approveWith(deps, action, { assignee: 'assignee-7', dueDate: '2026-12-09' });
    expect(result.ok).toBe(true);
    expect(result.message).not.toContain('Jira would not assign');
    expect(result.message).toContain('Jira would not take the due date (Due date is not allowed)');
    expect(result.message).toContain("Jira doesn't let you set an assignee");
    expect(followUps()).toEqual([expect.objectContaining({ assignee: null, dueDate: null })]);
  });

  it('a retry after a failed create uses the assignee and date stored at approval', async () => {
    const { deps, atl, action, followUps } = await proposedOne();
    // The create itself fails once (the create screen is read first, on a path that starts the same).
    const original = atl.jira;
    let creates = 0;
    atl.jira = async (path, init) => {
      if (init?.method === 'POST' && path.value === '/rest/api/3/issue' && creates++ === 0) return { ok: false, status: 500, text: async () => '{"errorMessages":["Internal error"]}' };
      return original(path, init);
    };
    const first = await approveWith(deps, action, { assignee: 'assignee-7', dueDate: '2026-12-09' });
    expect(first.ok).toBe(false);
    expect(followUps()).toHaveLength(0);
    const retry = await runCreateIssue({ actionId: action.actionId }, 'approver-2', later(deps));
    expect(retry).toMatchObject({ ok: true, message: null });
    expect(followUps()).toEqual([expect.objectContaining({ assignee: 'assignee-7', dueDate: '2026-12-09' })]);
  });
});

// Phase 6, task 5's done-when: approving with an assignee and a due date creates the issue with both; the
// Remediation section shows Jira's live status, Done once the issue is moved to Done in Jira, and Overdue
// for one past its date. Jira is read as the viewer: an issue they can't see shows only Credenza's side.
describe('Remediation', () => {
  async function story() {
    const s = await setup();
    const [limit, income, exceptions] = (await proposeAll(s.deps, s.finding.findingId)).actions;
    const today = s.deps.now().toISOString().slice(0, 10);
    expect(await runApprove({ actionId: limit!.actionId, title: limit!.title, description: limit!.description, assignee: 'assignee-7', dueDate: '2099-12-31' }, 'approver-1', s.deps)).toMatchObject({ ok: true });
    expect(await runApprove({ actionId: income!.actionId, title: income!.title, description: income!.description, assignee: 'approver-1', dueDate: '2026-11-30' }, 'approver-1', s.deps)).toMatchObject({ ok: true });
    expect(await runReject({ actionId: exceptions!.actionId }, 'approver-1', s.deps)).toMatchObject({ ok: true });
    const rdeps = { runner: s.db.runner, atl: s.atl, hasScopes: () => true, now: s.deps.now, log: () => undefined };
    return { ...s, rdeps, today, limit: limit!, income: income!, exceptions: exceptions! };
  }
  const readyView = (v: Awaited<ReturnType<typeof readRemediation>>) => {
    if (v.outcome !== 'READY') throw new Error('expected READY');
    return v;
  };

  it("shows Jira's live status, Done once moved to Done, and Overdue for one past its date", async () => {
    const { rdeps, atl, followUps, limit, income, exceptions, finding } = await story();
    const issues = followUps();
    expect(issues.map((i) => [i.assignee, i.dueDate])).toEqual([
      ['assignee-7', '2099-12-31'],
      ['approver-1', '2026-11-30'],
    ]);
    let view = readyView(await readRemediation(rdeps));
    const row = (id: string) => view.rows.find((r) => r.actionId === id)!;
    expect(view.rows).toHaveLength(3);
    expect(row(limit.actionId)).toMatchObject({ findingId: finding.findingId, investigation: 'Channel: Web, Risk band: C, Income: Not verified', status: 'CREATED', jiraKey: issues[0]!.key, jira: { state: 'READ', status: 'To Do', category: 'new' }, assignee: 'assignee-7', dueDate: '2099-12-31', overdue: false, done: false });
    expect(row(income.actionId)).toMatchObject({ jira: { state: 'READ', category: 'new' }, dueDate: '2026-11-30', overdue: true });
    expect(row(exceptions.actionId)).toMatchObject({ status: 'REJECTED', jira: { state: 'NO_ISSUE' }, assignee: null, dueDate: null, overdue: false });
    expect(view.counts).toEqual({ openInJira: 2, overdue: 1, done: 0, waiting: 0 });
    // One bulk fetch, as the viewer, of the two issues' status, assignee and due date.
    const fetches = atl.calls.filter((c) => c.path === '/rest/api/3/issue/bulkfetch');
    expect(fetches.at(-1)!.body).toEqual({ issueIdsOrKeys: expect.arrayContaining([issues[0]!.key, issues[1]!.key]), fields: ['status', 'assignee', 'duedate'] });

    // Moved to Done in Jira, and reassigned there: Remediation shows Jira's side.
    issues[1]!.status = { name: 'Done', category: 'done' };
    issues[0]!.status = { name: 'In Progress', category: 'indeterminate' };
    issues[0]!.assignee = 'someone-else';
    view = readyView(await readRemediation(rdeps));
    expect(row(income.actionId)).toMatchObject({ jira: { state: 'READ', status: 'Done', category: 'done' }, done: true, overdue: false });
    expect(row(limit.actionId)).toMatchObject({ jira: { state: 'READ', status: 'In Progress', category: 'indeterminate' }, assignee: 'someone-else' });
    expect(view.counts).toEqual({ openInJira: 1, overdue: 0, done: 1, waiting: 0 });
    // Reads only.
    expect(atl.writes().filter((c) => c.path !== '/rest/api/3/issue')).toEqual([]);
  });

  it("shows only Credenza's side of an issue the viewer can't see, or when Jira can't be read", async () => {
    const { rdeps, atl, followUps, income, limit } = await story();
    atl.hidden.add(followUps()[1]!.key);
    let view = readyView(await readRemediation(rdeps));
    expect(view.rows.find((r) => r.actionId === income.actionId)).toMatchObject({ jira: { state: 'HIDDEN' }, assignee: 'approver-1', dueDate: '2026-11-30', overdue: false });
    expect(view.jiraNote).toBeNull();

    atl.failNext = { path: '/rest/api/3/issue/bulkfetch', status: 503 };
    view = readyView(await readRemediation(rdeps));
    expect(view.rows.find((r) => r.actionId === limit.actionId)).toMatchObject({ jira: { state: 'UNREAD' }, assignee: 'assignee-7', dueDate: '2099-12-31' });
    expect(view.jiraNote).toMatch(/^Jira refused to read the follow-up issues.*Their Jira status isn't shown\.$/);
    expect(view.counts.openInJira).toBe(0);

    view = readyView(await readRemediation({ ...rdeps, hasScopes: () => false }));
    expect(view.jiraNote).toMatch(/upgrading the app/);
  });

  it('lists a follow-up waiting for a decision, with nothing asked of Jira when no issue exists', async () => {
    const s = await setup();
    await proposeAll(s.deps, s.finding.findingId);
    s.atl.calls = [];
    const view = readyView(await readRemediation({ runner: s.db.runner, atl: s.atl, hasScopes: () => true, now: s.deps.now, log: () => undefined }));
    expect(view.counts).toEqual({ openInJira: 0, overdue: 0, done: 0, waiting: 3 });
    expect(view.rows.every((r) => r.jira.state === 'NO_ISSUE')).toBe(true);
    expect(s.atl.calls).toEqual([]);
    expect(view.more).toBe(false);
  });
});
