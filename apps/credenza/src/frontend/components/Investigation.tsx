// The global page's sections, one per view (docs/design-preferences.md): Portfolio overview (Monitor), then
// Cohort curves, Potential drivers and Investigations, then Remediation, then Decision history, as Jira's sidebar lists them. The cohorts and the month on book picked carry over
// from one section to the next, and so does the last drill-down. On Cohort curves and Potential drivers the
// title, the pickers and "Find potential drivers" stay at the top while the section under them scrolls.
// Investigations needs no book: an investigation is read back as saved, so it opens once setup is done.

import React, { useCallback, useState } from 'react';
import { Box, Button, Inline, Label, Select, Spinner, Stack, Text, xcss } from '@forge/react';
import { router } from '@forge/bridge';
import { ADMIN_PAGE_KEY, type CurvesView, type Viewer } from '../../shared/investigation';
import { groupOptions, initialPair, pickNote } from '../investigation-text';
import { useNavigation } from '../router';
import { NEEDS_NO_BOOK, routeTitle, type Section } from '../routing';
import { saveAnswer } from '../findings-text';
import type { BookStatusView } from '../useBookStatus';
import { useDrillDown, useSaveFinding, type CurvesState } from '../useInvestigation';
import { useSectionHeight } from '../useSectionHeight';
import type { SetupStatusView } from '../useSetupStatus';
import { BookStatus } from './BookStatus';
import { CurvesSection } from './CohortCurves';
import { DriversSection } from './DrillDown';
import { InvestigationsSection } from './Investigations';
import { NotLoadedOverview } from './Overview';
import { PortfolioOverviewSection, type SignalPick } from './PortfolioOverview';
import { DecisionHistorySection } from './DecisionHistory';
import { RemediationSection } from './Remediation';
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
  if (ready && state === 'DONE' && curves.curves?.state === 'READY') return <Loaded view={curves.curves} />;
  if (ready && NEEDS_NO_BOOK.includes(route.section)) {
    // With a book loaded the section is drawn inside Loaded, which keeps the picks and the last drill-down
    // while it is open. Until the book's reads say which it is, wait, so a section and its reads
    // aren't started, dropped and started again.
    const loading = !book.loadError && (state === undefined || (state === 'DONE' && !curves.curves && !curves.loadError));
    if (loading) return <Spinner label={`Opening ${routeTitle(route.section)}`} />;
    if (route.section === 'remediation') return <RemediationSection />;
    if (route.section === 'history') return <DecisionHistorySection findingId={route.findingId} />;
    return <InvestigationsSection findingId={route.findingId} part={route.part ?? null} />;
  }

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
      <SectionTitle title={routeTitle(route.section)} />
      <NotLoadedOverview status={status} action={admin ? <Button appearance="primary" onClick={openAdminPage}>Open Credenza admin</Button> : null} showSteps={route.section === 'overview'} />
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
const scrolls = (height: number) => xcss({ maxHeight: `${height}px`, overflowY: 'auto', overflowX: 'hidden' });

function Loaded({ view }: { view: Ready }) {
  const { route, navigate } = useNavigation();
  const pair = initialPair(view);
  const [target, setTarget] = useState(pair?.target ?? view.years.at(-1) ?? '');
  const [baseline, setBaseline] = useState(pair?.baseline ?? '');
  const [mob, setMob] = useState(view.defaults?.monthsOnBook ?? view.headlineMonthsOnBook);
  const drill = useDrillDown();
  const height = useSectionHeight(HEADER);
  const openFinding = useCallback((findingId: string) => navigate({ section: 'investigations', findingId }), [navigate]);
  const saving = useSaveFinding(openFinding, saveAnswer);

  const find = (request = { target, baseline, monthsOnBook: mob }) => {
    setTarget(request.target);
    setBaseline(request.baseline);
    setMob(request.monthsOnBook);
    drill.run(request);
    if (route.section !== 'drivers') navigate('drivers');
  };

  if (route.section === 'investigations') return <InvestigationsSection findingId={route.findingId} part={route.part ?? null} />;
  if (route.section === 'remediation') return <RemediationSection />;
  if (route.section === 'history') return <DecisionHistorySection findingId={route.findingId} />;
  if (route.section === 'overview') {
    // Start investigation, or a signal's source: the signal's cohorts and month picked, and the section opened. Nothing runs.
    const pick = (p: SignalPick) => {
      setTarget(p.target);
      setBaseline(p.baseline);
      setMob(p.monthsOnBook);
      navigate(p.section);
    };
    return <PortfolioOverviewSection onPick={pick} />;
  }

  const options = groupOptions(view);
  const all = options.flatMap((g) => g.options);
  const selected = (value: string) => all.find((o) => o.value === value) ?? null;
  const months = view.monthsOnBook.map((m) => ({ label: `${m} months`, value: m }));
  const note = pickNote(view, target, baseline);
  return (
    <Stack space="space.200">
      <Stack space="space.200">
        <SectionTitle title={routeTitle(route.section)} />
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
            Find potential drivers
          </Button>
          {drill.running ? <Spinner label="Finding the potential drivers" /> : null}
        </Inline>
        {note ? <Text color="color.text.subtle">{note}</Text> : null}
      </Stack>
      <Box xcss={scrolls(height - (note ? NOTE : 0))}>
        {sectionFor(route.section, { view, target, baseline, mob, drill, saving, height: height - (note ? NOTE : 0) })}
      </Box>
    </Stack>
  );
}

interface SectionProps {
  view: Ready;
  target: string;
  baseline: string;
  mob: number;
  drill: ReturnType<typeof useDrillDown>;
  saving: ReturnType<typeof useSaveFinding>;
  height: number;
}

function sectionFor(section: Exclude<Section, 'overview' | 'investigations' | 'remediation' | 'history'>, p: SectionProps) {
  if (section === 'curves') return <CurvesSection view={p.view} target={p.target} baseline={p.baseline} monthsOnBook={p.mob} height={p.height} />;
  const same = (r?: { target: string; baseline: string; monthsOnBook: number }) => !!r && r.target === p.target && r.baseline === p.baseline && r.monthsOnBook === p.mob;
  const current = same(p.drill.request);
  const request = p.drill.request;
  return (
    <DriversSection
      running={p.drill.running}
      result={current ? p.drill.result : undefined}
      error={current ? p.drill.error : undefined}
      onSave={() => request && p.saving.save(request)}
      saving={p.saving.saving}
      saveAnswer={same(p.saving.answer?.request) ? p.saving.answer?.text : undefined}
    />
  );
}
