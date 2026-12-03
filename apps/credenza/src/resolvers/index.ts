// The global page's resolver (Apps > Credenza). Its writes to Credenza's own tables: saving a finding,
// with figures the server computes, the links its Explain step found, and a finding's follow-ups as
// proposed, approved or rejected, and an investigation's status and owner with the decision log's event. Its one write outside the app: an approved follow-up's Jira issue,
// created as the person who approved it, after Jira says they may create issues in the follow-up
// project (src/investigation/follow-ups.ts). Otherwise Jira and Confluence are only searched, as the viewer.
// Every resolver but `getAccess` first checks that the viewer may open Credenza (D4, src/access/access.ts).

import { makeResolver, type Handlers } from '@forge/resolver';
import { requireAccess } from '../access/access';
import { forgeAccess, getAccess } from '../access/service';
import { getAnalysis } from '../investigation/analysis';
import { getCurves, getViewer } from '../investigation/curves';
import { changeInvestigationOwner, changeInvestigationStatus, getActivity } from '../investigation/decisions';
import { drillDown } from '../investigation/drilldown';
import { explainFinding } from '../investigation/explain';
import { getExplanation } from '../investigation/explanation';
import { approveFollowUp, createFollowUpIssue, getFollowUps, proposeFollowUps, rejectFollowUp } from '../investigation/follow-ups';
import { getFinding, listFindings, saveFinding } from '../investigation/findings';
import { getRelatedWork } from '../investigation/related';
import { getDecisionHistory } from '../investigation/history';
import { getCdrGrid, getPortfolioOverview, getPortfolioRows } from '../investigation/portfolio';
import { getRemediation } from '../investigation/remediation';
import { getBook } from '../seed/service';
import { getSetupStatus } from '../setup/service';
import type { GlobalPageResolvers } from '../shared/resolvers';

const accountOf = (context: { accountId?: unknown }) => (typeof context.accountId === 'string' ? context.accountId : null);

type Handler = (request: never) => unknown;

/**
 * Every handler but those named in `open`, behind the access check: it runs only when Jira says the viewer
 * may open Credenza, and otherwise the call fails with the one sentence. Wrapping the whole set here means a
 * resolver added later is guarded without anyone remembering to.
 */
export function guardAll<T extends Record<string, Handler>>(handlers: T, open: readonly (keyof T)[], check = forgeAccess): T {
  const guard =
    (h: Handler) =>
    async (request: never): Promise<unknown> => {
      await requireAccess(check);
      return h(request);
    };
  return Object.fromEntries(Object.entries(handlers).map(([key, h]) => [key, open.includes(key) ? h : guard(h)])) as T;
}

/** The global page's resolvers, each behind the access check but `getAccess`. Exported for the test that tries every one. */
export const globalPageHandlers: Handlers<GlobalPageResolvers> = guardAll<Handlers<GlobalPageResolvers>>({
  // The one resolver open to everyone: whether they may open Credenza, and if not, why.
  getAccess,
  // Anyone who may open the page sees where setup stands, but not the error text: that is for the
  // admin page, whose viewers can act on it.
  getStatus: async () => {
    const { state, tablesReady, tablesTotal } = await getSetupStatus();
    return { state, tablesReady, tablesTotal };
  },
  getBook: () => getBook({ withTableRows: false }),
  getCurves,
  getViewer,
  // Monitor: the Portfolio overview. Reads only; the year, month, product and band asked for are checked on the server.
  getPortfolioOverview,
  getCdrGrid: ({ payload }) => getCdrGrid(payload),
  getPortfolioRows: ({ payload }) => getPortfolioRows(payload),
  // The payload is checked on the server, field by field, whatever the page sends.
  drillDown: ({ payload }) => drillDown(payload),
  // Only the picks are taken from the page; the figures saved are the server's own drill-down.
  // Who opened the investigation is the platform's account, never the page's.
  saveFinding: ({ payload, context }) => saveFinding(payload, accountOf(context)),
  listFindings,
  getFinding: ({ payload }) => getFinding(payload),
  // Only the id is taken from the page: the cohorts and the month are the finding's own, as stored.
  getAnalysis: ({ payload }) => getAnalysis(payload),
  getActivity: ({ payload }) => getActivity(payload),
  // Reads only: every follow-up, and its issue's status, assignee and due date from Jira, as the viewer.
  getRemediation,
  getDecisionHistory: ({ payload }) => getDecisionHistory(payload),
  // A decision on the investigation, logged before the row follows it. Who decides is the platform's
  // account; Jira is asked, as them, whether they may; the reason is checked and the evidence read on the server.
  changeInvestigationStatus: ({ payload, context }) => changeInvestigationStatus(payload, accountOf(context)),
  changeInvestigationOwner: ({ payload, context }) => changeInvestigationOwner(payload, accountOf(context)),
  // Searches as the viewer; only the page ids and issue keys found are stored on the finding.
  explainFinding: ({ payload }) => explainFinding(payload),
  // As the viewer: Teamwork Graph from the finding's pages, tickets and follow-up issues, keeping none of its
  // answer (Explain runs first, and stores what it finds, when the finding has none yet). The cloud id that
  // builds the graph's ids is the platform's context, never the page's payload.
  getRelatedWork: ({ payload, context }) => getRelatedWork(payload, (context as { cloudId?: unknown }).cloudId),
  // Reads only: the agent's saved explanation, checked against its recorded steps each time.
  getExplanation: ({ payload }) => getExplanation(payload),
  // The account is the platform's (the caller's principal), never the page's.
  getFollowUps: ({ payload }) => getFollowUps(payload),
  proposeFollowUps: ({ payload, context }) => proposeFollowUps(payload, accountOf(context)),
  approveFollowUp: ({ payload, context }) => approveFollowUp(payload, accountOf(context)),
  rejectFollowUp: ({ payload, context }) => rejectFollowUp(payload, accountOf(context)),
  createFollowUpIssue: ({ payload, context }) => createFollowUpIssue(payload, accountOf(context)),
}, ['getAccess']);

export const handler = makeResolver<GlobalPageResolvers>(globalPageHandlers);
