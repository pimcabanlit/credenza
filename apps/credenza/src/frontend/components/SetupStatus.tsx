// Where setup stands, as both pages show it: a progress bar while the tables are created, the error
// if it failed, and a short confirmation once it is done.

import React from 'react';
import { ProgressBar, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { setupMessage, type Audience } from '../setup-text';
import type { SetupStatusView } from '../useSetupStatus';

interface Props {
  view: SetupStatusView;
  audience: Audience;
}

export function SetupStatus({ view, audience }: Props) {
  if (view.loadError) {
    return (
      <SectionMessage appearance="error" title="Could not check setup">
        <Text>{view.loadError}</Text>
      </SectionMessage>
    );
  }
  const status = view.status;
  if (!status) return <Spinner label="Checking Credenza's setup" />;
  const message = setupMessage(status, audience);
  return (
    <SectionMessage appearance={message.appearance} title={message.title}>
      <Stack space="space.100">
        <Text>{message.body}</Text>
        {status.state === 'SETTING_UP' ? (
          <ProgressBar
            value={status.tablesTotal === 0 ? 0 : status.tablesReady / status.tablesTotal}
            ariaLabel={`${status.tablesReady} of ${status.tablesTotal} tables created`}
          />
        ) : null}
        {status.state === 'FAILED' && status.error ? <Text size="small">Error: {status.error}</Text> : null}
      </Stack>
    </SectionMessage>
  );
}
