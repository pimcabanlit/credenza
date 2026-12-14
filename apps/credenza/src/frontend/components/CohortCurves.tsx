// The Cohort curves section: the two cohorts picked as two lines, and beside the chart the same figures as a
// table, with the month on book picked in bold, both cards one height. Drawn from the curves already read, with no new call.

import React from 'react';
import { Box, DynamicTable, Inline, LineChart, Stack, Text, xcss } from '@forge/react';
import { chartRows, CURVES_HINT, CURVES_TITLE, curveTable } from '../investigation-text';
import type { CurvesView } from '../../shared/investigation';
import type { EvidenceLevel } from '../workspace-text';
import { Card, CardHeading } from './page';
import { End, tableHead } from './table-head';

type Ready = Extract<CurvesView, { state: 'READY' }>;

const chartBox = xcss({ flexGrow: 1, width: '0px', minWidth: '420px' });
const tableBox = xcss({ width: '320px' });
/** With an evidence level beside the heading, which needs the room to stay on one line. */
const tableBoxLabelled = xcss({ width: '380px' });

interface Props {
  view: Ready;
  target: string;
  baseline: string;
  monthsOnBook: number;
  /** The space the section has under the pinned header; the chart shrinks to fit it, so it isn't cut off. */
  height: number;
  /** The cards' evidence level, where the section shows one (an investigation's Analysis). */
  level?: EvidenceLevel;
}

/** The chart card's heading and padding, which the chart itself doesn't get. */
const CHART_CHROME = 72;
const chartHeight = (space: number) => Math.min(320, Math.max(220, space - CHART_CHROME));

export function CurvesSection({ view, target, baseline, monthsOnBook, height, level }: Props) {
  const rows = chartRows(view, [target, baseline]);
  const table = curveTable(view, target, baseline, monthsOnBook);
  if (rows.length === 0) return null;
  const cell = (key: string, text: string, picked: boolean, end = true) => {
    const content = picked ? <Text weight="bold">{text}</Text> : text;
    return { key, content: end ? <End>{content}</End> : content };
  };
  return (
    <Inline space="space.200" rowSpace="space.200" shouldWrap alignBlock="stretch">
      <Box xcss={chartBox}>
        <Card fill>
          <Stack space="space.100">
            <CardHeading title={CURVES_TITLE} hint={CURVES_HINT} level={level} />
            <LineChart data={rows} xAccessor="monthsOnBook" yAccessor="cdr" colorAccessor="cohort" height={chartHeight(height)} showBorder={false} />
          </Stack>
        </Card>
      </Box>
      {target !== baseline ? (
        <Box xcss={level ? tableBoxLabelled : tableBox}>
          <Card fill>
            <Stack space="space.150">
              <CardHeading title="CDR by months on book" hint={CURVES_HINT} level={level} />
              <DynamicTable
                label="CDR by months on book"
                head={tableHead([
                  { key: 'm', content: 'Months' },
                  { key: 'b', content: <End>{baseline}</End> },
                  { key: 't', content: <End>{target}</End> },
                  { key: 'c', content: <End>Change</End> },
                ])}
                rows={table.map((r) => ({
                  key: String(r.monthsOnBook),
                  cells: [cell('m', String(r.monthsOnBook), r.picked, false), cell('b', r.baseline, r.picked), cell('t', r.target, r.picked), cell('c', r.change, r.picked)],
                }))}
              />
            </Stack>
          </Card>
        </Box>
      ) : null}
    </Inline>
  );
}
