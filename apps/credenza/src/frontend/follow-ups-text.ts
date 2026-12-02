// The Follow-ups section's words (docs/architecture.md, "Act"), pure so they are tested in plain Node.
// Titles and descriptions are a person's text: the section shows them as text only.

import type { ApproveState, FollowUpStatus, FollowUpsView, FollowUpView } from '../shared/follow-ups';
import { dayText, whenText } from './book-text';

type Ready = Extract<FollowUpsView, { outcome: 'READY' }>;

export const STATUS: Record<FollowUpStatus, { text: string; appearance: 'default' | 'inprogress' | 'removed' | 'success' }> = {
  PROPOSED: { text: 'Proposed', appearance: 'default' },
  APPROVED: { text: 'Approved', appearance: 'inprogress' },
  REJECTED: { text: 'Rejected', appearance: 'removed' },
  CREATED: { text: 'Created', appearance: 'success' },
};

/** Where approved follow-ups go, or what is missing. */
export function projectLine(view: Pick<Ready, 'project'>): string {
  const p = view.project;
  return p
    ? `Approved follow-ups go to ${p.projectName} (${p.projectKey}) as ${p.issueTypeName}, created as the person who approves them.`
    : 'No follow-up project is saved yet, so follow-ups can be proposed but not approved.';
}

/** Why the viewer can't approve or reject here, or null when they can. */
export function approveNote(approve: ApproveState): { appearance: 'information' | 'warning'; text: string; toAdmin: boolean } | null {
  switch (approve.state) {
    case 'READY':
      return null;
    case 'NO_PROJECT':
      return approve.isAdmin
        ? { appearance: 'information', text: 'Pick the Jira project follow-ups go to in Credenza admin, under Follow-up project.', toAdmin: true }
        : { appearance: 'information', text: 'A Jira admin picks the Jira project follow-ups go to in Credenza admin. Until then they can be proposed, not approved.', toAdmin: false };
    case 'NO_PERMISSION':
      return { appearance: 'information', text: "You can't create issues in the follow-up project, so you can propose follow-ups but not approve or reject them.", toAdmin: false };
    case 'SCOPES_PENDING':
      return { appearance: 'warning', text: "Credenza's latest version needs new Jira permissions on this site. A site admin allows them by upgrading the app, then follow-ups can be approved.", toAdmin: false };
    case 'FAILED':
      return { appearance: 'warning', text: approve.message, toAdmin: false };
  }
}

/** The line above the drafts. */
export function draftsIntro(count: number): string {
  return count === 1
    ? '1 follow-up drafted from this finding. Edit it, then propose it.'
    : `${count} follow-ups drafted from this finding. Edit them or leave any out, then propose them.`;
}

/** What the Propose button says, for the drafts kept. */
export const proposeLabel = (kept: number) => (kept === 1 ? 'Propose 1 follow-up' : `Propose ${kept} follow-ups`);

/** Who did what, and when: the verb, then the account, then the time in the viewer's time zone. */
export function actionLines(a: FollowUpView, timeZone?: string): Array<{ verb: string; accountId: string | null; when: string | null }> {
  const lines = [{ verb: 'Proposed by', accountId: a.proposedBy, when: a.proposedAt ? whenText(a.proposedAt, timeZone) : null }];
  if (a.status !== 'PROPOSED') lines.push({ verb: a.status === 'REJECTED' ? 'Rejected by' : 'Approved by', accountId: a.decidedBy, when: a.decidedAt ? whenText(a.decidedAt, timeZone) : null });
  return lines;
}

/** Who the work goes to and when it is due, as approved: null when neither was picked. */
export function assignmentLine(a: Pick<FollowUpView, 'assignee' | 'dueDate'>): { assignee: string | null; text: string } | null {
  if (!a.assignee && !a.dueDate) return null;
  const due = a.dueDate ? `due ${dayText(a.dueDate)}` : 'no due date';
  return { assignee: a.assignee, text: a.assignee ? due : `Nobody assigned, ${due}` };
}

/**
 * What the approve dialog says about the assignee and due date before anyone approves: whether the follow-up
 * project's create screen takes each, as Jira answered. Null when it takes both.
 */
export function fieldsNote(view: Pick<Ready, 'project' | 'approve'>): string | null {
  const p = view.project;
  if (!p || view.approve.state !== 'READY') return null;
  const fields = view.approve.fields;
  if (fields === null) return "Credenza couldn't ask Jira which fields the create screen has. Both are sent, and Jira says if it refuses one.";
  if (!fields || (fields.assignee && fields.dueDate)) return null;
  const lacks = [fields.assignee ? null : 'an assignee', fields.dueDate ? null : 'a due date'].filter((x): x is string => x !== null);
  return `Jira doesn't let you set ${lacks.join(' or ')} when creating a ${p.issueTypeName} in ${p.projectName} (the create screen has no field for it, or you lack the permission), so the issue is made without ${lacks.length === 2 ? 'them' : 'it'}. Credenza keeps what you pick, and Remediation shows it.`;
}

/** A description's paragraphs, as written. */
export const paragraphs = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p !== '');

/** What the approve dialog says will happen. */
export function approveLead(view: Pick<Ready, 'project'>): string {
  const p = view.project;
  return p ? `Credenza creates a ${p.issueTypeName} in ${p.projectName} (${p.projectKey}), as you, with this title and text.` : '';
}

/** The section's line when there is nothing to show yet. */
export function emptyLine(view: Pick<Ready, 'drafts' | 'draftsBlocked' | 'actions'>): string | null {
  if (view.actions.length > 0 || view.drafts.length > 0) return null;
  return view.draftsBlocked ?? 'Every follow-up drafted from this finding has been proposed.';
}

/** The title and description limits the server holds them to, so the fields say so first. */
export const MAX_TITLE = 255;
export const MAX_DESCRIPTION = 5000;

/** Why an edited draft can't be sent yet, or null. The server checks again. */
export function editProblem(title: string, description: string): string | null {
  if (title.trim() === '') return 'Give the follow-up a title.';
  if (title.length > MAX_TITLE) return 'Keep the title to 255 characters.';
  if (description.trim() === '') return 'Give the follow-up a description.';
  if (description.length > MAX_DESCRIPTION) return 'Keep the description to 5,000 characters.';
  return null;
}
