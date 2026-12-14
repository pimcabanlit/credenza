// The resolver functions behind each page, shared by the resolvers and the UI Kit frontend, so a
// mismatch between what a page sends and what its resolver returns fails the type check.

import type { AccessView } from './access';
import type { BookStatus, LoadBookResult } from './book';
import type { ExplanationView } from './explanation';
import type {
  ApproveFollowUpRequest,
  FollowUpProjectView,
  FollowUpsResult,
  FollowUpsView,
  ProposeFollowUpsRequest,
  SaveFollowUpProjectRequest,
  SaveFollowUpProjectResult,
} from './follow-ups';
import type { ActivityView, DecisionHistoryView, DecisionResult, InvestigationStatus } from './decisions';
import type { AnalysisView, CurvesView, DrillDownRequest, DrillDownView, ExplainView, FindingPage, FindingsList, RelatedWorkView, SaveFindingResult, Viewer } from './investigation';
import type { IssueContextView } from './issue-context';
import type { CdrGridResult, PortfolioView, RowsRequest, RowsView } from './portfolio';
import type { RemediationView } from './remediation';
import type { AddSampleRequest, AddSampleResult, SampleView } from './sample';
import type { RunSetupAgainResult, SetupStatus } from './setup';
import type { TestSetResult, TestSetView } from './test-set';

/**
 * The Jira global page (Apps > Credenza). Its writes: saving a finding and its follow-ups, to
 * Credenza's own tables, and an approved follow-up's Jira issue, created as the person who approved it.
 */
export type GlobalPageResolvers = {
  /** Whether the viewer may open Credenza (D4). The only resolver that doesn't need that first. */
  getAccess: () => AccessView;
  getStatus: () => SetupStatus;
  getBook: () => BookStatus;
  /** The cohort curves, once the latest load is DONE. */
  getCurves: () => CurvesView;
  /** Whether the viewer is a Jira admin, for the empty state's way to the admin page. */
  getViewer: () => Viewer;
  /** The Portfolio overview, as of the book's last month, once the latest load is DONE. Reads only. */
  getPortfolioOverview: () => PortfolioView;
  /** CDR at 12 months by product and risk band for another year of cohorts. Reads only. */
  getCdrGrid: (request: { group: string }) => CdrGridResult;
  /** The rows behind one of the overview's figures. Reads only. */
  getPortfolioRows: (request: RowsRequest) => RowsView;
  /** The drill-down for two groups of cohorts at one month on book, run when the page asks. */
  drillDown: (request: DrillDownRequest) => DrillDownView;
  /** Runs the drill-down for these picks again on the server and saves the segment it ends on. */
  saveFinding: (request: DrillDownRequest) => SaveFindingResult;
  listFindings: () => FindingsList;
  getFinding: (request: { findingId: string }) => FindingPage;
  /** The drill-down for an investigation's own cohorts and month, run again on the book loaded now. Reads only. */
  getAnalysis: (request: { findingId: string }) => AnalysisView;
  /** An investigation's activity, oldest first: its decision log, and what its rows say where the log has no event. Reads only, but for finishing a change that stopped half way. */
  getActivity: (request: { findingId: string }) => ActivityView;
  /** Every follow-up across investigations, with its issue's status, assignee and due date read from Jira as the viewer. Reads only. */
  getRemediation: () => RemediationView;
  getDecisionHistory: (request: { findingId?: string }) => DecisionHistoryView;
  /**
   * Confirms, dismisses, closes or reopens an investigation, with a written reason. Who decides is the platform's
   * account, checked with Jira as an approver is; the evidence the event holds is read by the server.
   */
  changeInvestigationStatus: (request: { findingId: string; to: InvestigationStatus; reason: string }) => DecisionResult;
  /** Takes the investigation (`take`) or gives it up: the owner becomes the caller or nobody, never an account from the page. */
  changeInvestigationOwner: (request: { findingId: string; take: boolean }) => DecisionResult;
  /** The policies and exceptions behind a finding: SQL, then Confluence and Jira searched as the viewer. Stores the links found. */
  explainFinding: (request: { findingId: string }) => ExplainView;
  /** What Teamwork Graph links to a finding's policy pages, exception tickets and follow-up issues, read as the viewer. Keeps none of the graph's answer; runs Explain first when the finding has no pages or tickets yet. */
  getRelatedWork: (request: { findingId: string }) => RelatedWorkView;
  /** The agent's newest explanation of a finding, with each number checked against what its actions returned. */
  getExplanation: (request: { findingId: string }) => ExplanationView;
  /** A finding's follow-ups: the drafts not yet proposed, the proposals, and whether the viewer can approve. */
  getFollowUps: (request: { findingId: string }) => FollowUpsView;
  /** Saves the drafts kept, as edited, as PROPOSED. A draft proposed before keeps its first row. */
  proposeFollowUps: (request: ProposeFollowUpsRequest) => FollowUpsResult;
  /**
   * PROPOSED to APPROVED with the text as approved, the assignee and the due date, then the Jira issue, as the
   * viewer, with the assignee and due date where the create screen takes them.
   */
  approveFollowUp: (request: ApproveFollowUpRequest) => FollowUpsResult;
  /** PROPOSED to REJECTED. Nothing is created. */
  rejectFollowUp: (request: { actionId: string }) => FollowUpsResult;
  /** An approved follow-up whose issue wasn't created: finds the one made before, or creates it. */
  createFollowUpIssue: (request: { actionId: string }) => FollowUpsResult;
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
  /** The agent test set's fourteen questions with their latest results. */
  getTestSet: () => TestSetView;
  /** Records the time a question is asked, before the page opens it in Rovo. */
  askTestCase: (request: { caseId: string }) => TestSetResult;
  /** Scores a pasted answer against the asker's agent steps since then. */
  scoreTestCase: (request: { caseId: string; answer: string }) => TestSetResult;
};

/**
 * The Credenza panel on a follow-up issue (Jira's issue view, `jira:issueContext`). Reads only. The issue is
 * the one the panel is drawn on, from the platform's context; the page sends nothing.
 */
export type IssueContextResolvers = {
  getIssueContext: () => IssueContextView;
};
