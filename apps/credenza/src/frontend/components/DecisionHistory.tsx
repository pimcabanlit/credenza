// Decision history (Phase 6, task 6; docs/architecture.md, "Govern"): who decided what, when and why, across
// investigations or for one, newest first, from the append-only decision log. A picker filters by
// investigation (the address `history/<id>`). Each line links its investigation, its follow-up's Jira issue,
// and the evidence on record then: the Jira keys to Jira, the pages to the investigation's Policies, the
// agent's explanation to its Explanation. Nothing here edits or deletes anything. Reasons and titles are a
// person's text, shown as text only.

import React from 'react';
import { Box, DynamicTable, Inline, Label, Link, Lozenge, Select, Spinner, Stack, Text, User, xcss } from '@forge/react';
import { emptyWords, historyNotes, historyWords, HISTORY_LEAD, issuePath, pickerOptions } from '../history-text';
import { useNavigation } from '../router';
import { useDecisionHistory } from '../useInvestigation';
import { plural } from '../workspace-text';
import { Card, LinkText, SectionTitle } from './page';
import { tableHead } from './table-head';

// The table is not put in a box that scrolls on its own: with a reason and links that wrap, a scroll bar
// coming and going changed the width the rows wrap to, and the page never settled. The page scrolls instead.
const pickerStyle = xcss({ width: '420px', maxWidth: '100%' });

export function DecisionHistorySection({ findingId }: { findingId: string | null }) {
  const { navigate } = useNavigation();
  const { value, error } = useDecisionHistory(findingId);

  let body: React.ReactNode;
  if (error) body = <Card><Text>{error}</Text></Card>;
  else if (!value) body = <Spinner label="Reading the decision history" />;
  else if (value.outcome !== 'READY')
    body = <Card><Text>{value.outcome === 'NO_SETUP' ? 'Decision history can be read once Credenza is set up.' : 'There is no investigation at this address. Pick another, or every investigation.'}</Text></Card>;
  else {
    const view = value;
    const options = pickerOptions(view);
    const lines = historyWords(view.lines);
    const open = (id: string, part: 'policies' | 'tickets' | 'explanation' | 'follow-ups' | null = null) => navigate({ section: 'investigations', findingId: id, part });
    body = (
      <Stack space="space.200">
        <Box xcss={pickerStyle}>
          <Label labelFor="credenza-history-investigation">Investigation</Label>
          <Select
            inputId="credenza-history-investigation"
            options={options}
            value={options.find((o) => o.value === (view.findingId ?? '')) ?? options[0]}
            onChange={(o: { value: string } | null) => o && navigate(o.value ? { section: 'history', findingId: o.value } : 'history')}
          />
        </Box>
        {lines.length === 0 ? (
          <Card><Text>{emptyWords(view)}</Text></Card>
        ) : (
          <Card>
                <DynamicTable
                  label="Decisions, newest first"
                  head={tableHead([
                    { key: 'when', width: 12, content: 'When' },
                    // Filtered to one investigation, its name is the picker's: the column is left out.
                    ...(view.findingId ? [] : [{ key: 'investigation', width: 16, content: 'Investigation' }]),
                    { key: 'what', width: view.findingId ? 36 : 28, content: 'Who and what' },
                    { key: 'why', width: view.findingId ? 42 : 34, content: 'Reason and evidence' },
                    { key: 'result', width: 10, content: 'Result' },
                  ])}
                  rows={lines.map((l) => ({
                    key: l.key,
                    cells: [
                      { key: 'when', content: <Text>{l.at}</Text> },
                      ...(view.findingId ? [] : [{ key: 'investigation', content: <LinkText onClick={() => open(l.findingId)}>{l.investigation}</LinkText> }]),
                      {
                        key: 'what',
                        content: (
                          <Inline space="space.075" rowSpace="space.025" alignBlock="center" shouldWrap>
                            {l.actorAccountId ? <User accountId={l.actorAccountId} /> : null}
                            <Text>{l.actorAccountId ? l.verb : l.lead}</Text>
                            {l.followUp ? <LinkText onClick={() => open(l.findingId, 'follow-ups')}>{l.followUp}</LinkText> : null}
                            {l.issueKey ? (
                              <Link href={issuePath(l.issueKey)} openNewTab>
                                {l.issueKey}
                              </Link>
                            ) : null}
                          </Inline>
                        ),
                      },
                      {
                        key: 'why',
                        content: (
                          <Stack space="space.050">
                            {l.reason ? <Text>{l.reason}</Text> : null}
                            {l.links ? (
                              <Inline space="space.075" rowSpace="space.025" shouldWrap>
                                {l.links.pages > 0 ? <LinkText onClick={() => open(l.findingId, 'policies')}>{plural(l.links.pages, 'Confluence page')}</LinkText> : null}
                                {l.links.issues.map((key) => (
                                  <Link key={key} href={issuePath(key)} openNewTab>
                                    {key}
                                  </Link>
                                ))}
                                {l.links.moreIssues > 0 ? <LinkText onClick={() => open(l.findingId, 'tickets')}>{`and ${l.links.moreIssues} more`}</LinkText> : null}
                                {l.links.explanation ? <LinkText onClick={() => open(l.findingId, 'explanation')}>{"the agent's explanation"}</LinkText> : null}
                              </Inline>
                            ) : null}
                            {!l.reason && !l.links ? <Text color="color.text.subtle">None</Text> : null}
                          </Stack>
                        ),
                      },
                      { key: 'result', content: l.result ? <Lozenge appearance={l.result.appearance}>{l.result.text}</Lozenge> : '' },
                    ],
                  }))}
                />
          </Card>
        )}
        {historyNotes(view).map((note) => (
          <Text key={note} size="small" color="color.text.subtle">
            {note}
          </Text>
        ))}
      </Stack>
    );
  }
  return (
    <Stack space="space.200">
      <SectionTitle title="Decision history" />
      <Text color="color.text.subtle">{HISTORY_LEAD}</Text>
      {body}
    </Stack>
  );
}
