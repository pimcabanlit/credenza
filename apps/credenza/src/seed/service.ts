// The synthetic book as the resolvers use it: where it stands, and the admin's load.

import { randomUUID } from 'node:crypto';
import { isJiraAdmin } from '../atlassian/admin';
import { forgeSql } from '../db/forge-sql';
import { queueSeedChunks } from '../jobs/queue';
import { isSetupReady } from '../setup/service';
import type { BookStatus, LoadBookResult } from '../shared/book';
import { EMPTY_BOOK, readBook, tableRows } from './progress';
import { startLoad } from './start';

const log = (line: string) => console.log(`[credenza-seed] ${line}`);

/** The latest load. Before setup is complete there are no tables to read, so it is EMPTY. */
export async function getBook(options: { withTableRows: boolean }): Promise<BookStatus> {
  if (!(await isSetupReady())) return EMPTY_BOOK;
  const book = await readBook(forgeSql);
  if (options.withTableRows && book.state === 'DONE') return { ...book, tableRows: await tableRows(forgeSql) };
  return book;
}

export function loadBook(): Promise<LoadBookResult> {
  return startLoad({
    isAdmin: () => isJiraAdmin(),
    setupReady: isSetupReady,
    runner: forgeSql,
    pushChunks: queueSeedChunks,
    now: () => new Date(),
    newId: randomUUID,
    log,
  });
}
