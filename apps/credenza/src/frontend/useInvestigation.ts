// Reads the investigation from the global page's resolver: the curves once the book is DONE,
// whether the viewer is a Jira admin while no book is loaded, and the drill-down on a click. The
// curves are read once; changing a pick redraws from what was read, with no new call.

import { useCallback, useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import type { GlobalPageResolvers } from '../shared/resolvers';
import type { CurvesView, DrillDownRequest, DrillDownView, Viewer } from '../shared/investigation';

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
