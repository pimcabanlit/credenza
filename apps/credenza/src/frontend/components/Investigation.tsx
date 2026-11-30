// The global page's three sections, one per view (docs/design-preferences.md): Overview, Cohort curves and
// What drives it, as Jira's sidebar lists them. The cohorts and the month on book picked carry over from
// one section to the next, and so does the last drill-down. On Cohort curves and What drives it the title,
// the pickers and "Find what drives it" stay at the top while the section under them scrolls.

import React, { useEffect, useState } from 'react';
import { Box, Button, Inline, Label, Select, Spinner, Stack, Text, xcss } from '@forge/react';
import { router } from '@forge/bridge';
import { ADMIN_PAGE_KEY, type CurvesView, type Viewer } from '../../shared/investigation';
import { groupOptions, initialPair, pickNote } from '../investigation-text';
import { pageHeight, pinnedHeight, windowSize } from '../pinned-height';
import { useNavigation } from '../router';
import { routeTitle, type Route } from '../routing';
import type { BookStatusView } from '../useBookStatus';
import { useDrillDown, type CurvesState } from '../useInvestigation';
import type { SetupStatusView } from '../useSetupStatus';
import { BookStatus } from './BookStatus';
import { CurvesSection } from './CohortCurves';
import { DriversSection } from './DrillDown';
import { NotLoadedOverview, Overview } from './Overview';
import { SectionTitle } from './page';
import { SetupStatus } from './SetupStatus';

type Ready = Extract<CurvesView, { state: 'READY' }>;

interface Props {
  setup: SetupStatusView;
  book: BookStatusView;
  curves: CurvesState;
  viewer?: Viewer;
}

const openAdminPage = () => {
  router.navigate({ target: 'module', moduleKey: ADMIN_PAGE_KEY }).catch((error: unknown) => console.error('Could not open Credenza admin', error));
};

export function Investigation({ setup, book, curves, viewer }: Props) {
  const { route } = useNavigation();
  const ready = setup.status?.state === 'READY';
  const state = book.book?.state;
  if (ready && state === 'DONE' && curves.curves?.state === 'READY') return <Loaded view={curves.curves} book={book} />;

  // Until the book is loaded and its curves read, every section says where things stand.
  let status: React.ReactNode;
  if (!ready) status = <SetupStatus view={setup} audience="page" />;
  else if (state !== 'DONE') status = <BookStatus view={book} audience="page" />;
  else if (curves.loadError) status = <Text>{curves.loadError}</Text>;
  else if (!curves.curves) status = <Spinner label="Reading the cohort curves" />;
  else status = <Text>The cohort curves show once the book is loaded.</Text>;
  const admin = (state === 'EMPTY' || state === 'FAILED') && viewer?.isAdmin;
  return (
    <Stack space="space.300">
      <SectionTitle title={routeTitle(route)} />
      <NotLoadedOverview status={status} action={admin ? <Button appearance="primary" onClick={openAdminPage}>Open Credenza admin</Button> : null} showSteps={route === 'overview'} />
    </Stack>
  );
}

const pickerStyle = xcss({ width: '180px' });

/**
 * What the section under the header doesn't get: the title and the pickers (measured at 1280 × 665 on the
 * development site, 99px below the breadcrumbs' allowance in pinnedHeight) and a margin under the section.
 */
const HEADER = 115;
/** The line under the pickers when a pick needs explaining. */
const NOTE = 28;
const RESIZE_CHECK_MS = 1000;
const currentHeight = () => pinnedHeight(pageHeight(windowSize())) - HEADER;
const scrolls = (height: number) => xcss({ maxHeight: `${height}px`, overflowY: 'auto', overflowX: 'hidden' });

function Loaded({ view, book }: { view: Ready; book: BookStatusView }) {
  const { route, navigate } = useNavigation();
  const pair = initialPair(view);
  const [target, setTarget] = useState(pair?.target ?? view.years.at(-1) ?? '');
  const [baseline, setBaseline] = useState(pair?.baseline ?? '');
  const [mob, setMob] = useState(view.defaults?.monthsOnBook ?? view.headlineMonthsOnBook);
  const drill = useDrillDown();
  const [height, setHeight] = useState(currentHeight);
  // Follow the window: going full screen, leaving it, or resizing it changes the space there is.
  useEffect(() => {
    const timer = setInterval(() => {
      const next = currentHeight();
      setHeight((was) => (was === next ? was : next));
    }, RESIZE_CHECK_MS);
    return () => clearInterval(timer);
  }, []);

  const find = (request = { target, baseline, monthsOnBook: mob }) => {
    setTarget(request.target);
    setBaseline(request.baseline);
    setMob(request.monthsOnBook);
    drill.run(request);
    if (route !== 'drivers') navigate('drivers');
  };

  if (route === 'overview') {
    return (
      <Stack space="space.300">
        <SectionTitle title="Overview" />
        <Overview view={view} book={book.book} onFind={view.defaults ? () => find(view.defaults!) : undefined} running={drill.running} />
      </Stack>
    );
  }

  const options = groupOptions(view);
  const all = options.flatMap((g) => g.options);
  const selected = (value: string) => all.find((o) => o.value === value) ?? null;
  const months = view.monthsOnBook.map((m) => ({ label: `${m} months`, value: m }));
  const note = pickNote(view, target, baseline);
  return (
    <Stack space="space.200">
      <Stack space="space.200">
        <SectionTitle title={routeTitle(route)} />
        <Inline space="space.200" alignBlock="end" shouldWrap>
          <Box xcss={pickerStyle}>
            <Label labelFor="credenza-target">Cohort</Label>
            <Select inputId="credenza-target" options={options} value={selected(target)} onChange={(o: { value: string } | null) => o && setTarget(o.value)} />
          </Box>
          <Box xcss={pickerStyle}>
            <Label labelFor="credenza-baseline">Compared with</Label>
            <Select inputId="credenza-baseline" options={options} value={selected(baseline)} onChange={(o: { value: string } | null) => o && setBaseline(o.value)} />
          </Box>
          <Box xcss={pickerStyle}>
            <Label labelFor="credenza-mob">Months on book</Label>
            <Select inputId="credenza-mob" options={months} value={months.find((o) => o.value === mob) ?? null} onChange={(o: { value: number } | null) => o && setMob(o.value)} />
          </Box>
          <Button appearance="primary" isDisabled={drill.running || target === baseline} onClick={() => find()}>
            Find what drives it
          </Button>
          {drill.running ? <Spinner label="Finding what drives it" /> : null}
        </Inline>
        {note ? <Text color="color.text.subtle">{note}</Text> : null}
      </Stack>
      <Box xcss={scrolls(height - (note ? NOTE : 0))}>
        {sectionFor(route, { view, target, baseline, mob, drill, height: height - (note ? NOTE : 0) })}
      </Box>
    </Stack>
  );
}

function sectionFor(route: Exclude<Route, 'overview'>, p: { view: Ready; target: string; baseline: string; mob: number; drill: ReturnType<typeof useDrillDown>; height: number }) {
  if (route === 'curves') return <CurvesSection view={p.view} target={p.target} baseline={p.baseline} monthsOnBook={p.mob} height={p.height} />;
  const current = p.drill.request && p.drill.request.target === p.target && p.drill.request.baseline === p.baseline && p.drill.request.monthsOnBook === p.mob;
  return <DriversSection running={p.drill.running} result={current ? p.drill.result : undefined} error={current ? p.drill.error : undefined} />;
}
