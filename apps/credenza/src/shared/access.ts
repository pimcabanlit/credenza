// Whether the viewer may open Credenza (src/access/access.ts), as the global page's `getAccess` answers it.

export interface Access {
  /** OPEN: they may. NO_PROJECT: no follow-up project yet, and they aren't a Jira admin. DENIED: Jira says
   * they can't browse it. UNCHECKED: Jira couldn't be asked, so they are refused for now. */
  state: 'OPEN' | 'NO_PROJECT' | 'DENIED' | 'UNCHECKED';
  /** Whether they are a Jira admin, for the way to Credenza's admin page. */
  isAdmin: boolean;
}

/** What `getAccess` gives the page: the state, the sentence when refused, and whether they are an admin. */
export interface AccessView extends Access {
  message: string | null;
}
