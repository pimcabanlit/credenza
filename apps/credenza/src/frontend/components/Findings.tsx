// The Findings section: the findings saved from What drives it, newest first, and one finding on its own
// page (`findings/<id>`). A finding shows its figures as saved, never recomputed; the book loaded now only
// says whether it was loaded again since and whether the segment still has loans (docs/architecture.md,
// "The global page").

import React from 'react';
import { Box, DynamicTable, Heading, Icon, Inline, SectionMessage, Spinner, Stack, Tag, Text, xcss } from '@forge/react';
import { bookNote, comparisonWords, findingChips, findingRows, findingTiles, savedFacts, segmentWords } from '../findings-text';
import { useNavigation } from '../router';
import { useFinding, useFindings } from '../useInvestigation';
import { useSectionHeight } from '../useSectionHeight';
import { Card, CardHeading, Hinted, LinkText, SectionTitle, StatTile, Tiles } from './page';
import { End, tableHead } from './table-head';

/** The section's title (measured like the pinned header in Investigation.tsx) and a margin under the list. */
const TITLE = 70;
const scrolls = (height: number) => xcss({ maxHeight: `${height}px`, overflowY: 'auto', overflowX: 'auto' });

/** The list, or the finding the address names. */
export function FindingsSection({ findingId }: { findingId: string | null }) {
  return findingId ? <FindingPageView findingId={findingId} /> : <FindingsList />;
}

const COLUMNS = ['Segment', 'Cohorts', 'CDR in the segment', 'Change', 'Saved'];
const CDR_HINT = 'The cohort compared with, then the cohort, at the month on book, as saved.';
const FIGURES = new Set([2, 3]);

function FindingsList() {
  const { navigate } = useNavigation();
  const { value, error } = useFindings();
  const height = useSectionHeight(TITLE);

  let body: React.ReactNode;
  if (error) body = <Text>{error}</Text>;
  else if (!value) body = <Spinner label="Reading the findings" />;
  else if (value.state === 'NO_SETUP') body = <Text>Findings can be saved once Credenza is set up.</Text>;
  else if (value.findings.length === 0) {
    body = (
      <Card>
        <Stack space="space.100">
          <Heading as="h2" size="small">
            No findings yet
          </Heading>
          <Text color="color.text.subtle">On What drives it, find what drives a rise, then save it as a finding to come back to it.</Text>
        </Stack>
      </Card>
    );
  } else {
    const rows = findingRows(value.findings);
    body = (
      <Stack space="space.100">
        <Card>
          <DynamicTable
            label="Saved findings, newest first"
            head={tableHead(
              COLUMNS.map((name, i) => {
                const label = i === 2 ? <Hinted hint={CDR_HINT}>{name}</Hinted> : name;
                return { key: `c${i}`, content: FIGURES.has(i) ? <End>{label}</End> : label };
              }),
            )}
            rows={rows.map((r) => ({
              key: r.findingId,
              cells: [
                { key: 'c0', content: <LinkText onClick={() => navigate({ section: 'findings', findingId: r.findingId })}>{r.segment}</LinkText> },
                { key: 'c1', content: r.cohorts },
                { key: 'c2', content: <End>{r.values}</End> },
                { key: 'c3', content: <End>{r.change}</End> },
                { key: 'c4', content: r.saved },
              ],
            }))}
          />
        </Card>
        {value.more ? <Text color="color.text.subtle">{`The ${rows.length} newest findings are listed.`}</Text> : null}
      </Stack>
    );
  }
  return (
    <Stack space="space.300">
      <SectionTitle title="Findings" />
      <Box xcss={scrolls(height)}>{body}</Box>
    </Stack>
  );
}

const half = xcss({ flexGrow: 1, width: '0px', minWidth: '320px' });

function FindingPageView({ findingId }: { findingId: string }) {
  const { navigate } = useNavigation();
  const { value, error } = useFinding(findingId);
  const parent = { title: 'Findings', open: () => navigate('findings') };

  if (error || !value || value.outcome !== 'FOUND') {
    let body: React.ReactNode;
    if (error) body = <Text>{error}</Text>;
    else if (!value) body = <Spinner label="Reading the finding" />;
    else if (value.outcome === 'NO_SETUP') body = <Text>Findings can be read once Credenza is set up.</Text>;
    else body = <Text>There is no finding at this address. It may have been saved on another site.</Text>;
    return (
      <Stack space="space.300">
        <SectionTitle title="Finding" parent={parent} />
        {body}
      </Stack>
    );
  }

  const f = value.finding;
  const note = bookNote(f, value.book);
  const chips = findingChips(f);
  return (
    <Stack space="space.300">
      <SectionTitle title={segmentWords(f.segment)} parent={parent} />
      {note.warning ? (
        <SectionMessage appearance="warning" title={note.warning.title}>
          <Text>{note.warning.text}</Text>
        </SectionMessage>
      ) : null}
      <Tiles>
        {findingTiles(f).map((t) => (
          <StatTile key={t.label} label={t.label} value={t.value} />
        ))}
      </Tiles>
      <Inline space="space.200" rowSpace="space.200" shouldWrap alignBlock="stretch">
        <Box xcss={half}>
          <Card>
            <Stack space="space.150">
              <CardHeading title="What was found" hint="The drill-down's path from all loans to this segment, and the figures as they were saved." />
              <Text>{`${comparisonWords(f)}, the rise narrowed down to this segment.`}</Text>
              <Inline space="space.100" rowSpace="space.100" alignBlock="center" shouldWrap>
                {chips.map((chip, i) => (
                  <Inline key={chip} space="space.100" alignBlock="center">
                    {i > 0 ? <Icon glyph="chevron-right" label="then" size="small" /> : null}
                    <Tag text={chip} />
                  </Inline>
                ))}
              </Inline>
              {savedFacts(f).map((fact) => (
                <Inline key={fact.label} space="space.100">
                  <Text color="color.text.subtle">{fact.label}</Text>
                  <Text>{fact.value}</Text>
                </Inline>
              ))}
            </Stack>
          </Card>
        </Box>
        <Box xcss={half}>
          <Card>
            <Stack space="space.150">
              <CardHeading title="The book loaded now" hint="A finding is never worked out again. This says whether the book has changed since, and whether the segment still has loans in it." />
              {note.lines.length > 0 ? note.lines.map((line) => <Text key={line}>{line}</Text>) : <Text>It is the book this finding was saved from.</Text>}
            </Stack>
          </Card>
        </Box>
      </Inline>
    </Stack>
  );
}
