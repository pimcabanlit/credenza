// A finding's Explanation tab (Phase 4, task 3; docs/architecture.md, "The checked explanation"): the
// Credenza agent's newest saved explanation, in its own words, with every number checked on the server
// against what Credenza's actions returned. A number no action returned is marked in bold red with
// "(not checked)", so the mark doesn't rely on colour alone. "Where each number came from" opens each
// checked number's figure and the action that returned it. The text is shown as text only.

import React, { useState } from 'react';
import { Box, Button, DynamicTable, Inline, SectionMessage, Spinner, Stack, Text, User } from '@forge/react';
import { rovo } from '@forge/bridge';
import type { ExplanationView } from '../../shared/explanation';
import { ASK_LABEL, checkHeadline, EMPTY, ROVO_FAILED, ROVO_OFF, explanationLines, MARK, MORE_NOTE, originRow, originsLabel, savedLine } from '../explanation-text';
import type { Loaded } from '../useInvestigation';
import { EXPLANATION_HINT } from '../workspace-text';
import { Card, CardHeading } from './page';
import { tableHead } from './table-head';

type Ready = Extract<ExplanationView, { outcome: 'READY' }>;

/**
 * Opens Rovo chat with the Credenza agent. With no prompt it sends nothing and the person asks in their own
 * words; with one (the Portfolio overview's signals), Rovo sends it to the new conversation. Says why when
 * Rovo is off on the site or won't open.
 */
export async function openCredenza(prompt?: string): Promise<string | null> {
  try {
    if (!(await rovo.isEnabled())) return ROVO_OFF;
    await rovo.open({ type: 'forge', agentName: 'Credenza', agentKey: 'credenza-agent', ...(prompt ? { prompt } : {}) });
    return null;
  } catch (error: unknown) {
    console.error('Could not open Rovo', error);
    return ROVO_FAILED;
  }
}

export function ExplanationTab({ explanation }: { explanation: Loaded<ExplanationView> & { reload: () => void } }) {
  if (explanation.error) return <Card>
      <Text>{explanation.error}</Text>
    </Card>;
  const view = explanation.value;
  if (!view) return <Card>
      <Spinner label="Reading the explanation" />
    </Card>;
  if (view.outcome === 'NO_SETUP') return <Card>
      <Text>The explanation can be read once Credenza is set up.</Text>
    </Card>;
  if (view.outcome === 'NOT_FOUND') return <Card>
      <Text>There is no finding at this address.</Text>
    </Card>;
  if (view.outcome === 'NONE') return <NoneSaved reload={explanation.reload} />;
  return <Saved view={view} reload={explanation.reload} />;
}

function NoneSaved({ reload }: { reload: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const ask = () => {
    setProblem(null);
    void openCredenza().then(setProblem);
  };
  return (
    <Card>
      <Stack space="space.150" alignInline="start">
        <Text>{EMPTY}</Text>
        <Inline space="space.100">
          <Button appearance="primary" onClick={ask}>
            {ASK_LABEL}
          </Button>
          <Button appearance="subtle" onClick={reload}>
            Read again
          </Button>
        </Inline>
        {problem ? (
          <SectionMessage appearance="warning">
            <Text>{problem}</Text>
          </SectionMessage>
        ) : null}
      </Stack>
    </Card>
  );
}

function Saved({ view, reload }: { view: Ready; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const headline = checkHeadline(view);
  return (
    <Stack space="space.200">
      <SectionMessage appearance={headline.appearance} title={headline.title}>
        <Text>{headline.line}</Text>
      </SectionMessage>
      <Card>
        <Stack space="space.150">
          <CardHeading title="The Credenza agent's explanation" level="DRIVER" levelHint={EXPLANATION_HINT} hint="Written by the Credenza agent in Rovo, from what Credenza's actions returned. Credenza checks every number in it each time this section opens." />
          <Inline space="space.050" alignBlock="center" shouldWrap>
            <User accountId={view.savedBy} />
            <Text color="color.text.subtle">{savedLine(view.savedAt)}</Text>
          </Inline>
          <Stack space="space.100">
            {explanationLines(view.segments).map((line, i) => (
              <Text key={i}>
                {line.map((s, j) =>
                  s.checked === false ? (
                    <Text key={j} as="strong" color="color.text.danger">
                      {`${s.text} ${MARK}`}
                    </Text>
                  ) : (
                    s.text
                  ),
                )}
              </Text>
            ))}
          </Stack>
          {view.more ? <Text color="color.text.subtle">{MORE_NOTE}</Text> : null}
          <Inline space="space.100">
            {view.origins.length > 0 ? (
              <Button appearance="default" onClick={() => setOpen(!open)}>
                {open ? 'Hide where each number came from' : originsLabel(view.origins.length)}
              </Button>
            ) : null}
            <Button appearance="subtle" onClick={reload}>
              Read again
            </Button>
          </Inline>
        </Stack>
      </Card>
      {open ? (
        <Card>
          <Box>
            <DynamicTable
              label="Where each number came from"
              head={tableHead([
                { key: 'number', width: 12, content: 'Number' },
                { key: 'figure', width: 33, content: 'Figure it matches' },
                { key: 'about', width: 30, content: 'About' },
                { key: 'by', width: 25, content: 'Returned by' },
              ])}
              rows={view.origins.map((o, i) => {
                const r = originRow(o);
                return {
                  key: `o${i}`,
                  cells: [
                    { key: 'number', content: r.number },
                    { key: 'figure', content: r.figure },
                    { key: 'about', content: r.about },
                    { key: 'by', content: r.returnedBy },
                  ],
                };
              })}
            />
          </Box>
        </Card>
      ) : null}
    </Stack>
  );
}
