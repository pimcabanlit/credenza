// The resolver functions behind each page, shared by the resolvers and the UI Kit frontend, so a
// mismatch between what a page sends and what its resolver returns fails the type check.

import type { BookStatus, LoadBookResult } from './book';
import type { CurvesView, DrillDownRequest, DrillDownView, Viewer } from './investigation';
import type { RunSetupAgainResult, SetupStatus } from './setup';

/** The Jira global page (Apps > Credenza): read-only. */
export type GlobalPageResolvers = {
  getStatus: () => SetupStatus;
  getBook: () => BookStatus;
  /** The cohort curves, once the latest load is DONE. */
  getCurves: () => CurvesView;
  /** Whether the viewer is a Jira admin, for the empty state's way to the admin page. */
  getViewer: () => Viewer;
  /** The drill-down for two groups of cohorts at one month on book, run when the page asks. */
  drillDown: (request: DrillDownRequest) => DrillDownView;
};

/** The admin page (Jira settings > Apps > Credenza admin). Every write checks Administer Jira. */
export type AdminPageResolvers = {
  getStatus: () => SetupStatus;
  getBook: () => BookStatus;
  runSetupAgain: () => RunSetupAgainResult;
  loadBook: () => LoadBookResult;
};
