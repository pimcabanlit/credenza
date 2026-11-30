// Notice: the CDR curves of two cohorts picked, years or quarters, from the curves already read.

import React, { useState } from 'react';
import { Box, Heading, Inline, Label, LineChart, SectionMessage, Select, Spinner, Stack, Text, xcss } from '@forge/react';
import { periodText } from '../book-text';
import { DrillDown } from './DrillDown';
import { chartRows, CURVES_CAPTION, CURVES_SUBTITLE, CURVES_TITLE, groupOptions, initialPair, pickNote } from '../investigation-text';
import type { CurvesState } from '../useInvestigation';
import type { CurvesView } from '../../shared/investigation';

type Ready = Extract<CurvesView, { state: 'READY' }>;

const pickerStyle = xcss({ width: '200px' });

export function CohortCurves({ state }: { state: CurvesState }) {
  if (state.loadError) {
    return (
      <SectionMessage appearance="error" title="Could not read the cohort curves">
        <Text>{state.loadError}</Text>
      </SectionMessage>
    );
  }
  if (!state.curves) return <Spinner label="Reading the cohort curves" />;
  // The page asks only once the book is DONE; NO_BOOK here means a new load started meanwhile.
  if (state.curves.state === 'NO_BOOK') return <Text>The cohort curves show once the book is loaded.</Text>;
  return <Curves view={state.curves} />;
}

function Curves({ view }: { view: Ready }) {
  const pair = initialPair(view);
  const [target, setTarget] = useState(pair?.target ?? view.years.at(-1) ?? '');
  const [baseline, setBaseline] = useState(pair?.baseline ?? '');
  const options = groupOptions(view);
  const all = options.flatMap((g) => g.options);
  const selected = (value: string) => all.find((o) => o.value === value) ?? null;
  const note = pickNote(view, target, baseline);
  const rows = chartRows(view, [target, baseline]);

  if (all.length === 0) return <Text>The book has no cohorts yet.</Text>;
  return (
    <Stack space="space.200">
      <Heading as="h2">Notice: how fast each cohort defaults</Heading>
      <Text>{`Cohorts by quarter of origination, with data to ${periodText(view.asOfPeriod)}.`}</Text>
      <Inline space="space.200" shouldWrap>
        <Box xcss={pickerStyle}>
          <Label labelFor="credenza-target">Cohort</Label>
          <Select inputId="credenza-target" options={options} value={selected(target)} onChange={(o: { value: string } | null) => o && setTarget(o.value)} />
        </Box>
        <Box xcss={pickerStyle}>
          <Label labelFor="credenza-baseline">Compared with</Label>
          <Select inputId="credenza-baseline" options={options} value={selected(baseline)} onChange={(o: { value: string } | null) => o && setBaseline(o.value)} />
        </Box>
      </Inline>
      {note ? <Text>{note}</Text> : null}
      {rows.length > 0 ? (
        <LineChart data={rows} xAccessor="monthsOnBook" yAccessor="cdr" colorAccessor="cohort" title={CURVES_TITLE} subtitle={CURVES_SUBTITLE} height={360} />
      ) : null}
      <Text size="small">{CURVES_CAPTION}</Text>
      {target && baseline ? <DrillDown target={target} baseline={baseline} monthsOnBook={view.monthsOnBook} initialMonthsOnBook={view.defaults?.monthsOnBook ?? view.headlineMonthsOnBook} /> : null}
    </Stack>
  );
}
