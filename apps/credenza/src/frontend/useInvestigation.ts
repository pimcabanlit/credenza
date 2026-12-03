// Reads the investigation from the global page's resolver: the curves once the book is DONE,
// whether the viewer is a Jira admin while no book is loaded, the drill-down on a click, and the
// findings: the list, one finding, "Start investigation", and a finding's follow-ups. The curves are read
// once; changing a pick redraws from what was read, with no new call.

import { useCallback, useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import type { GlobalPageResolvers } from '../shared/resolvers';
import type { ExplanationView } from '../shared/explanation';
import type { FollowUpsResult, FollowUpsView, ProposeFollowUpsRequest } from '../shared/follow-ups';
import type { ActivityView, DecisionHistoryView, DecisionResult, InvestigationState, InvestigationStatus } from '../shared/decisions';
import type { AnalysisView, CurvesView, DrillDownRequest, DrillDownView, ExplainView, FindingPage, FindingsList, RelatedWorkView, SaveFindingResult, Viewer } from '../shared/investigation';
import type { CdrGridResult, PortfolioView, RowsRequest, RowsView } from '../shared/portfolio';
import type { RemediationView } from '../shared/remediation';

const invoke = makeInvoke<GlobalPageResolvers>();

export interface CurvesState {
  curves?: CurvesView;
  loadError?: string;
}

/** `enabled` is true once the latest load is DONE. */
export function useCurves(enabled: boolean): CurvesState {
  const [curves, setCurves] = useState<CurvesView>();
  const [loadError, setLoadError] = useState<string>();

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    invoke('getCurves')
      .then((result) => {
        if (cancelled) return;
        setCurves(result);
        setLoadError(undefined);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Could not load the cohort curves', error);
        setLoadError('Credenza could not read the cohort curves. Reload the page to try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { curves, loadError };
}

/** `enabled` is true while no book is loaded. A failed check shows the page as to anyone else. */
export function useViewer(enabled: boolean): Viewer | undefined {
  const [viewer, setViewer] = useState<Viewer>();

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    invoke('getViewer')
      .then((result) => {
        if (!cancelled) setViewer(result);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Could not check whether the viewer is a Jira admin', error);
        setViewer({ isAdmin: false });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return viewer;
}

export interface DrillDownState {
  /** The request the result answers, so a result is never shown for other picks. */
  request?: DrillDownRequest;
  result?: DrillDownView;
  running: boolean;
  error?: string;
}

/** Runs the drill-down on the server when asked (decision B1: on a click, not on page load). */
export function useDrillDown(): DrillDownState & { run: (request: DrillDownRequest) => void } {
  const [state, setState] = useState<DrillDownState>({ running: false });

  const run = useCallback((request: DrillDownRequest) => {
    setState({ request, running: true });
    invoke('drillDown', request)
      .then((result) => setState({ request, result, running: false }))
      .catch((error: unknown) => {
        console.error('Could not run the drill-down', error);
        setState({ request, running: false, error: 'Credenza could not run the drill-down. Try again in a minute.' });
      });
  }, []);

  return { ...state, run };
}

export interface Loaded<T> {
  value?: T;
  error?: string;
}

/** Reads once for each key, and again when the key changes; a failed read says so in plain words. */
function useRead<T>(key: string, read: () => Promise<T>, failure: string, enabled = true): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { key?: string }>({});

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    read()
      .then((value) => {
        if (!cancelled) setState({ key, value });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error(failure, error);
        setState({ key, error: `${failure}. Reload the page to try again.` });
      });
    return () => {
      cancelled = true;
    };
    // The key stands for what is read, so `read`, a new function on every render, is left out.
  }, [key, enabled]);

  // A result for another key is not shown while the new one is read.
  return state.key === key ? { value: state.value, error: state.error } : {};
}

/** The investigations, newest first, read each time the list opens. */
export const useFindings = (): Loaded<FindingsList> => useRead('list', () => invoke('listFindings'), 'Credenza could not read the investigations');

/** Every follow-up across investigations, with Jira's side read as the viewer: read each time Remediation opens. */
export const useRemediation = (): Loaded<RemediationView> => useRead('remediation', () => invoke('getRemediation'), 'Credenza could not read the follow-ups');
export const useDecisionHistory = (findingId: string | null): Loaded<DecisionHistoryView> =>
  useRead(`history ${findingId ?? 'all'}`, () => invoke('getDecisionHistory', findingId ? { findingId } : {}), 'Credenza could not read the decision history');

/** The Portfolio overview, read each time it opens. */
export const usePortfolio = (): Loaded<PortfolioView> => useRead('portfolio', () => invoke('getPortfolioOverview'), 'Credenza could not read the portfolio overview');
/** The CDR grid for a year picked other than the one the overview opens on; nothing is read for that one. */
export const useCdrGrid = (group: string | null): Loaded<CdrGridResult> =>
  useRead(`grid ${group ?? ''}`, () => invoke('getCdrGrid', { group: group ?? '' }), 'Credenza could not read the CDR grid', group !== null);
/** The rows behind one figure, read when its dialog opens. */
export const usePortfolioRows = (request: RowsRequest | null): Loaded<RowsView> =>
  useRead(`rows ${JSON.stringify(request)}`, () => invoke('getPortfolioRows', request!), 'Credenza could not read the rows behind this figure', request !== null);

/** One finding as saved, and the book loaded now against it. */
export const useFinding = (findingId: string): Loaded<FindingPage> =>
  useRead(findingId, () => invoke('getFinding', { findingId }), 'Credenza could not read this investigation');

/** The policies and tickets behind a finding, searched as the viewer: read once per finding, after the finding itself. */
export const useExplain = (findingId: string): Loaded<ExplainView> =>
  useRead(`explain ${findingId}`, () => invoke('explainFinding', { findingId }), 'Credenza could not look for the policies and tickets');

/**
 * Reads once `enabled`, and again each time `round` changes, keeping what was read before on screen until
 * the new answer is in, so a count in the menu doesn't blink. A result for another `scope` is never shown.
 */
function useRefreshed<T>(scope: string, round: number | string, read: () => Promise<T>, failure: string, enabled = true): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { scope?: string }>({});

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    read()
      .then((value) => {
        if (!cancelled) setState({ scope, value });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error(failure, error);
        setState({ scope, error: `${failure}. Reload the page to try again.` });
      });
    return () => {
      cancelled = true;
    };
    // The scope and the round stand for what is read, so `read`, a new function on every render, is left out.
  }, [scope, round, enabled]);

  return state.scope === scope ? { value: state.value, error: state.error } : {};
}

/** How many times something has been opened: 1 when it is open from the start, then one more each time it opens again. */
export function useOpenings(open: boolean): number {
  const [state, setState] = useState({ open, count: open ? 1 : 0 });
  // Set during render, so the count is right in the render that opens it.
  if (state.open !== open) {
    const next = { open, count: open ? state.count + 1 : state.count };
    setState(next);
    return next.count;
  }
  return state.count;
}

/** How many times a value has changed since it was first known; `undefined` is not known yet. */
export function useChanges(value: string | undefined): number {
  const [state, setState] = useState<{ value?: string; count: number }>({ value, count: 0 });
  if (value !== undefined && value !== state.value) setState({ value, count: state.value === undefined ? state.count : state.count + 1 });
  return state.count;
}

/**
 * What Teamwork Graph links to an investigation, read as the viewer: asked each time its section opens
 * (`opened` counts the openings; 0 asks nothing), once `ready`: after Explain has settled, so the graph
 * starts from the pages and tickets Explain stored.
 */
export const useRelatedWork = (findingId: string, opened: number, ready: boolean): Loaded<RelatedWorkView> =>
  useRefreshed(`related ${findingId}`, opened, () => invoke('getRelatedWork', { findingId }), 'Credenza could not read the related work', opened > 0 && ready);

/** The drill-down for an investigation's own cohorts and month, run again on the book loaded now: once, when Analysis first opens. */
export const useAnalysis = (findingId: string, opened: boolean): Loaded<AnalysisView> =>
  useRead(`analysis ${findingId}`, () => invoke('getAnalysis', { findingId }), 'Credenza could not run the analysis', opened);

/** An investigation's activity: read with the investigation, for the menu's count, and again whenever `round` changes (Activity opening, a follow-up changing). */
export const useActivity = (findingId: string, round: string): Loaded<ActivityView> =>
  useRefreshed(`activity ${findingId}`, round, () => invoke('getActivity', { findingId }), 'Credenza could not read the activity');

/**
 * The agent's newest explanation of a finding, checked: read each time its tab opens (`opened` counts the
 * openings; 0 reads nothing), and again on "Read again".
 */
export function useExplanation(findingId: string, opened: number): Loaded<ExplanationView> & { reload: () => void } {
  const [round, setRound] = useState(0);
  const loaded = useRead(`explanation ${findingId} ${opened} ${round}`, () => invoke('getExplanation', { findingId }), 'Credenza could not read the explanation', opened > 0);
  const reload = useCallback(() => setRound((r) => r + 1), []);
  return { ...loaded, reload };
}

export interface SaveState {
  saving: boolean;
  /** Why nothing was saved, for the picks it was asked for. */
  answer?: { request: DrillDownRequest; text: string };
}

/**
 * "Start investigation": sends only the picks, and the server runs the drill-down again and saves where it
 * ends. Opens the finding once saved, the one saved before included.
 */
export function useSaveFinding(open: (findingId: string) => void, answerFor: (result: SaveFindingResult) => string | null): SaveState & { save: (request: DrillDownRequest) => void } {
  const [state, setState] = useState<SaveState>({ saving: false });

  const save = useCallback(
    (request: DrillDownRequest) => {
      setState({ saving: true });
      invoke('saveFinding', request)
        .then((result) => {
          if (result.outcome === 'SAVED') {
            setState({ saving: false });
            open(result.findingId);
            return;
          }
          setState({ saving: false, answer: { request, text: answerFor(result) ?? '' } });
        })
        .catch((error: unknown) => {
          console.error('Could not save the finding', error);
          setState({ saving: false, answer: { request, text: 'Credenza could not save the finding. Try again in a minute.' } });
        });
    },
    [open, answerFor],
  );

  return { ...state, save };
}

export interface FollowUpsState {
  view?: FollowUpsView;
  error?: string;
  /** What is being sent: 'propose', or the action id being approved, rejected or created. */
  busy?: string;
  /** The last write's answer when it did not do what was asked, in plain words. */
  refusal?: string;
  /** The last write's note when it did, such as a field the issue was made without. */
  notice?: string;
}

/**
 * A finding's follow-ups, read once `enabled` (after Explain settles, so the drafts can name the
 * exception tickets it stored), and each write's answer, which carries the tab as it is now.
 */
export function useFollowUps(findingId: string, enabled: boolean) {
  const [state, setState] = useState<FollowUpsState & { findingId?: string }>({});

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    invoke('getFollowUps', { findingId })
      .then((view) => {
        if (!cancelled) setState({ findingId, view });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Could not read the follow-ups', error);
        setState({ findingId, error: 'Credenza could not read the follow-ups. Reload the page to try again.' });
      });
    return () => {
      cancelled = true;
    };
  }, [findingId, enabled]);

  const send = useCallback(
    (busy: string, write: () => Promise<FollowUpsResult>) => {
      setState((s) => ({ ...s, busy, refusal: undefined, notice: undefined }));
      write()
        .then((result) =>
          setState({
            findingId,
            view: result.view,
            refusal: result.ok ? undefined : (result.message ?? 'Credenza could not do that. Reload the page to see the follow-ups as they are.'),
            // Done, with something to say: what the issue left out of what was approved.
            notice: result.ok ? (result.message ?? undefined) : undefined,
          }),
        )
        .catch((error: unknown) => {
          console.error('Could not change the follow-ups', error);
          setState((s) => ({ ...s, busy: undefined, refusal: 'Credenza could not reach the server. Reload the page to see the follow-ups as they are.' }));
        });
    },
    [findingId],
  );

  const shown: FollowUpsState = state.findingId === findingId ? state : {};
  return {
    ...shown,
    propose: (drafts: ProposeFollowUpsRequest['drafts']) => send('propose', () => invoke('proposeFollowUps', { findingId, drafts })),
    approve: (actionId: string, title: string, description: string, assignee: string | null, dueDate: string | null) =>
      send(actionId, () => invoke('approveFollowUp', { actionId, title, description, assignee, dueDate })),
    reject: (actionId: string) => send(actionId, () => invoke('rejectFollowUp', { actionId })),
    createIssue: (actionId: string) => send(actionId, () => invoke('createFollowUpIssue', { actionId })),
  };
}

export interface Deciding {
  /** The investigation as the last decision left it; absent until one is made here. */
  state?: InvestigationState;
  /** What is being sent: `status` or `owner`. */
  busy?: 'status' | 'owner';
  /** Why the last decision was not made, in the server's words. */
  refusal?: string;
  /** How many decisions were made here, so the activity reads again. */
  made: number;
  /** Whether the status dialog is open: it shows a refusal itself. */
  dialogOpen?: boolean;
  changeStatus: (to: InvestigationStatus, reason: string) => Promise<boolean>;
  changeOwner: (take: boolean) => void;
  clearRefusal: () => void;
}

const NOT_REACHED = 'Credenza could not reach the server. Reload the page to see the investigation as it is.';

/**
 * An investigation's decisions: its status, with a reason, and its owner. The server answers with the
 * investigation as it is now, made or refused, and that is what the page then shows.
 */
export function useDecisions(findingId: string): Deciding {
  const [s, setS] = useState<Pick<Deciding, 'state' | 'busy' | 'refusal' | 'made'>>({ made: 0 });

  const send = useCallback((busy: 'status' | 'owner', write: () => Promise<DecisionResult>): Promise<boolean> => {
    setS((was) => ({ ...was, busy, refusal: undefined }));
    return write()
      .then((result) => {
        setS((was) => ({
          state: result.investigation ?? was.state,
          made: result.ok ? was.made + 1 : was.made,
          refusal: result.ok ? undefined : (result.message ?? 'Credenza could not do that. Reload the page to see the investigation as it is.'),
        }));
        return result.ok;
      })
      .catch((error: unknown) => {
        console.error('Could not change the investigation', error);
        setS((was) => ({ ...was, busy: undefined, refusal: NOT_REACHED }));
        return false;
      });
  }, []);

  const changeStatus = useCallback((to: InvestigationStatus, reason: string) => send('status', () => invoke('changeInvestigationStatus', { findingId, to, reason })), [findingId, send]);
  const changeOwner = useCallback((take: boolean) => void send('owner', () => invoke('changeInvestigationOwner', { findingId, take })), [findingId, send]);
  const clearRefusal = useCallback(() => setS((was) => ({ ...was, refusal: undefined })), []);
  return { ...s, changeStatus, changeOwner, clearRefusal };
}
