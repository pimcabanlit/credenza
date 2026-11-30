// Reads the investigation from the global page's resolver: the curves once the book is DONE, and
// whether the viewer is a Jira admin while no book is loaded. Each is read once when it is needed;
// changing a pick redraws from what was read, with no new call.

import { useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import type { GlobalPageResolvers } from '../shared/resolvers';
import type { CurvesView, Viewer } from '../shared/investigation';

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
