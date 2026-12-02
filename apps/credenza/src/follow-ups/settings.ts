// The follow-up project (docs/build-plan.md, Phase 3 task 6): a Jira admin picks, on Credenza admin, the
// Jira project and issue type that approved follow-ups become issues in. Credenza creates no project.
// Saving is checked on the server: Administer Jira, then the project read again from Jira as the admin,
// the issue type one of its standard types, and the admin allowed to create issues in it. Nothing in the
// request is stored as sent: the ids and names come from Jira.

import { canCreateIssues, listProjects, PROJECT_KEY, projectByKey } from '../atlassian/jira';
import { failureText, rethrowAuth, type Atlassian } from '../atlassian/client';
import type { FollowUpProject, FollowUpProjectView, SaveFollowUpProjectResult } from '../shared/follow-ups';
import type { FollowUpProjectStore } from './store';

export interface FollowUpProjectDeps {
  atl: Atlassian;
  isAdmin: () => Promise<boolean>;
  store: FollowUpProjectStore;
  now: () => Date;
  log: (line: string) => void;
}

const ISSUE_TYPE_ID = /^\d{1,20}$/;

/** What the admin page shows: the projects to pick from, and what was saved. */
export async function followUpProjectView(deps: FollowUpProjectDeps, accountId: string | null): Promise<FollowUpProjectView> {
  const saved = await deps.store.read();
  const savedByYou = saved !== null && accountId !== null && saved.savedBy === accountId;
  try {
    const { projects, truncated } = await listProjects(deps.atl);
    return {
      state: 'READY',
      message: null,
      projects: projects
        .filter((p) => p.issueTypes.length > 0)
        .map((p) => ({ key: p.key, name: p.name, issueTypes: p.issueTypes, defaultIssueTypeId: p.issueTypeId })),
      truncated,
      saved,
      savedByYou,
    };
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Could not list the projects: ${String(error)}`);
    return { state: 'FAILED', message: failureText('list the projects', error), projects: [], truncated: false, saved, savedByYou };
  }
}

const refused = (message: string, saved: FollowUpProject | null = null): SaveFollowUpProjectResult => ({ ok: false, message, saved });

/** Checks the request as sent by the page: nothing in it is trusted. */
function checkRequest(input: unknown): { projectKey: string; issueTypeId: string } | string {
  if (typeof input !== 'object' || input === null) return 'Choose a Jira project.';
  const { projectKey, issueTypeId } = input as { projectKey?: unknown; issueTypeId?: unknown };
  if (typeof projectKey !== 'string' || !PROJECT_KEY.test(projectKey)) return 'Choose a Jira project.';
  if (typeof issueTypeId !== 'string' || !ISSUE_TYPE_ID.test(issueTypeId)) return 'Choose an issue type.';
  return { projectKey, issueTypeId };
}

/** Saves the follow-up project, replacing the one saved before. */
export async function saveFollowUpProject(deps: FollowUpProjectDeps, input: unknown, accountId: string | null): Promise<SaveFollowUpProjectResult> {
  if (!(await deps.isAdmin())) return refused('Only a Jira admin can choose the follow-up project.');
  const request = checkRequest(input);
  if (typeof request === 'string') return refused(request);
  if (!accountId) return refused('Credenza could not tell who you are. Reload the page and try again.');
  const before = await deps.store.read();
  try {
    const project = await projectByKey(deps.atl, request.projectKey);
    if (!project) return refused(`Jira could not find the project ${request.projectKey}, or you can't see it.`, before);
    const type = project.issueTypes.find((t) => t.id === request.issueTypeId);
    if (!type) return refused(`Choose one of ${project.name}'s issue types.`, before);
    if (!(await canCreateIssues(deps.atl, project.id))) return refused(`You can't create issues in ${project.name}. Choose a project you can create issues in.`, before);
    const saved: FollowUpProject = {
      projectId: project.id,
      projectKey: project.key,
      projectName: project.name,
      issueTypeId: type.id,
      issueTypeName: type.name,
      savedBy: accountId,
      savedAt: deps.now().toISOString(),
    };
    await deps.store.save(saved);
    deps.log(`Follow-up project saved: ${saved.projectKey}, issue type ${saved.issueTypeId}`);
    return { ok: true, message: null, saved };
  } catch (error) {
    rethrowAuth(error);
    deps.log(`Could not save the follow-up project: ${String(error)}`);
    return refused(failureText('read the project you chose', error), before);
  }
}
