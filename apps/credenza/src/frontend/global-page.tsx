// The Jira global page (Apps > Credenza), in four sections that Jira's sidebar lists (manifest.yml):
// Overview, Cohort curves, Potential drivers and Investigations. Setup and the book are read here, once, for all four.

import React from 'react';
import ForgeReconciler, { Box } from '@forge/react';
import { Investigation } from './components/Investigation';
import { RouterProvider } from './router';
import { useBookStatus } from './useBookStatus';
import { useCurves, useViewer } from './useInvestigation';
import { useSetupStatus } from './useSetupStatus';

const App = () => {
  const setup = useSetupStatus();
  const ready = setup.status?.state === 'READY';
  const book = useBookStatus(ready);
  const state = book.book?.state;
  const curves = useCurves(state === 'DONE');
  const viewer = useViewer(state === 'EMPTY' || state === 'FAILED');
  return (
    <RouterProvider>
      <Investigation setup={setup} book={book} curves={curves} viewer={viewer} />
    </RouterProvider>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    {/* Jira's basic layout leaves a margin on the left only; this one matches it on the right, as Qorren's does. */}
    <Box paddingInlineEnd="space.500">
      <App />
    </Box>
  </React.StrictMode>,
);
