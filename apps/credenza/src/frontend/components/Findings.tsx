// The Findings section: the findings saved from What drives it, newest first, and one finding on its own
// page (`findings/<id>`) in four tabs: the finding, its policies, its exception tickets and its follow-ups. A finding
// shows its figures as saved, never recomputed; the book loaded now only says whether it was loaded again
// since and whether the segment still has loans (docs/architecture.md, "The global page", "Explain" and "Act").

import React, { useState } from 'react';
import { Box, DynamicTable, Heading, Icon, Inline, SectionMessage, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Tag, Text, xcss } from '@forge/react';
import { bookNote, comparisonWords, findingChips, findingRows, findingTiles, savedFacts, segmentWords } from '../findings-text';
import { useNavigation } from '../router';
import { useExplain, useExplanation, useFinding, useFindings, useFollowUps, useRelatedWork } from '../useInvestigation';
import { useSectionHeight } from '../useSectionHeight';
import { PoliciesTab, TicketsTab } from './Explain';
import { ExplanationTab } from './Explanation';
import { RelatedWorkTab } from './RelatedWork';
import { FollowUpsTab } from './FollowUps';
import { Card, CardHeading, Hinted, LinkText, SectionTitle, StatTile, Tiles } from './page';
import { End, tableHead } from './table-head';
import type { FindingBookCheck, FindingView } from '../../shared/investigation';

/** The section's title (measured like the pinned header in Investigation.tsx) and a margin under the list. */
const TITLE = 70;
const scrolls = (height: number) => xcss({ maxHeight: `${height}px`, overflowY: 'auto', overflowX: 'auto' });

/** The list, or the finding the address names. */
export function FindingsSection({ findingId }: { findingId: string | null }) {
  return findingId ? <FindingPageView findingId={findingId} /> : <FindingsList />;
}

/** Each column's name and share of the width, so no short value wraps onto a second line. */
const COLUMNS = [
  { name: 'Segment', width: 25 },
  { name: 'Cohorts', width: 19 },
  { name: 'Months on book', width: 10 },
  { name: 'CDR in the segment', width: 17, hint: 'The cohort compared with, then the cohort, at that month on book, as saved.' },
  { name: 'Change', width: 9, hint: 'In percentage points.' },
  { name: 'Saved', width: 20 },
];
const FIGURES = new Set([2, 3, 4]);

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
    // Only the list scrolls in its box: a spinner there would show the box's scroll bar.
    body = (
      <Box xcss={scrolls(height)}>
        <Stack space="space.100">
          <Card>
            <DynamicTable
              label="Saved findings, newest first"
              head={tableHead(
                COLUMNS.map((c, i) => {
                  const label = c.hint ? <Hinted hint={c.hint}>{c.name}</Hinted> : c.name;
                  return { key: `c${i}`, width: c.width, content: FIGURES.has(i) ? <End>{label}</End> : label };
                }),
              )}
              rows={rows.map((r) => ({
                key: r.findingId,
                cells: [
                  { key: 'c0', content: <LinkText onClick={() => navigate({ section: 'findings', findingId: r.findingId })}>{r.segment}</LinkText> },
                  { key: 'c1', content: r.cohorts },
                  { key: 'c2', content: <End>{r.monthsOnBook}</End> },
                  { key: 'c3', content: <End>{r.values}</End> },
                  { key: 'c4', content: <End>{r.change}</End> },
                  { key: 'c5', content: r.saved },
                ],
              }))}
            />
          </Card>
          {value.more ? <Text color="color.text.subtle">{`The ${rows.length} newest findings are listed.`}</Text> : null}
        </Stack>
      </Box>
    );
  }
  return (
    <Stack space="space.300">
      <SectionTitle title="Findings" />
      {body}
    </Stack>
  );
}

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

  return <FoundFinding finding={value.finding} book={value.book} parent={parent} />;
}

/** The Related work and Explanation tabs' places among the finding's tabs. */
const RELATED_TAB = 3;
const EXPLANATION_TAB = 4;

/** A finding that was read: its title, then the finding, its policies, its exception tickets, its related work, the agent's explanation and its follow-ups in tabs. */
function FoundFinding({ finding: f, book, parent }: { finding: FindingView; book: FindingBookCheck; parent: { title: string; open: () => void } }) {
  // Read once the finding is shown, so its figures don't wait for the searches.
  const explain = useExplain(f.findingId);
  // After Explain settles, so the drafts can name the exception tickets it found and stored.
  const explained = explain.value !== undefined || explain.error !== undefined;
  const followUps = useFollowUps(f.findingId, explained);
  // Read each time the Explanation tab opens, so a save in Rovo shows without reloading the page.
  const [explanationOpened, setExplanationOpened] = useState(0);
  const explanation = useExplanation(f.findingId, explanationOpened);
  // Teamwork Graph is asked each time the Related work tab opens, once Explain has stored the pages and tickets.
  const [relatedOpened, setRelatedOpened] = useState(0);
  const related = useRelatedWork(f.findingId, relatedOpened, explained);
  const opened = (index: number) => {
    if (index === RELATED_TAB) setRelatedOpened((n) => n + 1);
    if (index === EXPLANATION_TAB) setExplanationOpened((n) => n + 1);
  };
  const note = bookNote(f, book);
  const chips = findingChips(f);
  return (
    <Stack space="space.300">
      <SectionTitle title={segmentWords(f.segment)} parent={parent} />
      <Tabs id="finding-tabs" onChange={opened}>
        <TabList>
          <Tab>Finding</Tab>
          <Tab>Policies</Tab>
          <Tab>Exception tickets</Tab>
          <Tab>Related work</Tab>
          <Tab>Explanation</Tab>
          <Tab>Follow-ups</Tab>
        </TabList>
        <TabPanel>
          <Box xcss={panel}>
            <FindingTab finding={f} note={note} chips={chips} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={panel}>
            <PoliciesTab finding={f} explain={explain} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={panel}>
            <TicketsTab finding={f} explain={explain} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={panel}>
            <RelatedWorkTab related={related} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={panel}>
            <ExplanationTab explanation={explanation} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={panel}>
            <FollowUpsTab followUps={followUps} waiting={!explained} />
          </Box>
        </TabPanel>
      </Tabs>
    </Stack>
  );
}

/** Room between the tab names and what a tab shows, and the panel the full width. */
const panel = xcss({ paddingBlockStart: 'space.200', width: '100%' });

/** The finding as saved: the figures, the path, and the book loaded now against it. */
function FindingTab({ finding: f, note, chips }: { finding: FindingView; note: ReturnType<typeof bookNote>; chips: string[] }) {
  return (
    <Stack space="space.300">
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
      <Card>
        <Stack space="space.150">
          <CardHeading title="What was found" hint="The drill-down's path from all loans to this segment. The figures above are as they were saved." />
          <Text>{`${comparisonWords(f)}, the rise narrowed down to this segment.`}</Text>
          <Inline space="space.100" rowSpace="space.100" alignBlock="center" shouldWrap>
            {chips.map((chip, i) => (
              <Inline key={chip} space="space.100" alignBlock="center">
                {i > 0 ? <Icon glyph="chevron-right" label="then" size="small" /> : null}
                <Tag text={chip} />
              </Inline>
            ))}
          </Inline>
          <Inline space="space.400" rowSpace="space.100" shouldWrap>
            {savedFacts(f).map((fact) => (
              <Stack key={fact.label} space="space.025">
                <Text size="small" weight="medium" color="color.text.subtle">
                  {fact.label}
                </Text>
                <Text>{fact.value}</Text>
              </Stack>
            ))}
          </Inline>
        </Stack>
      </Card>
      <Card>
        <Stack space="space.150">
          <CardHeading title="The book loaded now" hint="A finding is never worked out again. This says whether the book has changed since, and whether the segment still has loans in it." />
          {note.lines.length > 0 ? note.lines.map((line) => <Text key={line}>{line}</Text>) : <Text>It is the book this finding was saved from.</Text>}
        </Stack>
      </Card>
    </Stack>
  );
}
