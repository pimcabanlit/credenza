// The resolver functions behind each page, shared by the resolvers and the UI Kit frontend, so a
// mismatch between what a page sends and what its resolver returns fails the type check.

import type { BookStatus, LoadBookResult } from './book';
import type { RunSetupAgainResult, SetupStatus } from './setup';

/** The Jira global page (Apps > Credenza): read-only. */
export type GlobalPageResolvers = {
  getStatus: () => SetupStatus;
  getBook: () => BookStatus;
};

/** The admin page (Jira settings > Apps > Credenza admin). Every write checks Administer Jira. */
export type AdminPageResolvers = {
  getStatus: () => SetupStatus;
  getBook: () => BookStatus;
  runSetupAgain: () => RunSetupAgainResult;
  loadBook: () => LoadBookResult;
};
