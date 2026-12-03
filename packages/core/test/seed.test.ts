import { describe, expect, it } from 'vitest';
import { buildCohortAggregates } from '../src/analysis/aggregates';
import { DEFAULT_CONFIG } from '../src/generator/config';
import { cohortsOf, generatePortfolio } from '../src/generator/generator';
import type { Statement } from '../src/sql/queries';
import {
  aggregateRow,
  originationRow,
  outcomeRow,
  portfolioMonths,
  portfolioRow,
  portfolioSegmentMonths,
  portfolioSegmentRow,
  rollMonths,
  rollRows,
} from '../src/sql/rows';
import { DATA_TABLES } from '../src/sql/schema';
import {
  BOOK_COLUMNS,
  chunkLoans,
  chunkRows,
  chunkStatements,
  finishRunIfComplete,
  finishSeedRun,
  insertSeedRun,
  insertStatements,
  newSeedRun,
  parseSeedChunk,
  parseSeedRun,
  recordSeedChunk,
  runConfig,
  SEED_BATCH_ROWS,
  SEED_ERROR_MAX,
  seedProgress,
  sqlDateTime,
  writeChunk,
  type SeedChunk,
  type SqlRunner,
} from '../src/sql/seed';

const small = { ...DEFAULT_CONFIG, loansPerMonth: 40 };

/** Every statement's text has only `?` where values go: no value is ever written into it. */
const INSERT_TEXT = /^INSERT INTO [a-z_]+ \([a-z0-9_, ]+\) VALUES \(\?(, \?)*\)(, \(\?(, \?)*\))*$/;

/** A runner that records what it is given and answers reads from `answer`. */
function fakeRunner(answer: (s: Statement) => unknown[] = () => [], affected = 1) {
  const writes: Statement[] = [];
  const reads: Statement[] = [];
  const runner: SqlRunner = {
    write: async (s) => {
      writes.push(s);
      return affected;
    },
    read: async <T>(s: Statement) => {
      reads.push(s);
      return answer(s) as T[];
    },
  };
  return { runner, writes, reads };
}

describe('a chunk of the book', () => {
  const book = [...generatePortfolio(small)];
  const whole = {
    loan_origination: book.map((l) => originationRow(l.origination)),
    loan_outcome: book.map((l) => outcomeRow(l.summary, small.asOfPeriod)),
    cohort_default_agg: buildCohortAggregates(
      book.map((l) => l.summary),
      small.asOfPeriod,
    ).map(aggregateRow),
    portfolio_month_agg: portfolioMonths(book).map(portfolioRow),
    roll_rate_agg: rollMonths(book).flatMap(rollRows),
    portfolio_segment_month_agg: portfolioSegmentMonths(book).map(portfolioSegmentRow),
  };

  it.each(cohortsOf(small))('has exactly the rows %s has in the whole book, for every table', (cohort) => {
    const rows = chunkRows(small, cohort);
    for (const table of DATA_TABLES) {
      expect(rows[table], table).toEqual(whole[table].filter((r) => r.cohort === cohort));
    }
  });

  it('adds up to the whole book across the chunks', () => {
    const chunks = cohortsOf(small).map((c) => chunkRows(small, c));
    for (const table of DATA_TABLES) {
      expect(chunks.reduce((n, c) => n + c[table].length, 0), table).toBe(whole[table].length);
    }
  });

  it('refuses a cohort the book does not have', () => {
    expect(() => chunkLoans(small, '2021Q4')).toThrow('2021Q4 is not a cohort of this book');
    expect(() => chunkLoans(small, '2025Q4')).toThrow('not a cohort');
    expect(() => chunkStatements(small, 'bad')).toThrow('not a cohort');
  });
});

describe('the statements a chunk writes', () => {
  // One quarter of the default book: 4,500 loans.
  const statements = chunkStatements(DEFAULT_CONFIG, '2024Q1');
  const deletes = statements.filter((s) => s.query.startsWith('DELETE'));
  const inserts = statements.filter((s) => s.query.startsWith('INSERT'));

  it('delete the cohort and any cohort outside the book from every book table before inserting', () => {
    expect(statements.slice(0, deletes.length)).toEqual(deletes);
    expect(deletes).toHaveLength(DATA_TABLES.length * 2);
    for (const table of DATA_TABLES) {
      expect(deletes).toContainEqual({ query: `DELETE FROM ${table} WHERE cohort = ?`, params: ['2024Q1'] });
      const notIn = deletes.find((d) => d.query.startsWith(`DELETE FROM ${table} WHERE cohort NOT IN`))!;
      expect(notIn.params).toEqual(cohortsOf(DEFAULT_CONFIG));
    }
  });

  it('bind every value, one placeholder per value, in batches of at most 400 rows', () => {
    for (const s of inserts) {
      expect(s.query).toMatch(INSERT_TEXT);
      const table = /^INSERT INTO ([a-z_]+) /.exec(s.query)![1] as (typeof DATA_TABLES)[number];
      const width = BOOK_COLUMNS[table].length;
      expect(s.query.split('?').length - 1).toBe(s.params.length);
      expect(s.params.length % width).toBe(0);
      expect(s.params.length / width).toBeLessThanOrEqual(SEED_BATCH_ROWS);
    }
  });

  it('stay far under Forge SQL\'s 1 MiB request limit', () => {
    const largest = Math.max(...inserts.map((s) => Buffer.byteLength(s.query) + Buffer.byteLength(JSON.stringify(s.params))));
    expect(largest).toBeLessThan(256 * 1024);
  });

  it('insert every row of the chunk once', () => {
    const rows = chunkRows(DEFAULT_CONFIG, '2024Q1');
    expect(rows.loan_origination).toHaveLength(4500);
    for (const table of DATA_TABLES) {
      const written = inserts
        .filter((s) => s.query.startsWith(`INSERT INTO ${table} `))
        .reduce((n, s) => n + s.params.length / BOOK_COLUMNS[table].length, 0);
      expect(written, table).toBe(rows[table].length);
    }
    // About 12 inserts each for the two loan tables, and one or two for each aggregate table.
    expect(inserts.length).toBeLessThan(35);
  });

  it('writes them in order through the runner and returns the counts', async () => {
    const { runner, writes } = fakeRunner();
    const counts = await writeChunk(runner, small, '2023Q2');
    expect(writes).toEqual(chunkStatements(small, '2023Q2'));
    const rows = chunkRows(small, '2023Q2');
    for (const table of DATA_TABLES) expect(counts[table]).toBe(rows[table].length);
  });

  it('refuses a batch size that is not a positive whole number', () => {
    expect(() => insertStatements('loan_outcome', [], 0)).toThrow('positive whole number');
    expect(() => insertStatements('loan_outcome', [], 1.5)).toThrow('positive whole number');
    expect(insertStatements('loan_outcome', [])).toEqual([]);
  });
});

describe('the seed log', () => {
  const run = newSeedRun('0b7d9e4a-0000-4000-8000-000000000002', DEFAULT_CONFIG, '2026-12-01 09:00:00');

  it('starts a run with one chunk per cohort quarter and the generator settings to load it again', () => {
    expect(run).toMatchObject({ status: 'RUNNING', chunksTotal: 15, finishedAt: null, seed: 20261222 });
    expect(runConfig(run)).toEqual(DEFAULT_CONFIG);
    const s = insertSeedRun(run);
    expect(s.query.split('?').length - 1).toBe(s.params.length);
    expect(s.params).toContain(run.runId);
  });

  it('writes times as UTC DATETIME text', () => {
    expect(sqlDateTime(new Date('2026-12-01T09:30:05.123Z'))).toBe('2026-12-01 09:30:05');
    expect(() => sqlDateTime(new Date('not a date'))).toThrow('Invalid date');
  });

  it('replaces a chunk\'s row when it runs again, and keeps an error within its column', () => {
    const s = recordSeedChunk(run.runId, { cohort: '2024Q1', status: 'FAILED', loans: 0, error: 'x'.repeat(900), finishedAt: '2026-12-01 09:01:00' });
    expect(s.query).toMatch(/ON DUPLICATE KEY UPDATE/);
    expect(String(s.params[4])).toHaveLength(SEED_ERROR_MAX);
  });

  it('ends only a run that is still running', () => {
    expect(finishSeedRun(run.runId, 'DONE', '2026-12-01 09:10:00')).toEqual({
      query: "UPDATE seed_run SET status = ?, finished_at = ? WHERE run_id = ? AND status = 'RUNNING'",
      params: ['DONE', '2026-12-01 09:10:00', run.runId],
    });
  });

  it('reads rows as Forge SQL returns them, and refuses a status it does not know', () => {
    const row = {
      run_id: run.runId,
      seed: '20261222',
      first_origination_period: '202201',
      last_origination_period: '202509',
      as_of_period: '202510',
      loans_per_month: 1500,
      chunks_total: '15',
      status: 'RUNNING',
      started_at: '2026-12-01T09:00:00.000Z',
      finished_at: null,
    };
    expect(parseSeedRun(row)).toEqual({ ...run, startedAt: '2026-12-01 09:00:00' });
    expect(() => parseSeedRun({ ...row, status: 'PAUSED' })).toThrow('Unknown seed run status');
    expect(() => parseSeedRun({ ...row, seed: 'abc' })).toThrow('seed is not a whole number');
    expect(parseSeedChunk({ cohort: '2024Q1', status: 'DONE', loans: '4500', error: null, finished_at: '2026-12-01 09:01:00' })).toEqual({
      cohort: '2024Q1',
      status: 'DONE',
      loans: 4500,
      error: null,
      finishedAt: '2026-12-01 09:01:00',
    });
    expect(() => parseSeedChunk({ cohort: '2024Q1', status: 'RUNNING', loans: 0, error: null, finished_at: '' })).toThrow('Unknown seed chunk status');
  });

  const chunk = (cohort: string, status: SeedChunk['status'] = 'DONE'): SeedChunk => ({
    cohort,
    status,
    loans: status === 'DONE' ? 4500 : 0,
    error: status === 'DONE' ? null : 'boom',
    finishedAt: '2026-12-01 09:01:00',
  });
  const cohorts = cohortsOf(DEFAULT_CONFIG);
  const chunkRowsOf = (chunks: SeedChunk[]) =>
    chunks.map((c) => ({ cohort: c.cohort, status: c.status, loans: c.loans, error: c.error, finished_at: c.finishedAt }));

  it('counts the chunks done, the loans written and the first failure', () => {
    const p = seedProgress(run, [chunk('2022Q1'), chunk('2022Q2', 'FAILED'), chunk('2022Q3')]);
    expect(p).toMatchObject({ chunksDone: 2, loansWritten: 9000 });
    expect(p.failed?.cohort).toBe('2022Q2');
  });

  it('ends the run as DONE only when every chunk is done and none failed', async () => {
    const some = fakeRunner(() => chunkRowsOf(cohorts.slice(0, 14).map((c) => chunk(c))));
    expect(await finishRunIfComplete(some.runner, run, '2026-12-01 09:10:00')).toBe(false);
    expect(some.writes).toEqual([]);

    const failed = fakeRunner(() => chunkRowsOf([...cohorts.slice(0, 14).map((c) => chunk(c)), chunk(cohorts[14]!, 'FAILED')]));
    expect(await finishRunIfComplete(failed.runner, run, '2026-12-01 09:10:00')).toBe(false);
    expect(failed.writes).toEqual([]);

    const all = fakeRunner(() => chunkRowsOf(cohorts.map((c) => chunk(c))));
    expect(await finishRunIfComplete(all.runner, run, '2026-12-01 09:10:00')).toBe(true);
    expect(all.writes).toEqual([finishSeedRun(run.runId, 'DONE', '2026-12-01 09:10:00')]);

    const already = fakeRunner(() => chunkRowsOf(cohorts.map((c) => chunk(c))), 0);
    expect(await finishRunIfComplete(already.runner, run, '2026-12-01 09:11:00')).toBe(false);
  });
});
