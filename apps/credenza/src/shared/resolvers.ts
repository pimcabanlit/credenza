// The resolver functions behind each page, shared by the resolvers and the UI Kit frontend, so a
// mismatch between what a page sends and what its resolver returns fails the type check.

import type { RunSetupAgainResult, SetupStatus } from './setup';

/** The Jira global page (Apps > Credenza). */
export type GlobalPageResolvers = {
  getStatus: () => SetupStatus;
};

/** The admin page (Jira settings > Apps > Credenza admin). Every write checks Administer Jira. */
export type AdminPageResolvers = {
  getStatus: () => SetupStatus;
  runSetupAgain: () => RunSetupAgainResult;
};
