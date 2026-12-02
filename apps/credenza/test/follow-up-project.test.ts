// The admin page's follow-up project (docs/build-plan.md, Phase 3 task 6) against a fake Jira: the
// projects an admin can pick with their standard issue types, saved as Jira says they are, refused for
// anyone but an admin and for any pick Jira doesn't back, a site with no project, and the page's words.

import { describe, expect, it } from 'vitest';
import { canCreateIssues, standardTypes } from '../src/atlassian/jira';
import { followUpProjectView, saveFollowUpProject, type FollowUpProjectDeps } from '../src/follow-ups/settings';
import { changed, NO_PROJECTS, savedLine } from '../src/frontend/follow-up-text';
import type { FollowUpProject } from '../src/shared/follow-ups';
import { FakeAtlassian } from './support/fake-atlassian';

function setup(options: { admin?: boolean } = {}) {
  const atl = new FakeAtlassian();
  let stored: FollowUpProject | null = null;
  const lines: string[] = [];
  const deps: FollowUpProjectDeps = {
    atl,
    isAdmin: async () => options.admin ?? true,
    store: {
      read: async () => (stored ? structuredClone(stored) : null),
      save: async (p) => {
        stored = structuredClone(p);
      },
    },
    now: () => new Date('2026-12-02T01:14:00Z'),
    log: (l) => lines.push(l),
  };
  return { atl, deps, lines, stored: () => stored };
}

const RISK_TASK: FollowUpProject = {
  projectId: '10000',
  projectKey: 'RISK',
  projectName: 'Credit risk',
  issueTypeId: '10001',
  issueTypeName: 'Task',
  savedBy: 'admin-1',
  savedAt: '2026-12-02T01:14:00.000Z',
};

describe('what the admin page offers', () => {
  it('lists the projects with their standard issue types, Task picked first when there is one', async () => {
    const { deps, atl } = setup();
    const view = await followUpProjectView(deps, 'admin-1');
    expect(view).toEqual({
      state: 'READY',
      message: null,
      projects: [
        { key: 'RISK', name: 'Credit risk', issueTypes: [{ id: '10001', name: 'Task' }], defaultIssueTypeId: '10001' },
        { key: 'OPS', name: 'Operations', issueTypes: [{ id: '10011', name: 'Story' }], defaultIssueTypeId: '10011' },
      ],
      truncated: false,
      saved: null,
      savedByYou: false,
    });
    // Only the projects the admin can create issues in are asked for.
    expect(atl.calls[0]?.path).toContain('action=create');
    expect(atl.writes()).toEqual([]);
  });

  it('leaves out a project with no standard issue type, and says so when none is left', async () => {
    const { deps, atl } = setup();
    atl.projects = [{ id: '10020', key: 'EPX', name: 'Epics only', issueTypes: [{ id: '10021', name: 'Epic', subtask: false, hierarchyLevel: 1 }] }];
    const view = await followUpProjectView(deps, 'admin-1');
    expect(view.projects).toEqual([]);
    expect(view.state).toBe('READY');
    expect(NO_PROJECTS).toBe('There is no Jira project you can create issues in. Create one in Jira, then come back here.');
  });

  it("says why when Jira can't list the projects", async () => {
    const { deps, atl, lines } = setup();
    atl.failNext = { path: '/project/search', status: 500 };
    const view = await followUpProjectView(deps, 'admin-1');
    expect(view).toMatchObject({ state: 'FAILED', message: 'Jira refused to list the projects: Something went wrong', projects: [] });
    expect(lines[0]).toContain('Could not list the projects');
  });

  it('shows what was saved, and whether the viewer saved it', async () => {
    const { deps } = setup();
    await saveFollowUpProject(deps, { projectKey: 'RISK', issueTypeId: '10001' }, 'admin-1');
    expect(await followUpProjectView(deps, 'admin-1')).toMatchObject({ saved: RISK_TASK, savedByYou: true });
    expect(await followUpProjectView(deps, 'admin-2')).toMatchObject({ saved: RISK_TASK, savedByYou: false });
  });
});

describe('saving the follow-up project', () => {
  it('stores the project and issue type as Jira has them, and replaces it on a second save', async () => {
    const { deps, stored, atl } = setup();
    expect(await saveFollowUpProject(deps, { projectKey: 'RISK', issueTypeId: '10001' }, 'admin-1')).toEqual({ ok: true, message: null, saved: RISK_TASK });
    expect(stored()).toEqual(RISK_TASK);
    // Read again as the admin, and the Create issues permission asked of Jira; nothing written to Jira.
    expect(atl.calls.map((c) => `${c.method} ${c.path.split('?')[0]}`)).toEqual(['GET /rest/api/3/project/RISK', 'GET /rest/api/3/mypermissions']);
    expect(atl.writes()).toEqual([]);

    const again = await saveFollowUpProject(deps, { projectKey: 'OPS', issueTypeId: '10011' }, 'admin-2');
    expect(again.ok).toBe(true);
    expect(stored()).toEqual({ projectId: '10010', projectKey: 'OPS', projectName: 'Operations', issueTypeId: '10011', issueTypeName: 'Story', savedBy: 'admin-2', savedAt: RISK_TASK.savedAt });
  });

  it('takes nothing from the request but the project key and the issue type id', async () => {
    const { deps, stored } = setup();
    const forged = { projectKey: 'RISK', issueTypeId: '10001', projectName: '<b>Forged</b>', projectId: '666', issueTypeName: 'Forged', savedBy: 'someone-else' };
    expect((await saveFollowUpProject(deps, forged, 'admin-1')).ok).toBe(true);
    expect(stored()).toEqual(RISK_TASK);
  });

  it('is refused for anyone but a Jira admin, and nothing is read or stored', async () => {
    const { deps, stored, atl } = setup({ admin: false });
    expect(await saveFollowUpProject(deps, { projectKey: 'RISK', issueTypeId: '10001' }, 'user-1')).toEqual({
      ok: false,
      message: 'Only a Jira admin can choose the follow-up project.',
      saved: null,
    });
    expect(stored()).toBeNull();
    expect(atl.calls).toEqual([]);
  });

  it('refuses a request it cannot read', async () => {
    const { deps, stored, atl } = setup();
    const cases: Array<[unknown, string]> = [
      [null, 'Choose a Jira project.'],
      ['RISK', 'Choose a Jira project.'],
      [{ projectKey: 'risk', issueTypeId: '10001' }, 'Choose a Jira project.'],
      [{ projectKey: 'RISK/../X', issueTypeId: '10001' }, 'Choose a Jira project.'],
      [{ projectKey: 'RISK' }, 'Choose an issue type.'],
      [{ projectKey: 'RISK', issueTypeId: 10001 }, 'Choose an issue type.'],
      [{ projectKey: 'RISK', issueTypeId: '10001?x=1' }, 'Choose an issue type.'],
    ];
    for (const [request, message] of cases) expect(await saveFollowUpProject(deps, request, 'admin-1')).toEqual({ ok: false, message, saved: null });
    expect(await saveFollowUpProject(deps, { projectKey: 'RISK', issueTypeId: '10001' }, null)).toMatchObject({ ok: false, message: 'Credenza could not tell who you are. Reload the page and try again.' });
    expect(stored()).toBeNull();
    expect(atl.calls).toEqual([]);
  });

  it("refuses a project Jira can't find, an issue type from elsewhere, and a project the admin can't create issues in", async () => {
    const { deps, stored, atl } = setup();
    expect(await saveFollowUpProject(deps, { projectKey: 'NOPE', issueTypeId: '10001' }, 'admin-1')).toMatchObject({
      ok: false,
      message: "Jira could not find the project NOPE, or you can't see it.",
    });
    // OPS's type in RISK, then RISK's sub-task and epic: none is one of RISK's standard types.
    for (const issueTypeId of ['10011', '10003', '10002']) {
      expect(await saveFollowUpProject(deps, { projectKey: 'RISK', issueTypeId }, 'admin-1')).toMatchObject({ ok: false, message: "Choose one of Credit risk's issue types." });
    }
    atl.cannotCreate.add('10000');
    expect(await saveFollowUpProject(deps, { projectKey: 'RISK', issueTypeId: '10001' }, 'admin-1')).toMatchObject({
      ok: false,
      message: "You can't create issues in Credit risk. Choose a project you can create issues in.",
    });
    expect(stored()).toBeNull();
  });

  it('keeps what was saved before when a new pick is refused, and says why Jira failed', async () => {
    const { deps, stored, atl, lines } = setup();
    await saveFollowUpProject(deps, { projectKey: 'RISK', issueTypeId: '10001' }, 'admin-1');
    atl.failNext = { path: '/project/OPS', status: 503, body: { errorMessages: ['Jira is busy'] } };
    expect(await saveFollowUpProject(deps, { projectKey: 'OPS', issueTypeId: '10011' }, 'admin-1')).toEqual({
      ok: false,
      message: 'Jira refused to read the project you chose: Jira is busy',
      saved: RISK_TASK,
    });
    expect(stored()).toEqual(RISK_TASK);
    expect(lines.some((l) => l.startsWith('Could not save the follow-up project'))).toBe(true);
  });
});

describe('Jira calls', () => {
  it('keeps the standard issue types only, with their names', () => {
    expect(
      standardTypes([
        { id: '1', name: 'Task', subtask: false, hierarchyLevel: 0 },
        { id: '2', name: 'Sub-task', subtask: true, hierarchyLevel: -1 },
        { id: '3', name: 'Epic', subtask: false, hierarchyLevel: 1 },
        { id: '4', name: 'Bug' },
        { id: 'x', name: 'Not an id' },
        { id: '5', name: '' },
      ]),
    ).toEqual([
      { id: '1', name: 'Task' },
      { id: '4', name: 'Bug' },
      { id: '5', name: '5' },
    ]);
  });

  it("asks Jira whether the user can create issues, and a project they can't see is a no", async () => {
    const atl = new FakeAtlassian();
    expect(await canCreateIssues(atl, '10000')).toBe(true);
    expect(atl.calls[0]?.path).toBe('/rest/api/3/mypermissions?projectId=10000&permissions=CREATE_ISSUES');
    atl.cannotCreate.add('10000');
    expect(await canCreateIssues(atl, '10000')).toBe(false);
    expect(await canCreateIssues(atl, '99999')).toBe(false);
    expect(await canCreateIssues(atl, '10000&permissions=ADMINISTER')).toBe(false);
    expect(atl.calls).toHaveLength(3);
  });
});

describe("the page's words", () => {
  it('says where follow-ups go, who saved it and when', () => {
    expect(savedLine(RISK_TASK, true, 'Asia/Manila')).toBe('Follow-ups go to Credit risk (RISK) as Task. Saved by you, Dec 2, 2026, 9:14 AM.');
    expect(savedLine(RISK_TASK, false, 'UTC')).toBe('Follow-ups go to Credit risk (RISK) as Task. Saved by another Jira admin, Dec 2, 2026, 1:14 AM.');
  });

  it('offers Save only when the picks differ from what is saved', () => {
    expect(changed({ saved: null }, undefined, undefined)).toBe(false);
    expect(changed({ saved: null }, 'RISK', undefined)).toBe(false);
    expect(changed({ saved: null }, 'RISK', '10001')).toBe(true);
    expect(changed({ saved: RISK_TASK }, 'RISK', '10001')).toBe(false);
    expect(changed({ saved: RISK_TASK }, 'OPS', '10011')).toBe(true);
  });
});
