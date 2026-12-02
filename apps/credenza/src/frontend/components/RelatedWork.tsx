// A finding's Related work tab (Phase 4, task 4; docs/architecture.md, "Related work"): what Teamwork Graph
// links to the finding's policy pages, exception tickets and follow-up issues, read as the viewer. Three
// cards: the pages the policy pages link to, the work linked to the tickets and follow-ups, and who owns and
// wrote the policy pages. Titles and summaries are the site's own text, shown as text only.

import React from 'react';
import { Box, DynamicTable, Link, SectionMessage, Spinner, Stack, Text, User, xcss } from '@forge/react';
import type { RelatedWorkView } from '../../shared/investigation';
import { CAPTION, CARDS, fromWords, NOTHING_LINKED, PARTIAL, relatedNotReady, startedLine } from '../related-text';
import type { Loaded } from '../useInvestigation';
import { Card, CardHeading } from './page';
import { tableHead } from './table-head';

/** The head band and five rows, then the list scrolls inside its box (as on the Exception tickets tab). */
const fiveRows = xcss({ maxHeight: '186px', overflowY: 'auto' });

type Ready = Extract<RelatedWorkView, { outcome: 'READY' }>;

function ListCard({ card, empty, children }: { card: { title: string; hint: string }; empty: boolean; children: React.ReactNode }) {
  return (
    <Card>
      <Stack space="space.150">
        <CardHeading title={card.title} hint={card.hint} level="CONTEXT" />
        {empty ? <Text color="color.text.subtle">{NOTHING_LINKED}</Text> : <Box xcss={fiveRows}>{children}</Box>}
      </Stack>
    </Card>
  );
}

function Lists({ view }: { view: Ready }) {
  return (
    <Stack space="space.200">
      <Stack space="space.050">
        <Text>{CAPTION}</Text>
        <Text color="color.text.subtle">{startedLine(view)}</Text>
      </Stack>
      {view.partial ? <SectionMessage appearance="warning">
          <Text>{PARTIAL}</Text>
        </SectionMessage> : null}
      <ListCard card={CARDS.issues} empty={view.issues.length === 0}>
        <DynamicTable
          label={CARDS.issues.title}
          head={tableHead([
            { key: 'key', width: 15, content: 'Work item' },
            { key: 'summary', width: 55, content: 'Summary' },
            { key: 'from', width: 30, content: 'Linked from' },
          ])}
          rows={view.issues.map((i) => ({
            key: i.key,
            cells: [
              { key: 'key', content: <Link href={i.href}>{i.key}</Link> },
              { key: 'summary', content: i.summary },
              { key: 'from', content: fromWords(i.from) },
            ],
          }))}
        />
      </ListCard>
      <ListCard card={CARDS.pages} empty={view.pages.length === 0}>
        <DynamicTable
          label={CARDS.pages.title}
          head={tableHead([
            { key: 'page', width: 55, content: 'Page' },
            { key: 'from', width: 45, content: 'Linked from' },
          ])}
          rows={view.pages.map((p) => ({
            key: p.id,
            cells: [
              {
                key: 'page',
                content: (
                  <Link href={p.href} openNewTab>
                    {p.title}
                  </Link>
                ),
              },
              { key: 'from', content: fromWords(p.from) },
            ],
          }))}
        />
      </ListCard>
      <ListCard card={CARDS.people} empty={view.people.length === 0}>
        <DynamicTable
          label={CARDS.people.title}
          head={tableHead([
            { key: 'person', width: 35, content: 'Person' },
            { key: 'role', width: 65, content: 'Role' },
          ])}
          rows={view.people.map((p) => ({
            key: p.accountId,
            cells: [
              { key: 'person', content: <User accountId={p.accountId} /> },
              { key: 'role', content: p.roles.join('; ') },
            ],
          }))}
        />
      </ListCard>
    </Stack>
  );
}

export function RelatedWorkTab({ related }: { related: Loaded<RelatedWorkView> }) {
  if (related.error) return <Card>
      <Text>{related.error}</Text>
    </Card>;
  const view = related.value;
  if (!view) return <Card>
      <Spinner label="Asking Teamwork Graph" />
    </Card>;
  const line = relatedNotReady(view);
  if (line !== null || view.outcome !== 'READY') return <Card>
      <Text>{line}</Text>
    </Card>;
  return <Lists view={view} />;
}
