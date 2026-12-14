// Every section before the book is loaded: where setup or the load stands, the admin's way to load it, and on
// the Portfolio overview what the other sections will do.

import React from 'react';
import { Box, Heading, Inline, Stack, Text, xcss } from '@forge/react';
import { Card } from './page';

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
              <Card fill>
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
