// The Credenza panel on a follow-up issue (Jira's issue view, on the right with the issue's details;
// manifest.yml, `jira:issueContext`). Jira draws it only on issues carrying Credenza's `credenza-action`
// property; what it shows comes from the resolver, which reads Credenza's own rows for the issue's key
// (src/investigation/issue-context.ts). One read when it opens. The words are in issue-context-text.ts.

import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, Heading, Inline, Lozenge, SectionMessage, Spinner, Stack, Text, Tooltip, User } from '@forge/react';
import { makeInvoke, router } from '@forge/bridge';
import { investigationPath, PANEL_TEXT, panelFacts } from './issue-context-text';
import type { Part } from './routing';
import { EVIDENCE, segmentLevel, STATUS } from './workspace-text';
import { BoxedText, LinkText } from './components/page';
import type { IssueContextView } from '../shared/issue-context';
import { GLOBAL_PAGE_KEY } from '../shared/investigation';
import type { IssueContextResolvers } from '../shared/resolvers';

const invoke = makeInvoke<IssueContextResolvers>();

type Read = { state: 'LOADING' } | { state: 'READY'; view: IssueContextView } | { state: 'ERROR' };

/** Opens the investigation in Credenza's global page, at its Summary or one of its sections. */
function open(findingId: string, part: Part | null = null) {
  router
    .navigate({ target: 'module', moduleKey: GLOBAL_PAGE_KEY, path: investigationPath(findingId, part) })
    .catch((error: unknown) => console.error('Could not open the investigation', error));
}

export function Linked({ view }: { view: Extract<IssueContextView, { outcome: 'LINKED' }> }) {
  const f = view.finding;
  const facts = panelFacts(view);
  const level = EVIDENCE[segmentLevel(f.status)];
  return (
    <Stack space="space.200">
      <Text color="color.text.subtle">{PANEL_TEXT.lead}</Text>
      <Stack space="space.075">
        <Inline space="space.075" rowSpace="space.075" alignBlock="center" shouldWrap>
          <Lozenge appearance={STATUS[f.status].appearance}>{STATUS[f.status].text}</Lozenge>
          <Tooltip content={level.hint}>
            <Lozenge appearance={level.appearance}>{level.text}</Lozenge>
          </Tooltip>
        </Inline>
        <Heading as="h3" size="small">
          {facts.name}
        </Heading>
        <Text>{facts.cohorts}</Text>
      </Stack>
      <Stack space="space.075">
        {facts.figures.map((fig) => (
          <Inline key={fig.label} space="space.100" spread="space-between" alignBlock="center">
            <Text color="color.text.subtle">{fig.label}</Text>
            <BoxedText weight="bold">{fig.value}</BoxedText>
          </Inline>
        ))}
        <Tooltip content={PANEL_TEXT.figuresHint}>
          <Text size="small" color="color.text.subtlest">
            {facts.dataTo}
          </Text>
        </Tooltip>
        <Box>
          <LinkText onClick={() => open(f.findingId, 'analysis')}>{PANEL_TEXT.showRows}</LinkText>
        </Box>
      </Stack>
      {facts.people.length > 0 ? (
        <Stack space="space.150">
          {facts.people.map((p) => (
            <Stack key={p.verb} space="space.050">
              <Inline space="space.050" rowSpace="space.050" alignBlock="center" shouldWrap>
                <Text color="color.text.subtle">{p.verb}</Text>
                <User accountId={p.accountId} />
              </Inline>
              {/* On a line of its own: the panel is too narrow for it beside the name, where it wrapped. */}
              {p.when ? <BoxedText size="small" color="color.text.subtlest">{p.when}</BoxedText> : null}
            </Stack>
          ))}
        </Stack>
      ) : null}
      <Box>
        <Button appearance="primary" onClick={() => open(f.findingId)}>
          {PANEL_TEXT.open}
        </Button>
      </Box>
    </Stack>
  );
}

const App = () => {
  const [read, setRead] = useState<Read>({ state: 'LOADING' });
  const load = useCallback(() => {
    setRead({ state: 'LOADING' });
    invoke('getIssueContext')
      .then((view) => setRead({ state: 'READY', view }))
      .catch((error: unknown) => {
        console.error('Could not read the issue context', error);
        setRead({ state: 'ERROR' });
      });
  }, []);
  useEffect(load, [load]);

  // A sentence that says to try again comes with the button that does.
  const retry = (text: string, warning = false) => (
    <Stack space="space.100">
      {warning ? (
        <SectionMessage appearance="warning">
          <Text>{text}</Text>
        </SectionMessage>
      ) : (
        <Text>{text}</Text>
      )}
      <Box>
        <Button onClick={load}>{PANEL_TEXT.tryAgain}</Button>
      </Box>
    </Stack>
  );

  if (read.state === 'LOADING') return <Spinner label={PANEL_TEXT.loading} />;
  if (read.state === 'ERROR') return retry(PANEL_TEXT.error, true);
  const { view } = read;
  switch (view.outcome) {
    case 'LINKED':
      return <Linked view={view} />;
    case 'NO_ACCESS':
      return view.state === 'UNCHECKED' ? retry(view.message) : <Text>{view.message}</Text>;
    case 'NOT_READY':
      return retry(PANEL_TEXT.notReady);
    case 'NOT_LINKED':
      return (
        <Stack space="space.075">
          <Text>{PANEL_TEXT.notLinked}</Text>
          <Text size="small" color="color.text.subtlest">
            {PANEL_TEXT.movedHint}
          </Text>
        </Stack>
      );
  }
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
