// The admin page's follow-up project in words. Pure, so the tests read the same sentences the page shows.

import type { FollowUpProject, FollowUpProjectView } from '../shared/follow-ups';
import { isoWhen } from './sample-text';

/** Under the section's heading. */
export const FOLLOW_UP_INTRO = 'Approved follow-ups become issues in this project, created as the person who approves them. Credenza creates no project.';

/** When the admin can create issues in no project with a standard issue type. */
export const NO_PROJECTS = 'There is no Jira project you can create issues in. Create one in Jira, then come back here.';

/** Under the pickers when Jira listed only the first 50. */
export const ONLY_FIFTY = 'Only the first 50 projects are listed.';

/** The project as people read it: "Legal Team (LEO)". */
export const projectLabel = (p: { projectName: string; projectKey: string }) => `${p.projectName} (${p.projectKey})`;

/** What is saved, under the Save button. */
export function savedLine(saved: FollowUpProject, byYou: boolean, timeZone?: string): string {
  return `Follow-ups go to ${projectLabel(saved)} as ${saved.issueTypeName}. Saved by ${byYou ? 'you' : 'another Jira admin'}, ${isoWhen(saved.savedAt, timeZone)}.`;
}

/** Whether the picks differ from what is saved, so Save has something to do. */
export function changed(view: Pick<FollowUpProjectView, 'saved'>, projectKey: string | undefined, issueTypeId: string | undefined): boolean {
  if (!projectKey || !issueTypeId) return false;
  return view.saved?.projectKey !== projectKey || view.saved.issueTypeId !== issueTypeId;
}
