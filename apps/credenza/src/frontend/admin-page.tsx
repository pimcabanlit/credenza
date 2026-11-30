// The admin page (Jira settings > Apps > Credenza admin), shown to Jira admins only. Phase 2: setup,
// and "Run setup again", which the resolver allows only for a Jira admin and at most once a minute.

import React, { useState } from 'react';
import ForgeReconciler, { Button, Heading, SectionMessage, Stack, Text } from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { AdminPageResolvers } from '../shared/resolvers';
import { SetupStatus } from './components/SetupStatus';
import { useSetupStatus } from './useSetupStatus';

const invoke = makeInvoke<AdminPageResolvers>();

const App = () => {
  const view = useSetupStatus();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ appearance: 'information' | 'warning' | 'error'; text: string }>();

  const runAgain = () => {
    setBusy(true);
    setNote(undefined);
    invoke('runSetupAgain')
      .then((result) => {
        setNote(
          result.queued
            ? { appearance: 'information', text: 'Setup is queued. This page updates when it finishes.' }
            : { appearance: 'warning', text: result.message ?? 'Setup was not queued.' },
        );
        view.reload();
      })
      .catch((error: unknown) => {
        console.error('Could not run setup again', error);
        setNote({ appearance: 'error', text: 'Credenza could not queue setup. Reload the page and try again.' });
      })
      .finally(() => setBusy(false));
  };

  return (
    <Stack space="space.200">
      <Heading as="h1">Credenza admin</Heading>
      <Heading as="h2">Setup</Heading>
      <SetupStatus view={view} audience="admin" />
      <Text>Running setup again is safe: it creates only the tables that are missing and changes no data.</Text>
      <Stack space="space.100" alignInline="start">
        <Button onClick={runAgain} isDisabled={busy || view.status?.state === 'SETTING_UP'}>
          Run setup again
        </Button>
      </Stack>
      {note ? (
        <SectionMessage appearance={note.appearance}>
          <Text>{note.text}</Text>
        </SectionMessage>
      ) : null}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
