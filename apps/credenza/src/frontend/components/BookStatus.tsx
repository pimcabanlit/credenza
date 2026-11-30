// Where the synthetic book stands: a progress bar while it loads, the counts once it is loaded, and
// a plain error if a quarter failed.

import React from 'react';
import { ProgressBar, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { bookMessage } from '../book-text';
import type { Audience } from '../setup-text';
import type { BookStatusView } from '../useBookStatus';

interface Props {
  view: BookStatusView;
  audience: Audience;
}

export function BookStatus({ view, audience }: Props) {
  if (view.loadError) {
    return (
      <SectionMessage appearance="error" title="Could not read the book">
        <Text>{view.loadError}</Text>
      </SectionMessage>
    );
  }
  const book = view.book;
  if (!book) return <Spinner label="Reading the book" />;
  const message = bookMessage(book, audience);
  return (
    <SectionMessage appearance={message.appearance} title={message.title}>
      <Stack space="space.100">
        {message.lines.map((line) => (
          <Text key={line}>{line}</Text>
        ))}
        {book.state === 'LOADING' ? (
          <ProgressBar value={book.chunksTotal === 0 ? 0 : book.chunksDone / book.chunksTotal} ariaLabel={`${book.chunksDone} of ${book.chunksTotal} quarters loaded`} />
        ) : null}
        {book.tableRows ? (
          <Text size="small">
            {Object.entries(book.tableRows)
              .map(([table, rows]) => `${table} ${rows.toLocaleString('en-US')}`)
              .join(' · ')}
          </Text>
        ) : null}
      </Stack>
    </SectionMessage>
  );
}
