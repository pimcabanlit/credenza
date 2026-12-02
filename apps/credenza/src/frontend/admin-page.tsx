// The admin page (Jira settings > Apps > Credenza admin), shown to Jira admins only. Setup, with
// "Run setup again", the synthetic book, with "Load the synthetic book", the follow-up project
// (components/FollowUpProject.tsx), the sample policy pages and tickets (components/SampleContent.tsx)
// and the agent test set (components/AgentTestSet.tsx). Every write is checked on the server: Administer
// Jira, and at most one load at a time.

import React, { useState } from 'react';
import ForgeReconciler, { Button, Heading, SectionMessage, Stack, Text } from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { AdminPageResolvers } from '../shared/resolvers';
import { AgentTestSet } from './components/AgentTestSet';
import { BookStatus } from './components/BookStatus';
import { FollowUpProject } from './components/FollowUpProject';
import { SampleContent } from './components/SampleContent';
import { SetupStatus } from './components/SetupStatus';
import { useBookStatus } from './useBookStatus';
import { useSetupStatus } from './useSetupStatus';

const invoke = makeInvoke<AdminPageResolvers>();

type Note = { appearance: 'information' | 'warning' | 'error'; text: string };

function NoteMessage({ note }: { note?: Note }) {
  if (!note) return null;
  return (
    <SectionMessage appearance={note.appearance}>
      <Text>{note.text}</Text>
    </SectionMessage>
  );
}

const App = () => {
  const setup = useSetupStatus();
  const ready = setup.status?.state === 'READY';
  const book = useBookStatus(ready);
  const [busy, setBusy] = useState<'setup' | 'book'>();
  const [setupNote, setSetupNote] = useState<Note>();
  const [bookNote, setBookNote] = useState<Note>();

  const runSetupAgain = () => {
    setBusy('setup');
    setSetupNote(undefined);
    invoke('runSetupAgain')
      .then((result) => {
        setSetupNote(
          result.queued
            ? { appearance: 'information', text: 'Setup is queued. This page updates when it finishes.' }
            : { appearance: 'warning', text: result.message ?? 'Setup was not queued.' },
        );
        setup.reload();
      })
      .catch((error: unknown) => {
        console.error('Could not run setup again', error);
        setSetupNote({ appearance: 'error', text: 'Credenza could not queue setup. Reload the page and try again.' });
      })
      .finally(() => setBusy(undefined));
  };

  const loadBook = () => {
    setBusy('book');
    setBookNote(undefined);
    invoke('loadBook')
      .then((result) => {
        if (!result.started) setBookNote({ appearance: 'warning', text: result.message ?? 'The load did not start.' });
        book.reload();
      })
      .catch((error: unknown) => {
        console.error('Could not load the book', error);
        setBookNote({ appearance: 'error', text: 'Credenza could not start the load. Reload the page and try again.' });
      })
      .finally(() => setBusy(undefined));
  };

  const loading = book.book?.state === 'LOADING';
  return (
    <Stack space="space.200">
      <Heading as="h1">Credenza admin</Heading>

      <Heading as="h2">Setup</Heading>
      <SetupStatus view={setup} audience="admin" />
      <Text>Running setup again is safe: it creates only the tables that are missing and changes no data.</Text>
      <Stack space="space.100" alignInline="start">
        <Button onClick={runSetupAgain} isDisabled={busy !== undefined || setup.status?.state === 'SETTING_UP'}>
          Run setup again
        </Button>
      </Stack>
      <NoteMessage note={setupNote} />

      <Heading as="h2">Synthetic book</Heading>
      {ready ? (
        <Stack space="space.200">
          <BookStatus view={book} audience="admin" />
          <Text>
            Every loan is made up by Credenza&apos;s generator; none comes from a real lender. Loading again replaces the book quarter by
            quarter and keeps findings and actions.
          </Text>
          <Stack space="space.100" alignInline="start">
            <Button appearance="primary" onClick={loadBook} isDisabled={busy !== undefined || loading || !book.book}>
              {book.book?.state === 'EMPTY' ? 'Load the synthetic book' : 'Load the synthetic book again'}
            </Button>
          </Stack>
          <NoteMessage note={bookNote} />
        </Stack>
      ) : (
        <Text>The book can be loaded once setup is complete.</Text>
      )}

      <FollowUpProject />

      {ready ? <SampleContent key={`${book.book?.state ?? ''} ${book.book?.finishedAt ?? ''}`} /> : null}

      {ready ? <AgentTestSet /> : null}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
