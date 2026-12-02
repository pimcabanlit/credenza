// An investigation's Summary: the three figures as saved, where it stands (status, owner, who opened it and
// when), what was found (the drill-down's path), the book loaded now against it, and the next step, written
// by code from the status and the follow-ups (workspace-text.ts). The figures are never worked out again.

import React from 'react';
import { Box, Icon, Inline, Lozenge, SectionMessage, Stack, Tag, Text, User } from '@forge/react';
import { bookNote, comparisonWords, findingChips, findingTiles } from '../findings-text';
import type { Part } from '../routing';
import { nextStep, segmentLevel, standingFacts, STATUS } from '../workspace-text';
import type { FollowUpsView } from '../../shared/follow-ups';
import type { FindingBookCheck, FindingView } from '../../shared/investigation';
import { Card, CardHeading, Evidence, Fact, LinkText, StatTile, Tiles } from './page';

interface Props {
  finding: FindingView;
  book: FindingBookCheck;
  /** The follow-ups once read; the next step waits for them. */
  followUps?: FollowUpsView;
  onOpen: (part: Part) => void;
}

export function SummarySection({ finding: f, book, followUps, onOpen }: Props) {
  const note = bookNote(f, book);
  const chips = findingChips(f);
  const facts = standingFacts(f);
  const step = nextStep(f.status, followUps);
  return (
    <Stack space="space.200">
      {note.warning ? (
        <SectionMessage appearance="warning" title={note.warning.title}>
          <Text>{note.warning.text}</Text>
        </SectionMessage>
      ) : null}
      <Inline space="space.100" alignBlock="center">
        <Evidence level="OBSERVED" />
        <Text color="color.text.subtle">{`The figures as saved, with data to ${facts.dataTo}.`}</Text>
      </Inline>
      <Tiles>
        {findingTiles(f).map((t) => (
          <StatTile key={t.label} label={t.label} value={t.value} />
        ))}
      </Tiles>
      <Card>
        <Stack space="space.150">
          <CardHeading title="Where it stands" />
          <Inline space="space.400" rowSpace="space.150" shouldWrap>
            <Fact label="Status">
              <Box>
                <Lozenge appearance={STATUS[f.status].appearance}>{STATUS[f.status].text}</Lozenge>
              </Box>
            </Fact>
            <Fact label="Owner">{f.ownerAccountId ? <User accountId={f.ownerAccountId} /> : <Text>No owner</Text>}</Fact>
            <Fact label="Opened">
              <Inline space="space.050" alignBlock="center" shouldWrap>
                {f.openedBy ? <User accountId={f.openedBy} /> : null}
                <Text>{facts.opened}</Text>
              </Inline>
            </Fact>
            {f.statusChangedBy && facts.statusChanged ? (
              <Fact label="Status changed">
                <Inline space="space.050" alignBlock="center" shouldWrap>
                  <User accountId={f.statusChangedBy} />
                  <Text>{facts.statusChanged}</Text>
                </Inline>
              </Fact>
            ) : null}
          </Inline>
        </Stack>
      </Card>
      <Card>
        <Stack space="space.150">
          <CardHeading title="What was found" level={segmentLevel(f.status)} hint="The drill-down's path from all loans to this segment." />
          <Text>{`${comparisonWords(f)}, the rise narrowed down to this segment.`}</Text>
          <Inline space="space.100" rowSpace="space.100" alignBlock="center" shouldWrap>
            {chips.map((chip, i) => (
              <Inline key={chip} space="space.100" alignBlock="center">
                {i > 0 ? <Icon glyph="chevron-right" label="then" size="small" /> : null}
                <Tag text={chip} />
              </Inline>
            ))}
          </Inline>
          <Box>
            <LinkText onClick={() => onOpen('analysis')}>Open the analysis</LinkText>
          </Box>
        </Stack>
      </Card>
      <Card>
        <Stack space="space.150">
          <CardHeading title="The book loaded now" level="OBSERVED" hint="An investigation's figures are never worked out again. This says whether the book has changed since, and whether the segment still has loans in it." />
          {note.lines.length > 0 ? note.lines.map((line) => <Text key={line}>{line}</Text>) : <Text>It is the book this investigation was saved from.</Text>}
        </Stack>
      </Card>
      <Card>
        <Stack space="space.150">
          <CardHeading title="Next step" />
          <Text>{step.text}</Text>
          <Box>
            <LinkText onClick={() => onOpen(step.link.part)}>{step.link.label}</LinkText>
          </Box>
        </Stack>
      </Card>
    </Stack>
  );
}
