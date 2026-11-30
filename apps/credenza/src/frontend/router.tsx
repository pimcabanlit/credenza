// Routing inside the global page, as Qorren does it. Jira's sidebar changes the address; view.createHistory()
// reads it and tells the app when it changes, and the app's own buttons push a new path the same way, so the
// browser's back button and Jira's sidebar both work. Where there is no history, routes are kept in memory.
// The browser tab's title follows the section.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { view } from '@forge/bridge';
import { parseRoute, routePath, routeTitle, type Route, type Section } from './routing';

type History = Awaited<ReturnType<typeof view.createHistory>>;

export interface Navigation {
  route: Route;
  /** Opens a section, or one finding. */
  navigate: (to: Section | Route) => void;
}

const RouterContext = createContext<Navigation | null>(null);

/** Gets the page's history, or null where there is none. */
async function openHistory(): Promise<History | null> {
  try {
    return typeof view?.createHistory === 'function' ? await view.createHistory() : null;
  } catch (error) {
    console.error('Could not read the page address', error);
    return null;
  }
}

export const RouterProvider = ({ children }: { children: React.ReactNode }) => {
  const [history, setHistory] = useState<History | null>();
  const [pathname, setPathname] = useState(routePath('overview'));

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void openHistory().then((h) => {
      if (cancelled) return;
      setHistory(h);
      if (!h) return;
      setPathname(h.location.pathname);
      unlisten = h.listen((location) => setPathname(location.pathname));
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const route = useMemo(() => parseRoute(pathname), [pathname]);

  useEffect(() => {
    if (typeof view?.changeWindowTitle !== 'function') return;
    view.changeWindowTitle(`${routeTitle(route.section)} · Credenza`).catch((error: unknown) => console.error('Could not set the page title', error));
  }, [route.section]);

  const navigate = useCallback(
    (next: Section | Route) => {
      const path = routePath(next);
      if (history) history.push(path);
      else setPathname(path);
    },
    [history],
  );

  const value = useMemo(() => ({ route, navigate }), [route, navigate]);
  // Until the address is read, nothing is shown: the first section drawn is the one asked for.
  if (history === undefined) return null;
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
};

export function useNavigation(): Navigation {
  const navigation = useContext(RouterContext);
  if (!navigation) throw new Error('useNavigation needs a RouterProvider');
  return navigation;
}
