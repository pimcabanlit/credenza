// The Potential drivers section: the drill-down's answer for the cohorts and month on book picked above. Three
// tiles (each cohort's CDR and the change), the path it narrowed the rise down, and a table of its steps,
// each name and figure explained on hover, and "Start investigation" to keep where it ends. With no path, the
// plain answer.

import React from 'react';
import { Box, Button, DynamicTable, Icon, Inline, SectionMessage, Spinner, Stack, Tag, Text, Tooltip } from '@forge/react';
import { columnHint, drillAnswer, explainsHint, headlineTiles, pathChips, segmentHint, stepCells, stepColumns } from '../investigation-text';
import type { DrillDownView } from '../../shared/investigation';
import { Card, Hinted, StatTile, Tiles } from './page';
import { End, tableHead } from './table-head';

interface Props {
  running: boolean;
  /** The result and error for the picks above; absent until "Find potential drivers" runs for them. */
  result?: DrillDownView;
  error?: string;
  /** Saves the segment the drill-down ends on as a finding; the server runs it again for these picks. */
  onSave: () => void;
  saving: boolean;
  /** Why the last save for these picks saved nothing. */
  saveAnswer?: string;
}

/** The columns that hold figures, right-aligned. */
const FIGURES = new Set([2, 3, 4, 5, 6, 7, 8]);
const EXPLAINS = 6;

export function DriversSection({ running, result, error, onSave, saving, saveAnswer }: Props) {
  if (running) return <Spinner label="Finding the potential drivers" />;
  if (error) {
    return (
      <SectionMessage appearance="error" title="Could not run the drill-down">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }
  if (!result) return <Text color="color.text.subtle">Pick two cohorts and a month on book, then Find potential drivers.</Text>;

  const tiles =
    'headline' in result ? (
      <Tiles>
        {headlineTiles(result.headline).map((t) => (
          <StatTile key={t.label} label={t.label} value={t.value} />
        ))}
      </Tiles>
    ) : null;
  if (result.outcome !== 'FOUND') {
    return (
      <Stack space="space.200">
        {tiles}
        <SectionMessage appearance={result.outcome === 'INVALID' ? 'warning' : 'information'}>
          <Text>{drillAnswer(result) ?? ''}</Text>
        </SectionMessage>
      </Stack>
    );
  }

  return (
    <Stack space="space.200">
      {tiles}
      <DrillPath result={result} />
      <Card>
        <DrillTable result={result} />
      </Card>
      <Inline space="space.150" alignBlock="center">
        <Box>
          <Button isDisabled={saving} onClick={onSave}>
            Start investigation
          </Button>
        </Box>
        {saving ? <Spinner label="Starting the investigation" size="small" /> : null}
      </Inline>
      {saveAnswer ? (
        <SectionMessage appearance="warning" title="No investigation was started">
          <Text>{saveAnswer}</Text>
        </SectionMessage>
      ) : null}
    </Stack>
  );
}

type Found = Extract<DrillDownView, { outcome: 'FOUND' }>;

/** The path the drill-down narrowed the rise down, as chips: all loans, then each step's segment. */
export function DrillPath({ result }: { result: Found }) {
  const chips = pathChips(result.steps);
  return (
    <Inline space="space.100" rowSpace="space.100" alignBlock="center" shouldWrap>
      <Text size="small" weight="medium" color="color.text.subtle">
        Narrowed down
      </Text>
      {chips.map((chip, i) => (
        <Inline key={chip} space="space.100" alignBlock="center">
          {i > 0 ? <Icon glyph="chevron-right" label="then" size="small" /> : null}
          <Tag text={chip} />
        </Inline>
      ))}
    </Inline>
  );
}

/** The steps as a table, one line each, every name and figure explained on hover. */
export function DrillTable({ result }: { result: Found }) {
  const columns = stepColumns(result.headline);
  const head = tableHead(
    columns.map((name, i) => {
      const hint = columnHint(i, result.thresholds);
      const label = hint ? <Hinted hint={hint}>{name}</Hinted> : name;
      return { key: `c${i}`, content: FIGURES.has(i) ? <End>{label}</End> : label };
    }),
  );
  const rows = result.steps.map((step, i) => ({
    key: `step-${i}`,
    cells: stepCells(step, i).map((text, j) => {
      // A Tooltip shows only around an element, not bare text, so a cell with a hint is a Text.
      let content: React.ReactNode = text;
      const code = j === 1 ? segmentHint(step.dimension, step.segment) : null;
      if (code) content = <Tooltip content={code}><Text>{text}</Text></Tooltip>;
      if (j === EXPLAINS) content = <Tooltip content={explainsHint(step, i)}><Text>{text}</Text></Tooltip>;
      return { key: `c${j}`, content: FIGURES.has(j) ? <End>{content}</End> : content };
    }),
  }));
  return <DynamicTable head={head} rows={rows} label="The steps that narrow the rise down" />;
}
