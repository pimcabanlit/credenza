// What the pages say about setup, apart from UI Kit so it can be unit tested.

import type { SetupStatus } from '../shared/setup';

export interface SetupMessage {
  appearance: 'information' | 'success' | 'error';
  title: string;
  body: string;
}

/** Where to send people when setup failed: only the admin page can run it again. */
export type Audience = 'admin' | 'page';

export function setupMessage(status: SetupStatus, audience: Audience): SetupMessage {
  const progress = `${status.tablesReady} of ${status.tablesTotal} tables`;
  switch (status.state) {
    case 'READY':
      return { appearance: 'success', title: 'Credenza is set up', body: `All ${status.tablesTotal} of its tables are ready on this site.` };
    case 'FAILED':
      return {
        appearance: 'error',
        title: 'Setup did not finish',
        body:
          `Credenza created ${progress}. ` +
          (audience === 'admin'
            ? 'Run setup again below; it picks up where it stopped.'
            : 'A Jira admin can run setup again from Jira settings > Apps > Credenza admin.'),
      };
    default:
      return {
        appearance: 'information',
        title: 'Setting up Credenza',
        body: `Creating Credenza's tables on this site: ${progress} so far. This takes a minute or two, and the page updates by itself.`,
      };
  }
}
