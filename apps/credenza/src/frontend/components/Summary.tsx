// An investigation's Summary: the three figures as saved, where it stands (status, owner, who opened it and
// when), what was found (the drill-down's path), the book loaded now against it, and the next step, written
// by code from the status and the follow-ups (workspace-text.ts). The figures are never worked out again.

import React from 'react';
import { Box, Button, Icon, Inline, Lozenge, SectionMessage, Spinner, Stack, Tag, Text, User } from '@forge/react';
import { bookNote, comparisonWords, findingChips, findingTiles } from '../findings-text';
import type { Part } from '../routing';
import type { Deciding } from '../useInvestigation';
import { decisionsFor, nextStep, segmentLevel, standingFacts, STATUS, type Decision } from '../workspace-text';
import type { FollowUpsView } from '../../shared/follow-ups';
import type { FindingBookCheck, FindingView } from '../../shared/investigation';
import { BoxedText, Card, CardHeading, Evidence, Fact, LinkText, StatTile, Tiles } from './page';

interface Props {
  finding: FindingView;
  book: FindingBookCheck;
  /** The follow-ups once read; the next step waits for them. */
  followUps?: FollowUpsView;
  onOpen: (part: Part) => void;
  /** The decisions made here and what the last one answered. */
  deciding: Deciding;
  /** The statuses the server says this one may move to; absent until a decision answers. */
  next?: readonly FindingView['status'][];
  /** The viewer's account, for "Assign to me" and "Give it up"; absent when the page doesn't know it. */
  viewerAccountId?: string;
  /** Opens the dialog for a decision. */
  onDecide: (decision: Decision) => void;
}

export function SummarySection({ finding: f, book, followUps, onOpen, deciding, next, viewerAccountId, onDecide }: Props) {
  const note = bookNote(f, book);
  const chips = findingChips(f);
  const facts = standingFacts(f);
  const step = nextStep(f.status, followUps);
  const decisions = decisionsFor(f.status, next);
  const mine = viewerAccountId !== undefined && f.ownerAccountId === viewerAccountId;
  const busy = deciding.busy !== undefined;
  return (
    <Stack space="space.200">
      {note.warning ? (
        <SectionMessage appearance="warning" title={note.warning.title}>
          <Text>{note.warning.text}</Text>
        </SectionMessage>
      ) : null}
      <Inline space="space.100" alignBlock="center">
        <Evidence level="OBSERVED" />
        <BoxedText color="color.text.subtle">{`The figures as saved, with data to ${facts.dataTo}.`}</BoxedText>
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
            <Fact label="Owner">{f.ownerAccountId ? <User accountId={f.ownerAccountId} /> : <BoxedText>No owner</BoxedText>}</Fact>
            <Fact label="Opened">
              <Inline space="space.050" alignBlock="center" shouldWrap>
                {f.openedBy ? <User accountId={f.openedBy} /> : null}
                <BoxedText>{facts.opened}</BoxedText>
              </Inline>
            </Fact>
            {f.statusChangedBy && facts.statusChanged ? (
              <Fact label="Status changed">
                <Inline space="space.050" alignBlock="center" shouldWrap>
                  <User accountId={f.statusChangedBy} />
                  <BoxedText>{facts.statusChanged}</BoxedText>
                </Inline>
              </Fact>
            ) : null}
          </Inline>
          {/* A refusal of a status change shows in its dialog; this is the owner's. */}
          {deciding.refusal && deciding.busy === undefined && !deciding.dialogOpen ? (
            <SectionMessage appearance="warning">
              <Text>{deciding.refusal}</Text>
            </SectionMessage>
          ) : null}
          <Inline space="space.100" rowSpace="space.100" alignBlock="center" shouldWrap>
            {decisions.map((d) => (
              <Button key={d.to} appearance={d.primary ? 'primary' : 'default'} isDisabled={busy} onClick={() => onDecide(d)}>
                {d.label}
              </Button>
            ))}
            <Button appearance="subtle" isDisabled={busy} onClick={() => deciding.changeOwner(!mine)}>
              {mine ? 'Give it up' : 'Assign to me'}
            </Button>
            {deciding.busy === 'owner' ? <Spinner label="Changing the owner" size="small" /> : null}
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
