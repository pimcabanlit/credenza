// Locate: "Find what drives it" runs the drill-down on the server for the cohorts picked above and
// a month on book, and shows its path as a table, or a plain answer when there is no path.

import React, { useState } from 'react';
import { Box, Button, DynamicTable, Heading, Inline, Label, SectionMessage, Select, Spinner, Stack, Text, xcss } from '@forge/react';
import { drillAnswer, headlineText, STEP_CAPTION, STEP_COLUMNS, stepCells } from '../investigation-text';
import { useDrillDown } from '../useInvestigation';
import type { DrillDownView } from '../../shared/investigation';

const pickerStyle = xcss({ width: '200px' });

interface Props {
  target: string;
  baseline: string;
  /** The months on book the aggregates hold, and the one the page opens on. */
  monthsOnBook: number[];
  initialMonthsOnBook: number;
}

export function DrillDown({ target, baseline, monthsOnBook, initialMonthsOnBook }: Props) {
  const [mob, setMob] = useState(initialMonthsOnBook);
  const drill = useDrillDown();
  const options = monthsOnBook.map((m) => ({ label: `${m} months`, value: m }));
  const current = drill.request && drill.request.target === target && drill.request.baseline === baseline && drill.request.monthsOnBook === mob;

  return (
    <Stack space="space.200">
      <Heading as="h2">Locate: what drives the change</Heading>
      <Text>{`Compares ${target} with ${baseline} and narrows the change down to the segments that explain it.`}</Text>
      <Inline space="space.200" alignBlock="end" shouldWrap>
        <Box xcss={pickerStyle}>
          <Label labelFor="credenza-mob">Months on book</Label>
          <Select
            inputId="credenza-mob"
            options={options}
            value={options.find((o) => o.value === mob) ?? null}
            onChange={(o: { value: number } | null) => o && setMob(o.value)}
          />
        </Box>
        <Button appearance="primary" isDisabled={drill.running} onClick={() => drill.run({ target, baseline, monthsOnBook: mob })}>
          Find what drives it
        </Button>
        {drill.running ? <Spinner label="Running the drill-down" /> : null}
      </Inline>
      {current && !drill.running ? <Result error={drill.error} result={drill.result} /> : null}
    </Stack>
  );
}

function Result({ error, result }: { error?: string; result?: DrillDownView }) {
  if (error) {
    return (
      <SectionMessage appearance="error" title="Could not run the drill-down">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }
  if (!result) return null;
  const answer = drillAnswer(result);
  const headline = 'headline' in result ? <Text>{headlineText(result.headline)}</Text> : null;
  if (result.outcome !== 'FOUND') {
    return (
      <Stack space="space.100">
        {headline}
        <SectionMessage appearance={result.outcome === 'INVALID' ? 'warning' : 'information'}>
          <Text>{answer ?? ''}</Text>
        </SectionMessage>
      </Stack>
    );
  }
  const head = { cells: STEP_COLUMNS.map((c, i) => ({ key: `c${i}`, content: c })) };
  const rows = result.steps.map((step, i) => ({
    key: `step-${i}`,
    cells: stepCells(step, i).map((cell, j) => ({ key: `c${j}`, content: cell })),
  }));
  return (
    <Stack space="space.100">
      {headline}
      <DynamicTable head={head} rows={rows} label="The drill-down's steps" />
      <Text size="small">{STEP_CAPTION}</Text>
    </Stack>
  );
}
