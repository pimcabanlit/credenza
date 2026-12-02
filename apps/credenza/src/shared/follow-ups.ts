// The follow-up project (docs/build-plan.md, Phase 3 task 6): the Jira project and issue type that
// approved follow-ups become issues in. A Jira admin picks them once on Credenza admin; Credenza
// creates no project.

/** Kept in Forge KVS (src/follow-ups/settings.ts). Every value came from Jira when it was saved. */
export interface FollowUpProject {
  projectId: string;
  projectKey: string;
  projectName: string;
  issueTypeId: string;
  issueTypeName: string;
  /** Account id of the admin who saved it, and when (ISO, UTC). */
  savedBy: string;
  savedAt: string;
}

export interface FollowUpProjectChoice {
  key: string;
  name: string;
  /** The project's standard issue types: not sub-tasks, not epics. */
  issueTypes: Array<{ id: string; name: string }>;
  /** Task when the project has it, otherwise its first standard type. */
  defaultIssueTypeId: string | null;
}

export interface FollowUpProjectView {
  /** READY when the projects could be listed; FAILED says why in `message`. */
  state: 'READY' | 'FAILED';
  message: string | null;
  /** The projects the admin can create issues in, with at least one standard issue type, by name. */
  projects: FollowUpProjectChoice[];
  /** True when Jira has more than the 50 listed. */
  truncated: boolean;
  saved: FollowUpProject | null;
  /** Whether the viewer is the admin who saved it. */
  savedByYou: boolean;
}

export interface SaveFollowUpProjectRequest {
  projectKey: string;
  issueTypeId: string;
}

export interface SaveFollowUpProjectResult {
  ok: boolean;
  /** Why it was not saved, in plain words, when `ok` is false. */
  message: string | null;
  saved: FollowUpProject | null;
}
