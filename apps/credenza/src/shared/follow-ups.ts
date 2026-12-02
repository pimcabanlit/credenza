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

// A finding's follow-ups (docs/build-plan.md, Phase 3 task 7): drafts written in code, proposed by
// anyone who can open Credenza, then approved or rejected by someone who can create issues in the
// follow-up project. Only an approved one becomes a Jira issue, created as that person.

export type FollowUpStatus = 'PROPOSED' | 'APPROVED' | 'REJECTED' | 'CREATED';

/** A follow-up drafted in code, not yet proposed. */
export interface FollowUpDraftView {
  /** POLICY_LIMIT, INCOME_CHECKS, EXCEPTIONS or POLICY_REVIEW. */
  draft: string;
  title: string;
  description: string;
}

/** A proposed follow-up as stored. Its title and description are a person's text: shown as text only. */
export interface FollowUpView {
  actionId: string;
  title: string;
  description: string;
  draft: string | null;
  status: FollowUpStatus;
  jiraKey: string | null;
  /** The issue's address on this site, once created. */
  href: string | null;
  proposedBy: string | null;
  /** UTC, `YYYY-MM-DD HH:MM:SS`. */
  proposedAt: string | null;
  /** Who approved or rejected it, and when. */
  decidedBy: string | null;
  decidedAt: string | null;
  /** Whether its title is still Credenza's draft for its kind, word for word, from the book loaded now. */
  asDrafted: boolean;
  /** Who the work goes to and when it is due, as approved (Phase 6, task 5); null when none was picked. */
  assignee: string | null;
  /** `YYYY-MM-DD`. */
  dueDate: string | null;
}

/** Whether Jira's create screen for the follow-up project's issue type takes each field; null when Jira couldn't be asked. */
export type CreateFieldsView = { assignee: boolean; dueDate: boolean } | null;

/** Whether the viewer can approve and reject here, and if not, why. */
export type ApproveState =
  /** `fields` is asked of Jira only while something waits for a decision. */
  | { state: 'READY'; fields?: CreateFieldsView }
  /** No follow-up project is saved; a Jira admin picks it in Credenza admin. */
  | { state: 'NO_PROJECT'; isAdmin: boolean }
  /** The viewer can't create issues in the follow-up project. */
  | { state: 'NO_PERMISSION' }
  /** The installed version hasn't been granted write:jira-work yet. */
  | { state: 'SCOPES_PENDING' }
  | { state: 'FAILED'; message: string };

export type FollowUpsView =
  | { outcome: 'NO_SETUP' }
  | { outcome: 'NOT_FOUND' }
  | {
      outcome: 'READY';
      /** Where approved follow-ups go, or null until a Jira admin picks it. */
      project: { projectKey: string; projectName: string; issueTypeName: string } | null;
      approve: ApproveState;
      /** The drafts not yet proposed. */
      drafts: FollowUpDraftView[];
      /** Why no drafts can be written now (no book loaded, say), in plain words; null when they can. */
      draftsBlocked: string | null;
      /** The proposed follow-ups, in the order proposed. */
      actions: FollowUpView[];
      more: boolean;
    };

export interface ProposeFollowUpsRequest {
  findingId: string;
  /** The drafts kept, as edited. */
  drafts: Array<{ draft: string; title: string; description: string }>;
}

export interface ApproveFollowUpRequest {
  actionId: string;
  /** The text as approved, which may have been edited in the dialog. */
  title: string;
  description: string;
  /** Who the issue is assigned to, an Atlassian account id from the picker; absent or empty for nobody. */
  assignee?: string | null;
  /** When it is due, `YYYY-MM-DD`; absent or empty for no date. */
  dueDate?: string | null;
}

/**
 * What each write answers: whether it did what was asked, in plain words why not (or, when it did, what
 * Jira left out, such as a due date its create screen has no field for), and the tab as it is now.
 */
export interface FollowUpsResult {
  ok: boolean;
  message: string | null;
  view: FollowUpsView;
}
