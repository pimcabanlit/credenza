// Loads setup status from the page's resolver, and asks again every few seconds while setup runs.

import { useCallback, useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import type { GlobalPageResolvers } from '../shared/resolvers';
import type { SetupStatus } from '../shared/setup';

// The admin page's resolver has getStatus too, with the same signature.
const invoke = makeInvoke<GlobalPageResolvers>();

export const POLL_MS = 5_000;

export interface SetupStatusView {
  status?: SetupStatus;
  /** Set when the resolver call itself failed. */
  loadError?: string;
  reload: () => void;
}

export function useSetupStatus(): SetupStatusView {
  const [status, setStatus] = useState<SetupStatus>();
  const [loadError, setLoadError] = useState<string>();
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    invoke('getStatus')
      .then((result) => {
        if (cancelled) return;
        setStatus(result);
        setLoadError(undefined);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Could not load the setup status', error);
        setLoadError('Credenza could not check its setup. Reload the page to try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  useEffect(() => {
    if (status?.state !== 'SETTING_UP') return;
    const timer = setTimeout(reload, POLL_MS);
    return () => clearTimeout(timer);
  }, [status, reload]);

  return { status, loadError, reload };
}
