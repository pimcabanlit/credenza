// Remediation (Phase 6, task 5; docs/architecture.md, "Act"): every follow-up across investigations, with
// its investigation, Credenza's status, and Jira's status, assignee and due date now, read as the viewer,
// and Overdue where the date has passed and the issue isn't Done. Reads only. Titles are a person's text,
// shown as text only.

import React from 'react';
import { Box, DynamicTable, Link, Lozenge, SectionMessage, Spinner, Stack, Text, User, xcss } from '@forge/react';
import { useNavigation } from '../router';
import { credenzaStatus, dueWords, EMPTY, jiraWords, NOT_ON_ISSUE, REMEDIATION_LEAD, remediationNotes, TILES } from '../remediation-text';
import { useRemediation } from '../useInvestigation';
import { useSectionHeight } from '../useSectionHeight';
import { Card, LinkText, SectionTitle, StatTile, Tiles } from './page';
import { tableHead } from './table-head';

/** The title, the lead and the tiles above the table. */
const ABOVE = 230;
const scrolls = (height: number) => xcss({ maxHeight: `${height}px`, overflowY: 'auto', overflowX: 'auto' });

export function RemediationSection() {
  const { navigate } = useNavigation();
  const { value, error } = useRemediation();
  const height = useSectionHeight(ABOVE);

  let body: React.ReactNode;
  if (error) body = <Card><Text>{error}</Text></Card>;
  else if (!value) body = <Spinner label="Reading the follow-ups" />;
  else if (value.outcome === 'NO_SETUP') body = <Card><Text>Remediation can be read once Credenza is set up.</Text></Card>;
  else {
    const view = value;
    body = (
      <Stack space="space.200">
        <Tiles>
          {TILES(view.counts).map((t) => (
            <StatTile key={t.label} label={t.label} value={t.value} hint={t.hint} />
          ))}
        </Tiles>
        {view.jiraNote ? (
          <SectionMessage appearance="warning">
            <Text>{view.jiraNote}</Text>
          </SectionMessage>
        ) : null}
        {view.rows.length === 0 ? (
          <Card><Text>{EMPTY}</Text></Card>
        ) : (
          <Box xcss={scrolls(Math.max(height, 240))}>
            <Stack space="space.100">
              <Card>
                <DynamicTable
                  label="Follow-ups across investigations, newest first"
                  head={tableHead([
                    { key: 'title', width: 30, content: 'Follow-up' },
                    { key: 'investigation', width: 20, content: 'Investigation' },
                    { key: 'credenza', width: 10, content: 'Credenza' },
                    { key: 'jira', width: 11, content: 'Jira' },
                    { key: 'assignee', width: 13, content: 'Assignee' },
                    { key: 'due', width: 10, content: 'Due' },
                    { key: 'overdue', width: 6, content: '' },
                  ])}
                  rows={view.rows.map((r) => {
                    const jira = jiraWords(r);
                    const status = credenzaStatus(r);
                    return {
                      key: r.actionId,
                      cells: [
                        {
                          key: 'title',
                          content: (
                            <Stack space="space.025">
                              {r.jiraKey && r.href ? (
                                <Link href={r.href} openNewTab>
                                  {r.jiraKey}
                                </Link>
                              ) : null}
                              <Text>{r.title}</Text>
                            </Stack>
                          ),
                        },
                        { key: 'investigation', content: <LinkText onClick={() => navigate({ section: 'investigations', findingId: r.findingId, part: 'follow-ups' })}>{r.investigation}</LinkText> },
                        { key: 'credenza', content: <Lozenge appearance={status.appearance}>{status.text}</Lozenge> },
                        { key: 'jira', content: 'lozenge' in jira ? <Lozenge appearance={jira.lozenge.appearance}>{jira.lozenge.text}</Lozenge> : <Text color="color.text.subtle">{jira.text}</Text> },
                        { key: 'assignee', content: r.assignee ? <Stack space="space.025"><User accountId={r.assignee} />{r.notOnIssue.assignee ? <Text size="small" color="color.text.subtle">{NOT_ON_ISSUE}</Text> : null}</Stack> : <Text color="color.text.subtle">None</Text> },
                        { key: 'due', content: r.dueDate ? <Stack space="space.025"><Text>{dueWords(r)}</Text>{r.notOnIssue.dueDate ? <Text size="small" color="color.text.subtle">{NOT_ON_ISSUE}</Text> : null}</Stack> : <Text color="color.text.subtle">None</Text> },
                        { key: 'overdue', content: r.overdue ? <Lozenge appearance="removed">Overdue</Lozenge> : '' },
                      ],
                    };
                  })}
                />
              </Card>
              {remediationNotes(view).map((note) => (
                <Text key={note} size="small" color="color.text.subtle">
                  {note}
                </Text>
              ))}
            </Stack>
          </Box>
        )}
      </Stack>
    );
  }
  return (
    <Stack space="space.200">
      <SectionTitle title="Remediation" />
      <Text color="color.text.subtle">{REMEDIATION_LEAD}</Text>
      {body}
    </Stack>
  );
}
