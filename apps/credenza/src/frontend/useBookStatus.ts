// Loads the book's status from the page's resolver, and asks again every few seconds while it loads.

import { useCallback, useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import type { GlobalPageResolvers } from '../shared/resolvers';
import type { BookStatus } from '../shared/book';
import { POLL_MS } from './useSetupStatus';

// The admin page's resolver has getBook too, with the same signature.
const invoke = makeInvoke<GlobalPageResolvers>();

export interface BookStatusView {
  book?: BookStatus;
  loadError?: string;
  reload: () => void;
}

/** `enabled` is false until setup is complete: before that there is nothing to read. */
export function useBookStatus(enabled: boolean): BookStatusView {
  const [book, setBook] = useState<BookStatus>();
  const [loadError, setLoadError] = useState<string>();
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    invoke('getBook')
      .then((result) => {
        if (cancelled) return;
        setBook(result);
        setLoadError(undefined);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Could not load the book status', error);
        setLoadError('Credenza could not read the book. Reload the page to try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, tick]);

  useEffect(() => {
    if (book?.state !== 'LOADING') return;
    const timer = setTimeout(reload, POLL_MS);
    return () => clearTimeout(timer);
  }, [book, reload]);

  return { book, loadError, reload };
}
