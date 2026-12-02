// The agent test set on Credenza admin (Phase 4, task 5; docs/architecture.md, "The agent test set"). Rovo
// has no API to put a question to an agent from code, so a Jira admin runs each fixed question by hand:
// "Ask in Rovo" records the time on the server and opens the Credenza agent with the question; the admin
// copies the agent's answer back here; "Score" checks it against the calls the agent recorded for that
// admin since (src/test-set/runs.ts). The pasted answer is shown as text only.

import React, { useEffect, useState } from 'react';
import { Box, Button, DynamicTable, Heading, Inline, Label, List, ListItem, LoadingButton, Lozenge, SectionMessage, Spinner, Stack, Text, TextArea, xcss } from '@forge/react';
import { makeInvoke, rovo } from '@forge/bridge';
import type { AdminPageResolvers } from '../../shared/resolvers';
import { ANSWER_KEPT, ANSWER_MAX, CREDENZA_AGENT, type ReadyTestSet, type TestCaseView, type TestSetResult, type TestSetView } from '../../shared/test-set';
import {
  ANSWER_LABEL,
  ASK_ONE_AT_A_TIME,
  askedLine,
  callsLine,
  failed,
  LOAD_FAILED,
  PICK_A_QUESTION,
  resultWord,
  ROVO_FAILED,
  ROVO_OFF,
  scoreAppearance,
  scoreLine,
  TEST_SET_INTRO,
} from '../test-set-text';
import { Card } from './page';
import { tableHead } from './table-head';

const invoke = makeInvoke<AdminPageResolvers>();

/** The head band and five rows, then the list scrolls inside its box. */
const fiveRows = xcss({ maxHeight: '236px', overflowY: 'auto' });

const valueOf = (event: unknown) => String((event as { target?: { value?: unknown } }).target?.value ?? '');

const Result = ({ c }: { c: Pick<TestCaseView, 'pass' | 'askedAt'> }) => {
  const word = resultWord(c);
  return <Lozenge appearance={word.appearance}>{word.text}</Lozenge>;
};

export function AgentTestSet() {
  const [view, setView] = useState<TestSetView>();
  const [loadError, setLoadError] = useState<string>();
  const [rovoOn, setRovoOn] = useState<boolean>();
  const [openId, setOpenId] = useState<string>();
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState<'ask' | 'score'>();
  const [notice, setNotice] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    invoke('getTestSet').then(
      (v) => !cancelled && setView(v),
      (error: unknown) => {
        console.error('Could not read the agent test set', error);
        if (!cancelled) setLoadError(LOAD_FAILED);
      },
    );
    Promise.resolve()
      .then(() => rovo.isEnabled())
      .then(
        (on) => !cancelled && setRovoOn(on === true),
        () => !cancelled && setRovoOn(false),
      );
    return () => {
      cancelled = true;
    };
  }, []);

  if (loadError) return <Text>{loadError}</Text>;
  if (!view) return <Spinner label="Loading the agent test set" />;

  const heading = <Heading as="h2">Agent test set</Heading>;
  if (view.state !== 'READY')
    return (
      <Stack space="space.200">
        {heading}
        <Text>{view.message}</Text>
      </Stack>
    );

  const ready: ReadyTestSet = view;
  const question = openId ? ready.cases.find((c) => c.caseId === openId) : undefined;
  const index = question ? ready.cases.indexOf(question) : -1;

  const applied = (result: TestSetResult): boolean => {
    if (!result.ok) {
      setNotice(result.message);
      return false;
    }
    setView(result.view);
    return true;
  };

  const open = (caseId: string) => {
    setOpenId(caseId);
    setAnswer('');
    setNotice(undefined);
  };

  const ask = async () => {
    if (!question) return;
    setBusy('ask');
    setNotice(undefined);
    try {
      // The time is recorded first, so every call the agent makes for this question comes after it.
      if (!applied(await invoke('askTestCase', { caseId: question.caseId }))) return;
      setAnswer('');
      try {
        await rovo.open({ type: 'forge', agentKey: CREDENZA_AGENT.key, agentName: CREDENZA_AGENT.name, prompt: question.question });
      } catch (error) {
        console.error('Could not open Rovo', error);
        setNotice(ROVO_FAILED);
      }
    } catch (error) {
      console.error('Could not record the question', error);
      setNotice(failed('record the question'));
    } finally {
      setBusy(undefined);
    }
  };

  const score = async () => {
    if (!question) return;
    setBusy('score');
    setNotice(undefined);
    try {
      applied(await invoke('scoreTestCase', { caseId: question.caseId, answer }));
    } catch (error) {
      console.error('Could not score the answer', error);
      setNotice(failed('score the answer'));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <Stack space="space.200">
      {heading}
      <Text>{TEST_SET_INTRO}</Text>
      <SectionMessage appearance={scoreAppearance(ready)}>
        <Text>{scoreLine(ready)}</Text>
      </SectionMessage>
      {rovoOn === false ? (
        <SectionMessage appearance="warning">
          <Text>{ROVO_OFF}</Text>
        </SectionMessage>
      ) : null}

      <Box xcss={fiveRows}>
        <DynamicTable
          label="Questions"
          head={tableHead([
            { key: 'id', width: 8, content: '' },
            { key: 'question', width: 62, content: 'Question' },
            { key: 'result', width: 15, content: 'Result' },
            { key: 'open', width: 15, content: '' },
          ])}
          rows={ready.cases.map((c) => ({
            key: c.caseId,
            cells: [
              { key: 'id', content: c.caseId },
              { key: 'question', content: c.question },
              { key: 'result', content: <Result c={c} /> },
              { key: 'open', content: <Button onClick={() => open(c.caseId)}>{c.caseId === openId ? 'Open now' : 'Open'}</Button> },
            ],
          }))}
        />
      </Box>

      {question ? (
        <Card>
          <Stack space="space.200">
            <Stack space="space.050">
              <Heading as="h3">{`${question.caseId}: ${question.question}`}</Heading>
              <Text color="color.text.subtle">{askedLine(question) ?? ASK_ONE_AT_A_TIME}</Text>
            </Stack>
            <Stack space="space.050">
              <Text weight="medium">It passes when the agent</Text>
              <List type="unordered">
                {question.expects.map((e) => (
                  <ListItem key={e}>{e}</ListItem>
                ))}
              </List>
            </Stack>
            <Inline space="space.100">
              <LoadingButton appearance="primary" isLoading={busy === 'ask'} isDisabled={rovoOn !== true || busy !== undefined} onClick={ask}>
                {question.askedAt ? 'Ask in Rovo again' : 'Ask in Rovo'}
              </LoadingButton>
              {index >= 0 && index < ready.cases.length - 1 ? <Button onClick={() => open(ready.cases[index + 1]!.caseId)}>Next question</Button> : null}
            </Inline>
            {question.askedAt ? (
              <Stack space="space.050">
                <Label labelFor="credenza-test-answer">{ANSWER_LABEL}</Label>
                <TextArea id="credenza-test-answer" value={answer} maxLength={ANSWER_MAX} minimumRows={6} onChange={(event) => setAnswer(valueOf(event))} />
                <Inline>
                  <LoadingButton isLoading={busy === 'score'} isDisabled={answer.trim() === '' || busy !== undefined} onClick={score}>
                    Score
                  </LoadingButton>
                </Inline>
              </Stack>
            ) : null}
            {notice ? <Text>{notice}</Text> : null}
            {question.pass !== null ? (
              <Stack space="space.100">
                <Inline space="space.100" alignBlock="center">
                  <Result c={question} />
                  <Text>{callsLine(question.calls)}</Text>
                </Inline>
                <DynamicTable
                  label="Checks"
                  head={tableHead([
                    { key: 'check', width: 50, content: 'Check' },
                    { key: 'result', width: 12, content: 'Result' },
                    { key: 'detail', width: 38, content: 'What was found' },
                  ])}
                  rows={question.checks.map((c, i) => ({
                    key: String(i),
                    cells: [
                      { key: 'check', content: c.label },
                      { key: 'result', content: <Lozenge appearance={c.pass ? 'success' : 'removed'}>{c.pass ? 'Pass' : 'Fail'}</Lozenge> },
                      { key: 'detail', content: c.detail ?? '' },
                    ],
                  }))}
                />
                {question.answer ? <Text>{`Scored answer${question.answer.length >= ANSWER_KEPT ? ', its start' : ''}: ${question.answer}`}</Text> : null}
              </Stack>
            ) : null}
          </Stack>
        </Card>
      ) : (
        <Text color="color.text.subtle">{PICK_A_QUESTION}</Text>
      )}
    </Stack>
  );
}
