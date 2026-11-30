// The Jira global page (Apps > Credenza). Phase 2 shows where setup and the synthetic book stand;
// the cohort curves and the drill-down come in Phase 3.

import React from 'react';
import ForgeReconciler, { Heading, Stack, Text } from '@forge/react';
import { BookStatus } from './components/BookStatus';
import { SetupStatus } from './components/SetupStatus';
import { useBookStatus } from './useBookStatus';
import { useSetupStatus } from './useSetupStatus';

const App = () => {
  const view = useSetupStatus();
  const ready = view.status?.state === 'READY';
  const book = useBookStatus(ready);
  return (
    <Stack space="space.200">
      <Heading as="h1">Credenza</Heading>
      <Text>Finds the loans behind a cohort that defaults faster than the last, and the policies and tickets that explain it.</Text>
      {ready ? <BookStatus view={book} audience="page" /> : <SetupStatus view={view} audience="page" />}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
