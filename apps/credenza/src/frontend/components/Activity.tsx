// An investigation's Activity: who opened it and every change to it and to its follow-ups, newest first
// (src/investigation/decisions.ts, from the append-only decision log and, for changes from before the log,
// the follow-ups' own rows). Each line names the person, links the follow-up to its section and its Jira
// issue to Jira, and a status change shows its written reason and the evidence on record then. Reasons
// and titles are a person's text, shown as text only.

import React from 'react';
import { Box, DynamicTable, Inline, Link, Spinner, Stack, Text, User, xcss } from '@forge/react';
import type { ActivityView } from '../../shared/decisions';
import type { FollowUpsView } from '../../shared/follow-ups';
import type { Loaded } from '../useInvestigation';
import { activityNotes, activityWords } from '../workspace-text';
import { Card, CardHeading, LinkText } from './page';
import { tableHead } from './table-head';

/** The head band and about five lines (a line with a person is about 40px), then the list scrolls inside its box. */
// A line is a name and what it was about, two rows: about four lines show, then the list scrolls, so the
// card fits under the header at 1280 × 665.
const fiveLines = xcss({ maxHeight: '330px', overflowY: 'auto' });

interface Props {
  activity: Loaded<ActivityView>;
  /** The follow-ups once read, for each issue's address. */
  followUps?: FollowUpsView;
  onFollowUps: () => void;
}

export function ActivitySection({ activity, followUps, onFollowUps }: Props) {
  if (activity.error) return <Card>
      <Text>{activity.error}</Text>
    </Card>;
  const view = activity.value;
  if (!view) return <Card>
      <Spinner label="Reading the activity" />
    </Card>;
  if (view.outcome !== 'READY') return <Card>
      <Text>{view.outcome === 'NO_SETUP' ? 'The activity can be read once Credenza is set up.' : 'There is no investigation at this address.'}</Text>
    </Card>;

  const hrefs = new Map((followUps?.outcome === 'READY' ? followUps.actions : []).flatMap((a) => (a.jiraKey && a.href ? [[a.jiraKey, a.href] as const] : [])));
  const lines = activityWords(view.lines);
  return (
    <Stack space="space.150">
      <Card>
        <Stack space="space.150">
          <CardHeading title="Activity" hint="Every change to this investigation and its follow-ups, newest first, from Credenza's decision log. The log is only ever added to." />
          <Box xcss={fiveLines}>
          <DynamicTable
            label="The investigation's activity, newest first"
            head={tableHead([
              { key: 'when', width: 22, content: 'When' },
              { key: 'what', width: 78, content: 'What happened' },
            ])}
            rows={lines.map((l) => {
              const href = l.issueKey ? hrefs.get(l.issueKey) : undefined;
              return {
                key: l.key,
                cells: [
                  { key: 'when', content: l.at },
                  {
                    key: 'what',
                    content: (
                      <Stack space="space.050">
                        <Inline space="space.075" rowSpace="space.025" alignBlock="center" shouldWrap>
                          {l.actorAccountId ? <User accountId={l.actorAccountId} /> : null}
                          <Text>{l.actorAccountId ? l.verb : l.lead}</Text>
                          {l.followUp ? <LinkText onClick={onFollowUps}>{l.followUp}</LinkText> : null}
                          {l.issueKey ? (
                            href ? (
                              <Link href={href} openNewTab>
                                {l.issueKey}
                              </Link>
                            ) : (
                              <Text>{l.issueKey}</Text>
                            )
                          ) : null}
                        </Inline>
                        {l.reason ? <Text>{`Reason: ${l.reason}`}</Text> : null}
                        {l.evidence ? <Text color="color.text.subtle">{l.evidence}</Text> : null}
                      </Stack>
                    ),
                  },
                ],
              };
            })}
          />
          </Box>
        </Stack>
      </Card>
      {activityNotes(view).map((note) => (
        <Text key={note} color="color.text.subtle">
          {note}
        </Text>
      ))}
    </Stack>
  );
}
