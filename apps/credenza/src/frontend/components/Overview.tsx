// The Overview section: the book in three figures, where to look first, and each year at the headline month
// on book. Before the book is loaded it says where things stand and what the other sections will do.

import React from 'react';
import { Box, Button, DynamicTable, Heading, Inline, Stack, Text, xcss } from '@forge/react';
import { periodText, whenText } from '../book-text';
import { bookSpan, comparisonTile, whereToLook, yearRows } from '../investigation-text';
import type { BookStatus } from '../../shared/book';
import type { CurvesView } from '../../shared/investigation';
import { Card, CardHeading, StatTile, Tiles } from './page';
import { End, tableHead } from './table-head';

type Ready = Extract<CurvesView, { state: 'READY' }>;

const half = xcss({ flexGrow: 1, width: '0px', minWidth: '320px' });

interface Props {
  view: Ready;
  book?: BookStatus;
  /** Runs the drill-down on the comparison the page opens on; absent when there is none. */
  onFind?: () => void;
  running: boolean;
}

export function Overview({ view, book, onFind, running }: Props) {
  const comparison = comparisonTile(view);
  const sentence = whereToLook(view);
  const span = bookSpan(view);
  const rows = yearRows(view);
  const mob = view.headlineMonthsOnBook;
  return (
    <Stack space="space.300">
      <Tiles>
        <StatTile label="Loans in the book" value={(book?.loansWritten ?? 0).toLocaleString('en-US')} hint={span ? `${view.quarters.length} quarters, ${span}` : undefined} />
        <StatTile label="Data to" value={periodText(view.asOfPeriod)} hint={book?.finishedAt ? `Loaded ${whenText(book.finishedAt)}` : undefined} />
        {comparison ? <StatTile label={comparison.label} value={comparison.value} hint={comparison.hint} /> : null}
      </Tiles>
      <Inline space="space.200" rowSpace="space.200" shouldWrap alignBlock="start">
        {sentence ? (
          <Box xcss={half}>
            <Card>
              <Stack space="space.150">
                <Heading as="h2" size="small">
                  Where to look first
                </Heading>
                <Text>{sentence}</Text>
                {onFind ? (
                  <Box>
                    <Button appearance="primary" isDisabled={running} onClick={onFind}>
                      Find potential drivers
                    </Button>
                  </Box>
                ) : null}
              </Stack>
            </Card>
          </Box>
        ) : null}
        <Box xcss={half}>
          <Card>
            <Stack space="space.150">
              <CardHeading title={`Each year at ${mob} months`} hint="Each figure counts only the loans observed for that many months." />
              <DynamicTable
                label={`Each year's CDR at ${mob} months`}
                head={tableHead([
                  { key: 'cohort', content: 'Cohort' },
                  { key: 'cdr', content: <End>{`CDR at ${mob} months`}</End> },
                  { key: 'loans', content: <End>Loans counted</End> },
                ])}
                rows={rows.map((r) => ({
                  key: r.cohort,
                  cells: [
                    { key: 'cohort', content: r.cohort },
                    { key: 'cdr', content: <End>{r.cdr}</End> },
                    { key: 'loans', content: <End>{r.loans}</End> },
                  ],
                }))}
              />
            </Stack>
          </Card>
        </Box>
      </Inline>
    </Stack>
  );
}

const third = xcss({ flexGrow: 1, width: '0px', minWidth: '220px' });

const STEPS = [
  { title: 'Cohort curves', text: 'See which cohort defaults faster than the one before it.' },
  { title: 'Potential drivers', text: 'Narrow the rise down to the loans behind it.' },
  { title: 'Investigations', text: 'Start an investigation from a potential driver, read the policies and past tickets behind it, and approve follow-up work in Jira.' },
];

/** Where setup or the book stands, the admin's way to load it, and on the Overview what each section does. */
export function NotLoadedOverview({ status, action, showSteps }: { status: React.ReactNode; action: React.ReactNode; showSteps: boolean }) {
  return (
    <Stack space="space.300">
      <Stack space="space.150">
        {status}
        {action ? <Box>{action}</Box> : null}
      </Stack>
      {showSteps ? (
        <Inline space="space.200" rowSpace="space.200" shouldWrap alignBlock="stretch">
          {STEPS.map((s, i) => (
            <Box key={s.title} xcss={third}>
              <Card>
                <Stack space="space.100">
                  <Heading as="h2" size="small">{`${i + 1}. ${s.title}`}</Heading>
                  <Text color="color.text.subtle">{s.text}</Text>
                </Stack>
              </Card>
            </Box>
          ))}
        </Inline>
      ) : null}
    </Stack>
  );
}
