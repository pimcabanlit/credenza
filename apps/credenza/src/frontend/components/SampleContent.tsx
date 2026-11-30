// The admin page's "Sample policy pages and tickets" (docs/build-plan.md, D2): the admin picks a
// Confluence space and a Jira project, reads what will be made, and confirms in a dialog. The page then
// asks the resolver for one step at a time (the pages, then 50 tickets a step) until it is done, and
// shows how far it got. Every step is checked again on the server.

import React, { useCallback, useEffect, useState } from 'react';
import {
  Box,
  Button,
  Heading,
  Inline,
  Label,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { AdminPageResolvers } from '../../shared/resolvers';
import type { SampleRecord, SampleView } from '../../shared/sample';
import { progressText, progressValue, recordLines, sampleIntro, sampleSummary } from '../sample-text';

const invoke = makeInvoke<AdminPageResolvers>();

/** Every step makes the pages or 50 tickets, so 40 covers the 1,000-ticket cap with room to spare. */
const MAX_STEPS = 40;
/** The option that leaves the Confluence pages out. */
const NO_SPACE = '';

const pickerBox = xcss({ width: '320px' });

type Note = { appearance: 'success' | 'warning' | 'error'; text: string };
type Option = { label: string; value: string };

export function SampleContent() {
  const [view, setView] = useState<SampleView>();
  const [loadError, setLoadError] = useState<string>();
  const [tick, setTick] = useState(0);
  const [space, setSpace] = useState<Option>();
  const [project, setProject] = useState<Option>();
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<SampleRecord | null>(null);
  const [note, setNote] = useState<Note>();
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    invoke('getSampleContent')
      .then((result) => {
        if (cancelled) return;
        setView(result);
        setLoadError(undefined);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Could not read the sample content', error);
        setLoadError('Credenza could not read the sample content. Reload the page to try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  const confluenceReady = view?.confluence.state === 'READY';
  // Without Confluence the pages are left out; with it, the admin picks a space or leaves them out.
  const spaceKey = confluenceReady ? (space ? space.value || null : undefined) : null;
  const spaceName = spaceKey ? (space?.label ?? null) : null;

  const run = async () => {
    if (!project || spaceKey === undefined) return;
    setConfirming(false);
    setRunning(true);
    setNote(undefined);
    setProgress(view?.record ?? null);
    try {
      for (let step = 0; step < MAX_STEPS; step += 1) {
        const result = await invoke('addSampleContent', { spaceKey, projectKey: project.value, confirmed: true });
        if (result.record) setProgress(result.record);
        if (!result.ok) {
          setNote({ appearance: 'warning', text: result.message ?? 'Credenza stopped. Add the sample content again to make the rest.' });
          return;
        }
        if (result.done) {
          setNote({ appearance: 'success', text: 'The sample pages and tickets are all there.' });
          return;
        }
      }
      setNote({ appearance: 'warning', text: 'Credenza stopped after many steps. Add the sample content again to make the rest.' });
    } catch (error: unknown) {
      console.error('Could not add the sample content', error);
      setNote({ appearance: 'error', text: 'Credenza could not add the sample content. Reload the page and try again: what was made is kept.' });
    } finally {
      setRunning(false);
      reload();
    }
  };

  const body = () => {
    if (loadError) return <SectionMessage appearance="error"><Text>{loadError}</Text></SectionMessage>;
    if (!view) return <Spinner label="Reading the sample content" />;
    if (view.blocked || !view.plan) return <Text>{view.blocked ?? 'Load the synthetic book first.'}</Text>;
    const plan = view.plan;
    const spaces: Option[] = [...view.confluence.spaces.map((s) => ({ label: s.name, value: s.key })), { label: 'Leave the pages out', value: NO_SPACE }];
    const projects: Option[] = view.jira.projects.map((p) => ({ label: p.name, value: p.key }));
    const ready = project !== undefined && spaceKey !== undefined && view.jira.state === 'READY';
    const shown = running ? progress : (progress ?? view.record);
    return (
      <Stack space="space.200">
        <Text>{sampleIntro(plan)}</Text>
        <Inline space="space.300" shouldWrap>
          <Stack space="space.050">
            <Label labelFor="sample-space">Confluence space</Label>
            {confluenceReady ? (
              <Box xcss={pickerBox}>
                <Select inputId="sample-space" options={spaces} value={space} onChange={(o: Option) => setSpace(o)} placeholder="Choose a space" isDisabled={running} />
              </Box>
            ) : (
              <Box xcss={pickerBox}>
                <Text>{view.confluence.message}</Text>
              </Box>
            )}
          </Stack>
          <Stack space="space.050">
            <Label labelFor="sample-project">Jira project</Label>
            {view.jira.state === 'READY' ? (
              <Box xcss={pickerBox}>
                <Select inputId="sample-project" options={projects} value={project} onChange={(o: Option) => setProject(o)} placeholder="Choose a project" isDisabled={running} />
              </Box>
            ) : (
              <Box xcss={pickerBox}>
                <Text>{view.jira.message}</Text>
              </Box>
            )}
          </Stack>
        </Inline>
        {view.confluence.truncated || view.jira.truncated ? <Text size="small">Only the first 100 spaces and 50 projects are listed.</Text> : null}
        <Stack space="space.100" alignInline="start">
          <Button onClick={() => setConfirming(true)} isDisabled={!ready || running}>
            Add the sample content
          </Button>
        </Stack>
        {running ? (
          <Stack space="space.050">
            <ProgressBar value={progressValue(progress)} ariaLabel={progressText(progress)} />
            <Text size="small">{progressText(progress)}</Text>
          </Stack>
        ) : null}
        {note ? (
          <SectionMessage appearance={note.appearance}>
            <Text>{note.text}</Text>
          </SectionMessage>
        ) : null}
        {shown ? (
          <SectionMessage appearance="information" title="Added so far">
            <Stack space="space.050">
              {recordLines(shown).map((line) => (
                <Text key={line}>{line}</Text>
              ))}
            </Stack>
          </SectionMessage>
        ) : null}
        <ModalTransition>
          {confirming && project ? (
            <Modal onClose={() => setConfirming(false)}>
              <ModalHeader>
                <ModalTitle>Add the sample content?</ModalTitle>
              </ModalHeader>
              <ModalBody>
                <Stack space="space.100">
                  {sampleSummary(plan, spaceName, project.label).map((line) => (
                    <Text key={line}>{line}</Text>
                  ))}
                </Stack>
              </ModalBody>
              <ModalFooter>
                <Button appearance="subtle" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
                <Button appearance="primary" onClick={() => void run()}>
                  Add them
                </Button>
              </ModalFooter>
            </Modal>
          ) : null}
        </ModalTransition>
      </Stack>
    );
  };

  return (
    <Stack space="space.200">
      <Heading as="h2">Sample policy pages and tickets</Heading>
      {body()}
    </Stack>
  );
}
