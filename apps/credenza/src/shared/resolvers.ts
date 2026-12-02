// The resolver functions behind each page, shared by the resolvers and the UI Kit frontend, so a
// mismatch between what a page sends and what its resolver returns fails the type check.

import type { BookStatus, LoadBookResult } from './book';
import type { FollowUpProjectView, SaveFollowUpProjectRequest, SaveFollowUpProjectResult } from './follow-ups';
import type { CurvesView, DrillDownRequest, DrillDownView, ExplainView, FindingPage, FindingsList, SaveFindingResult, Viewer } from './investigation';
import type { AddSampleRequest, AddSampleResult, SampleView } from './sample';
import type { RunSetupAgainResult, SetupStatus } from './setup';

/** The Jira global page (Apps > Credenza). Its one write is saving a finding, to Credenza's own table. */
export type GlobalPageResolvers = {
  getStatus: () => SetupStatus;
  getBook: () => BookStatus;
  /** The cohort curves, once the latest load is DONE. */
  getCurves: () => CurvesView;
  /** Whether the viewer is a Jira admin, for the empty state's way to the admin page. */
  getViewer: () => Viewer;
  /** The drill-down for two groups of cohorts at one month on book, run when the page asks. */
  drillDown: (request: DrillDownRequest) => DrillDownView;
  /** Runs the drill-down for these picks again on the server and saves the segment it ends on. */
  saveFinding: (request: DrillDownRequest) => SaveFindingResult;
  listFindings: () => FindingsList;
  getFinding: (request: { findingId: string }) => FindingPage;
  /** The policies and exceptions behind a finding: SQL, then Confluence and Jira searched as the viewer. Stores the links found. */
  explainFinding: (request: { findingId: string }) => ExplainView;
};

/** The admin page (Jira settings > Apps > Credenza admin). Every write checks Administer Jira. */
export type AdminPageResolvers = {
  getStatus: () => SetupStatus;
  getBook: () => BookStatus;
  runSetupAgain: () => RunSetupAgainResult;
  loadBook: () => LoadBookResult;
  /** The sample policy pages and tickets: what a run makes, where it can go, what was added before. */
  getSampleContent: () => SampleView;
  /** One step of adding them, as the admin: the pages, or the next 25 tickets. The page calls it until done. */
  addSampleContent: (request: AddSampleRequest) => AddSampleResult;
  /** The Jira projects and issue types approved follow-ups can go to, and the one saved. */
  getFollowUpProject: () => FollowUpProjectView;
  /** Saves the follow-up project after checking it with Jira as the admin. */
  saveFollowUpProject: (request: SaveFollowUpProjectRequest) => SaveFollowUpProjectResult;
};
