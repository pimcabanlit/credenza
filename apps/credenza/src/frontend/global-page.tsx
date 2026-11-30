// The Jira global page (Apps > Credenza): where setup and the synthetic book stand, then the
// investigation. Phase 3 task 2 adds Notice, the cohort curves; the drill-down follows in task 3.

import React from 'react';
import ForgeReconciler, { Button, Heading, Stack, Text } from '@forge/react';
import { router } from '@forge/bridge';
import { ADMIN_PAGE_KEY } from '../shared/investigation';
import { BookStatus } from './components/BookStatus';
import { CohortCurves } from './components/CohortCurves';
import { SetupStatus } from './components/SetupStatus';
import { useBookStatus } from './useBookStatus';
import { useCurves, useViewer } from './useInvestigation';
import { useSetupStatus } from './useSetupStatus';

const openAdminPage = () => {
  router.navigate({ target: 'module', moduleKey: ADMIN_PAGE_KEY }).catch((error: unknown) => console.error('Could not open Credenza admin', error));
};

const App = () => {
  const view = useSetupStatus();
  const ready = view.status?.state === 'READY';
  const book = useBookStatus(ready);
  const state = book.book?.state;
  const curves = useCurves(state === 'DONE');
  const viewer = useViewer(state === 'EMPTY');
  return (
    <Stack space="space.200">
      <Heading as="h1">Credenza</Heading>
      <Text>Finds the loans behind a cohort that defaults faster than the last, and the policies and tickets that explain it.</Text>
      {ready ? <BookStatus view={book} audience="page" /> : <SetupStatus view={view} audience="page" />}
      {state === 'EMPTY' && viewer?.isAdmin ? (
        <Button appearance="primary" onClick={openAdminPage}>
          Open Credenza admin
        </Button>
      ) : null}
      {state === 'DONE' ? <CohortCurves state={curves} /> : null}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
