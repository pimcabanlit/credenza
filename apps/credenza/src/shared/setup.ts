// Where the one-time schema setup of this installation stands, as both pages show it.

export type SetupState = 'SETTING_UP' | 'READY' | 'FAILED';

export interface SetupStatus {
  state: SetupState;
  /** Tables created so far. */
  tablesReady: number;
  /** Tables this version creates (docs/data-model.md, "Stored tables"). */
  tablesTotal: number;
  /** For FAILED, on the admin page only: what went wrong, one short line that is safe to show an admin. */
  error?: string;
}

export interface RunSetupAgainResult {
  /** False when a run was queued less than a minute ago, or the caller is not a Jira admin. */
  queued: boolean;
  /** Why nothing was queued, in plain words. */
  message?: string;
}
