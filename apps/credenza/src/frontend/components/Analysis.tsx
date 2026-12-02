// An investigation's Analysis: the two cohorts' curves, and the drill-down for the investigation's own
// cohorts and month on book, run again on the book loaded now (src/investigation/analysis.ts): each
// cohort's CDR, the path and the steps. A line says whether it still ends on the segment that was saved;
// the saved figures, on Summary, never change. The curves and the figures are observed; the steps are
// potential drivers until a risk manager confirms the investigation.

import React from 'react';
import { Box, SectionMessage, Spinner, Stack, Text, xcss } from '@forge/react';
import { drillAnswer, headlineTiles } from '../investigation-text';
import type { Loaded } from '../useInvestigation';
import { analysisNote, segmentLevel } from '../workspace-text';
import type { AnalysisView, CurvesView, FindingView } from '../../shared/investigation';
import { CurvesSection } from './CohortCurves';
import { DrillPath, DrillTable } from './DrillDown';
import { Card, CardHeading, StatTile, Tiles } from './page';

type Curves = Extract<CurvesView, { state: 'READY' }>;

/** The chart's height here: Analysis scrolls, so the chart needn't shrink to fit. */
const CHART_SPACE = 372;

const sideways = xcss({ overflowX: 'auto' });
const tableWidth = xcss({ minWidth: '760px' });

export function AnalysisSection({ finding: f, analysis }: { finding: FindingView; analysis: Loaded<AnalysisView> }) {
  if (analysis.error) return <Card>
      <Text>{analysis.error}</Text>
    </Card>;
  const view = analysis.value;
  if (!view) return <Card>
      <Spinner label="Running the drill-down on the book loaded now" />
    </Card>;
  if (view.outcome === 'NO_SETUP') return <Card>
      <Text>The analysis can be read once Credenza is set up.</Text>
    </Card>;
  if (view.outcome === 'NOT_FOUND') return <Card>
      <Text>There is no investigation at this address.</Text>
    </Card>;
  if (view.outcome === 'NOT_ANALYSED') return <Card>
      <Text>This investigation has no month on book, so there is no drill-down to show for it.</Text>
    </Card>;

  const { drill, request } = view;
  const curves: Curves | undefined = view.curves.state === 'READY' ? view.curves : undefined;
  const note = analysisNote(view);
  const charted = curves && [request.target, request.baseline].every((g) => curves.curves.some((c) => c.group === g));
  return (
    <Stack space="space.200">
      {note.warning ? (
        <SectionMessage appearance="warning">
          <Text>{note.text}</Text>
        </SectionMessage>
      ) : (
        <Text color="color.text.subtle">{note.text}</Text>
      )}
      {'headline' in drill ? (
        <Tiles>
          {headlineTiles(drill.headline).map((t) => (
            <StatTile key={t.label} label={t.label} value={t.value} />
          ))}
        </Tiles>
      ) : null}
      {charted ? <CurvesSection view={curves} target={request.target} baseline={request.baseline} monthsOnBook={request.monthsOnBook} height={CHART_SPACE} level="OBSERVED" /> : null}
      {drill.outcome === 'FOUND' ? (
        <Card>
          <Stack space="space.150">
            <CardHeading
              title="What the drill-down found"
              level={view.asSaved ? segmentLevel(f.status) : 'DRIVER'}
              hint="Each step keeps the segment that explains the most of the change left, if it passes the thresholds on each column."
            />
            <DrillPath result={drill} />
            {/* Beside the menu the steps have less width than their columns need: the table scrolls sideways in its card. */}
            <Box xcss={sideways}>
              <Box xcss={tableWidth}>
                <DrillTable result={drill} />
              </Box>
            </Box>
          </Stack>
        </Card>
      ) : drill.outcome === 'NO_BOOK' ? null : (
        <Card>
          <Text>{drillAnswer(drill) ?? ''}</Text>
        </Card>
      )}
    </Stack>
  );
}
