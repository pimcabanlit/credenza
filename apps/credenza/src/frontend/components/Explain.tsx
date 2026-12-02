// A finding's Policies, Exception tickets and Past decisions tabs (docs/architecture.md, "Explain"). The loans by policy
// come from the book; the pages and tickets from Confluence and Jira, searched as the viewer. Their titles,
// summaries and statuses are the site's own text and are shown as text only.

import React from 'react';
import { Box, DynamicTable, Link, Spinner, Stack, Text, xcss } from '@forge/react';
import { blockedText, DECISIONS_LEAD, newestFirst, policyRows, ticketLines } from '../explain-text';
import type { ExplainView, FindingView } from '../../shared/investigation';
import type { Loaded } from '../useInvestigation';
import { Card, CardHeading, Hinted, LinkText } from './page';
import { End, tableHead } from './table-head';

/** The head band and five rows (about 42px and 28px each on the dev site), then the list scrolls inside its box. */
const fiveRows = xcss({ maxHeight: '186px', overflowY: 'auto' });

/** The words for an Explain that can't show its parts, or null when it can. */
function notReady(explain: Loaded<ExplainView>): React.ReactNode | null {
  if (explain.error) return <Text>{explain.error}</Text>;
  const value = explain.value;
  if (!value) return <Spinner label="Looking for the policies and tickets" />;
  switch (value.outcome) {
    case 'READY':
      return null;
    case 'NO_SETUP':
      return <Text>This can be read once Credenza is set up.</Text>;
    case 'NOT_FOUND':
      return <Text>There is no finding at this address.</Text>;
    case 'NO_BOOK':
      return <Text>The book isn't loaded now, so Credenza can't read which policies these loans were booked under. Load it from Credenza admin.</Text>;
    case 'NOT_EXPLAINED':
      return <Text>This finding has no month on book, so its loans can't be read by policy.</Text>;
  }
}

/** `onAnalysis` opens the investigation's Analysis, where the drill-down that found this segment is. */
export function PoliciesTab({ finding, explain, onAnalysis }: { finding: FindingView; explain: Loaded<ExplainView>; onAnalysis?: () => void }) {
  const waiting = notReady(explain);
  if (waiting || explain.value?.outcome !== 'READY') return <Card>{waiting}</Card>;
  const { policies, pages } = explain.value;
  const rows = policyRows(policies);
  const observed = finding.monthsOnBook === null ? '' : `, observed for ${finding.monthsOnBook} months`;
  const columns = [
    { name: 'Policy', width: 20 },
    { name: `${finding.baseline} loans`, width: 20 },
    { name: 'With an exception', width: 20, hint: 'Booked above the policy’s cap with an approved exception.' },
    { name: `${finding.target} loans`, width: 20 },
    { name: 'With an exception', width: 20, hint: 'Booked above the policy’s cap with an approved exception.' },
  ];
  return (
    <Stack space="space.200">
      <Card>
        <Stack space="space.150">
          <CardHeading title="Loans by policy" level="OBSERVED" hint={`The loans in this segment${observed}, by the underwriting policy they were booked under, from the book loaded now.`} />
          {rows.length === 0 ? (
            <Text>The book loaded now has no loans in this segment.</Text>
          ) : (
            <DynamicTable
              label="Loans in this segment by policy"
              head={tableHead(
                columns.map((c, i) => {
                  const label = c.hint ? <Hinted hint={c.hint}>{c.name}</Hinted> : c.name;
                  return { key: `c${i}`, width: c.width, content: i === 0 ? label : <End>{label}</End> };
                }),
              )}
              rows={rows.map((r) => ({
                key: r.policyVersion,
                cells: [
                  { key: 'c0', content: r.policyVersion },
                  { key: 'c1', content: <End>{r.baselineLoans}</End> },
                  { key: 'c2', content: <End>{r.baselineExceptions}</End> },
                  { key: 'c3', content: <End>{r.targetLoans}</End> },
                  { key: 'c4', content: <End>{r.targetExceptions}</End> },
                ],
              }))}
            />
          )}
          {onAnalysis ? (
            <Box>
              <LinkText onClick={onAnalysis}>Open the analysis</LinkText>
            </Box>
          ) : null}
        </Stack>
      </Card>
      <Card>
        <Stack space="space.150">
          <CardHeading title="Policy pages in Confluence" level="CONTEXT" hint="Searched as you, so only the pages you can see are listed." />
          {pages.state !== 'READY' ? (
            <Text>{blockedText(pages, 'pages')}</Text>
          ) : pages.versions.length === 0 ? (
            <Text>The loans in this segment have no policy to look for.</Text>
          ) : (
            pages.versions.map((v) => (
              <Stack key={v.policyVersion} space="space.050">
                <Text weight="medium">{v.policyVersion}</Text>
                {v.pages.length === 0 ? (
                  <Text color="color.text.subtle">{`Nothing found. Searched for: ${v.searchedFor}.`}</Text>
                ) : (
                  v.pages.map((p) => (
                    <Text key={p.id}>
                      <Link href={p.href} openNewTab>
                        {p.title}
                      </Link>
                      {p.space ? ` in ${p.space}` : ''}
                    </Text>
                  ))
                )}
              </Stack>
            ))
          )}
        </Stack>
      </Card>
    </Stack>
  );
}

export function TicketsTab({ finding, explain }: { finding: FindingView; explain: Loaded<ExplainView> }) {
  const waiting = notReady(explain);
  if (waiting || explain.value?.outcome !== 'READY') return <Card>{waiting}</Card>;
  const { tickets } = explain.value;
  return (
    <Card>
      <Stack space="space.150">
        <CardHeading title="Exception tickets in Jira" level="CONTEXT" hint="Tickets labelled with the exception numbers on this segment’s loans, searched as you, so only the tickets you can see are listed." />
        {tickets.state !== 'READY' ? (
          <Text>{blockedText(tickets, 'tickets')}</Text>
        ) : (
          <>
            {ticketLines(tickets, finding.target).map((line) => (
              <Text key={line}>{line}</Text>
            ))}
            {tickets.tickets.length > 0 ? (
              <Box xcss={fiveRows}>
                <DynamicTable
                  label="Exception tickets"
                  head={tableHead([
                    { key: 'key', width: 15, content: 'Ticket' },
                    { key: 'summary', width: 65, content: 'Summary' },
                    { key: 'status', width: 20, content: 'Status' },
                  ])}
                  rows={tickets.tickets.map((t) => ({
                    key: t.key,
                    cells: [
                      {
                        key: 'key',
                        content: (
                          <Link href={t.href} openNewTab>
                            {t.key}
                          </Link>
                        ),
                      },
                      { key: 'summary', content: t.summary },
                      { key: 'status', content: t.status ?? '' },
                    ],
                  }))}
                />
              </Box>
            ) : null}
          </>
        )}
      </Stack>
    </Card>
  );
}

/** Past decisions (Phase 5, task 4): the decision records Confluence holds for the segment's policy versions. */
export function DecisionsTab({ explain, onPolicies }: { explain: Loaded<ExplainView>; onPolicies?: () => void }) {
  const waiting = notReady(explain);
  if (waiting || explain.value?.outcome !== 'READY') return <Card>{waiting}</Card>;
  const { decisions } = explain.value;
  return (
    <Card>
      <Stack space="space.150">
        <CardHeading title="Past decisions in Confluence" level="CONTEXT" hint="Searched as you, so only the pages you can see are listed." />
        <Text color="color.text.subtle">{DECISIONS_LEAD}</Text>
        {decisions.state !== 'READY' ? (
          <Text>{blockedText(decisions, 'decisions')}</Text>
        ) : decisions.versions.length === 0 ? (
          <Text>The loans in this segment have no policy to look for.</Text>
        ) : (
          newestFirst(decisions.versions).map((v) => (
            <Stack key={v.policyVersion} space="space.050">
              <Text weight="medium">{v.policyVersion}</Text>
              {v.pages.length === 0 ? (
                <Text color="color.text.subtle">{`Nothing found. Searched for: ${v.searchedFor}.`}</Text>
              ) : (
                v.pages.map((p) => (
                  <Text key={p.id}>
                    <Link href={p.href} openNewTab>
                      {p.title}
                    </Link>
                    {p.space ? ` in ${p.space}` : ''}
                  </Text>
                ))
              )}
            </Stack>
          ))
        )}
        {onPolicies ? (
          <Box>
            <LinkText onClick={onPolicies}>Open the policies</LinkText>
          </Box>
        ) : null}
      </Stack>
    </Card>
  );
}
