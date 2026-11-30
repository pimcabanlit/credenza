// The load from the admin's click to the last chunk, on an in-memory stand-in for Forge SQL that
// understands the seed's statements (test/support/fake-seed-db.ts). The SQL itself is tested on a
// real TiDB in packages/core/test/integration/seed.test.ts.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AsyncEvent } from '@forge/events';
import { cohortsOf, DEFAULT_CONFIG, type GeneratorConfig } from '@credenza/core';
import type { JobBody } from '../src/jobs/queue';
import { runSeedChunk, MAX_CHUNK_RETRIES, type SeedChunkBody } from '../src/seed/chunk';
import { plainSeedError } from '../src/seed/errors';
import { bookStatus, loansTotal, readBook, tableRows } from '../src/seed/progress';
import { RUN_STALE_AFTER_MS, startLoad, type StartDeps } from '../src/seed/start';
import { bookMessage, periodText, progressLine, whenText } from '../src/frontend/book-text';
import { FakeSeedDb } from './support/fake-seed-db';

const small: GeneratorConfig = { ...DEFAULT_CONFIG, loansPerMonth: 20 };
const cohorts = cohortsOf(small);
const T0 = Date.parse('2026-12-01T09:00:00Z');

let db: FakeSeedDb;
let clock: number;
let pushed: { runId: string; cohort: string }[];
let ids: number;
const lines: string[] = [];

const deps = (over: Partial<StartDeps> = {}): StartDeps => ({
  isAdmin: async () => true,
  setupReady: async () => true,
  runner: db.runner,
  pushChunks: async (runId, list) => {
    pushed.push(...list.map((cohort) => ({ runId, cohort })));
  },
  now: () => new Date(clock),
  newId: () => `0b7d9e4a-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  log: (line) => lines.push(line),
  ...over,
});

const event = (body: SeedChunkBody, retryCount?: number): AsyncEvent<JobBody> => ({
  queueName: 'credenza-jobs',
  jobId: 'job',
  eventId: `${body.runId}-${body.cohort}`,
  body,
  ...(retryCount === undefined ? {} : { retryContext: { retryCount, retryReason: 'FUNCTION_RETRY_REQUEST', retryData: null } }),
});

const deliver = (body: SeedChunkBody, retryCount?: number) => runSeedChunk(event(body, retryCount), body, { runner: db.runner, now: () => new Date(clock), log: (l) => lines.push(l) });
const chunkBody = (p: { runId: string; cohort: string }): SeedChunkBody => ({ type: 'SEED_CHUNK', ...p });

beforeEach(() => {
  db = new FakeSeedDb();
  clock = T0;
  pushed = [];
  ids = 0;
  lines.length = 0;
});

describe('starting a load', () => {
  it('refuses anyone who is not a Jira admin, and before setup is complete, writing nothing', async () => {
    expect(await startLoad(deps({ isAdmin: async () => false }), small)).toEqual({ started: false, message: 'Only a Jira admin can load the synthetic book.' });
    expect((await startLoad(deps({ setupReady: async () => false }), small)).started).toBe(false);
    expect(db.statements).toEqual([]);
    expect(pushed).toEqual([]);
  });

  it('writes the run, RUNNING with its generator settings, then queues one chunk per quarter', async () => {
    expect(await startLoad(deps(), small)).toEqual({ started: true });
    expect(db.runs).toEqual([expect.objectContaining({ status: 'RUNNING', loans_per_month: 20, chunks_total: 15, started_at: '2026-12-01 09:00:00' })]);
    expect(pushed.map((p) => p.cohort)).toEqual(cohorts);
    expect(new Set(pushed.map((p) => p.runId))).toEqual(new Set([db.runs[0]!.run_id]));
  });

  it('refuses a second load while one is running, but not once it is 20 minutes old', async () => {
    await startLoad(deps(), small);
    clock = T0 + RUN_STALE_AFTER_MS - 60_000;
    expect(await startLoad(deps(), small)).toEqual({ started: false, message: 'The book is already loading. Wait for it to finish.' });
    clock = T0 + RUN_STALE_AFTER_MS + 1_000;
    expect((await startLoad(deps(), small)).started).toBe(true);
    expect(db.runs).toHaveLength(2);
  });

  it('ends the run as FAILED when its chunks cannot be queued, so the button comes back', async () => {
    const result = await startLoad(deps({ pushChunks: async () => Promise.reject(new Error('queue down')) }), small);
    expect(result).toEqual({ started: false, message: 'Credenza could not queue the load. Try again in a minute.' });
    expect(db.runs[0]).toMatchObject({ status: 'FAILED' });
    expect((await readBook(db.runner)).state).toBe('FAILED');
    expect((await startLoad(deps(), small)).started).toBe(true);
  });
});

describe('the chunks', () => {
  it('load the whole book in any order, end the run DONE once, and change nothing when delivered twice', async () => {
    await startLoad(deps(), small);
    const order = [...pushed].reverse();
    for (const p of order) {
      clock += 5_000;
      expect(await deliver(chunkBody(p))).toBeUndefined();
    }
    const book = await readBook(db.runner);
    expect(book).toMatchObject({ state: 'DONE', chunksDone: 15, chunksTotal: 15, loansWritten: 900, loansTotal: 900, finishedAt: '2026-12-01 09:01:15' });
    expect(db.rows('loan_origination')).toBe(900);
    const rowsBefore = await tableRows(db.runner);

    // The queue delivers at least once: a duplicate of the first chunk rewrites it and ends nothing.
    await deliver(chunkBody(order[0]!));
    expect(await tableRows(db.runner)).toEqual(rowsBefore);
    expect(lines.filter((l) => l.endsWith('is done'))).toHaveLength(1);
  });

  it("skip an older run's events, so a late retry can't write over a newer book", async () => {
    await startLoad(deps(), small);
    const old = pushed.splice(0);
    clock = T0 + RUN_STALE_AFTER_MS + 1_000;
    await startLoad(deps(), small);
    await deliver(chunkBody(old[0]!));
    expect(db.rows('loan_origination')).toBe(0);
    expect(lines.at(-1)).toContain('no longer the latest');
  });

  it('are retried twice after 30 seconds, then mark the chunk and the run FAILED in plain words', async () => {
    await startLoad(deps(), small);
    const [first, ...rest] = pushed;
    const timeout = Object.assign(new Error('Query timed out after 2s'), { code: 'QUERY_TIMED_OUT' });
    db.failNext = { match: /^INSERT INTO loan_outcome /, error: timeout, times: MAX_CHUNK_RETRIES + 1 };
    for (let retry = 0; retry < MAX_CHUNK_RETRIES; retry += 1) {
      expect(await deliver(chunkBody(first!), retry)).toEqual({ _retry: true, retryOptions: { retryAfter: 30, retryReason: 'FUNCTION_RETRY_REQUEST' } });
    }
    expect(await deliver(chunkBody(first!), MAX_CHUNK_RETRIES)).toBeUndefined();

    const book = await readBook(db.runner);
    expect(book).toMatchObject({ state: 'FAILED', failedCohort: first!.cohort, error: 'the database took too long to answer' });
    expect(bookMessage(book, 'admin').lines[0]).toBe(`Loading ${first!.cohort} failed: the database took too long to answer.`);
    // The raw error stays in the logs.
    expect(lines.some((l) => l.includes('Query timed out after 2s'))).toBe(true);

    // The quarters still waiting are skipped, and the admin can start again.
    await deliver(chunkBody(rest[0]!));
    expect([...db.book.get('loan_origination')!.keys()]).toEqual([first!.cohort]);
    expect((await startLoad(deps(), small)).started).toBe(true);
  });
});

describe('what the pages show', () => {
  it('counts the default book as 67,500 loans in 15 quarters', () => {
    const run = { runId: 'r', seed: DEFAULT_CONFIG.seed, firstOriginationPeriod: '202201', lastOriginationPeriod: '202509', asOfPeriod: '202510', loansPerMonth: 1500, chunksTotal: 15, status: 'RUNNING' as const, startedAt: '2026-12-01 09:00:00', finishedAt: null };
    expect(loansTotal(run)).toBe(67_500);
    const loading = bookStatus({ run, chunks: [], chunksDone: 7, loansWritten: 31_500, failed: null });
    expect(progressLine(loading)).toBe('7 of 15 quarters, 31,500 of 67,500 loans');
    expect(bookMessage(loading, 'page').title).toBe('Loading the synthetic book');
  });

  it('says how to load the book, to the admin and to everyone else', () => {
    const empty = bookStatus(null);
    expect(bookMessage(empty, 'admin').lines[0]).toContain('67,500 made-up loans in 15 quarters');
    expect(bookMessage(empty, 'page').lines[0]).toBe('A Jira admin can load it from Jira settings > Apps > Credenza admin.');
    expect(periodText('202510')).toBe('October 2025');
  });

  it('gives the time a load finished as people read it, in their time zone', () => {
    expect(whenText('2026-11-30 05:45:07', 'Asia/Manila')).toBe('Nov 30, 2026, 1:45 PM');
    expect(whenText('2026-11-30 23:05:00', 'Asia/Manila')).toBe('Dec 1, 2026, 7:05 AM');
    expect(whenText('2026-11-30 05:45:07', 'UTC')).toBe('Nov 30, 2026, 5:45 AM');
    expect(whenText('not a time')).toBe('not a time');
    const run = { runId: 'r', seed: DEFAULT_CONFIG.seed, firstOriginationPeriod: '202201', lastOriginationPeriod: '202509', asOfPeriod: '202510', loansPerMonth: 1500, chunksTotal: 15, status: 'DONE' as const, startedAt: '2026-11-30 05:39:50', finishedAt: '2026-11-30 05:45:07' };
    const done = bookStatus({ run, chunks: [], chunksDone: 15, loansWritten: 67_500, failed: null });
    expect(bookMessage(done, 'admin', 'Asia/Manila').lines).toEqual(['67,500 loans in 15 quarters, with data to October 2025.', 'Loaded Nov 30, 2026, 1:45 PM.']);
  });

  it('puts a failure in plain words, never the driver message', () => {
    expect(plainSeedError({ code: 'QUERY_TIMED_OUT' })).toBe('the database took too long to answer');
    expect(plainSeedError({ responseDetails: { status: 429 } })).toContain('busy');
    expect(plainSeedError({ code: 'SQL_EXECUTION_ERROR', message: "Duplicate entry 'C24Q1' for key 'PRIMARY'" })).toBe('the database refused a statement');
    expect(plainSeedError(new Error('secret-ish detail'))).not.toContain('secret');
  });
});

vi.spyOn(console, 'log').mockImplementation(() => undefined);
