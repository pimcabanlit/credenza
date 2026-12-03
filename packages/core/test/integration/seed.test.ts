// The seed job's writes on a real TiDB: the default book loaded one cohort quarter at a time, in
// no particular order, as the app's queue will. It must give exactly the rows of the whole book,
// a chunk run again (or after a crash between its deletes and its inserts) must change nothing, and
// the CDR12 read back from cohort_default_agg must be `npm run summary`'s. The seed log's
// statements run here too.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCohortAggregates } from '../../src/analysis/aggregates';
import { DEFAULT_CONFIG } from '../../src/generator/config';
import { cohortsOf, generatePortfolio, type GeneratedLoan } from '../../src/generator/generator';
import { cdrAt } from '../../src/metrics/cdr';
import type { Statement } from '../../src/sql/queries';
import { aggregateRow, originationRow, outcomeRow, portfolioMonths, portfolioRow, portfolioSegmentMonths, portfolioSegmentRow, rollMonths, rollRows } from '../../src/sql/rows';
import { DATA_TABLES } from '../../src/sql/schema';
import {
  chunkStatements,
  finishRunIfComplete,
  finishSeedRun,
  insertSeedRun,
  newSeedRun,
  readLatestSeedRun,
  readSeedProgress,
  recordSeedChunk,
  writeChunk,
  type BookTable,
  type SqlRunner,
} from '../../src/sql/seed';
import { createTestDatabase, TIDB_URL, type TestDatabase } from '../support/tidb';

const asOf = DEFAULT_CONFIG.asOfPeriod;
const cohorts = cohortsOf(DEFAULT_CONFIG);

/** Each book table's primary key, as the migrations declare it. */
const KEYS: { [T in BookTable]: string[] } = {
  loan_origination: ['loan_id'],
  loan_outcome: ['loan_id'],
  cohort_default_agg: ['cohort', 'dimension', 'segment', 'months_on_book'],
  portfolio_month_agg: ['cohort', 'period'],
  roll_rate_agg: ['cohort', 'period', 'from_bucket'],
  portfolio_segment_month_agg: ['cohort', 'period', 'dimension', 'segment'],
};

type Row = Record<string, unknown>;
const keyOf = (table: BookTable, row: Row): string => KEYS[table].map((k) => String(row[k])).join('|');

/**
 * A stored row against the row the builders made. DECIMAL comes back as text with the column's
 * scale, so a number is compared after rounding it to the places the text has (the column rounds
 * a value like 0.24239999999999998 to 0.2424); everything else as it is.
 */
function sameRow(stored: Row, built: Row): boolean {
  for (const [column, value] of Object.entries(built)) {
    const got = stored[column];
    if (typeof value === 'number' || typeof value === 'boolean') {
      const places = typeof got === 'string' ? (got.split('.')[1] ?? '').length : 0;
      if (Number(got) !== Number(Number(value).toFixed(places))) return false;
    } else if ((got ?? null) !== (value ?? null)) {
      return false;
    }
  }
  return Object.keys(stored).length === Object.keys(built).length;
}

describe.skipIf(!TIDB_URL)('the seed job on TiDB', () => {
  let db: TestDatabase;
  let book: GeneratedLoan[] = [];
  let expected: { [T in BookTable]: Row[] };
  const slowest: { ms: number; query: string }[] = [];

  /** The app's runner over Forge SQL, here over mysql2: affected rows for a write, rows for a read. */
  const runner: SqlRunner = {
    write: async (s: Statement) => {
      const started = performance.now();
      const [result] = await db.connection.execute(s.query, s.params as never[]);
      slowest.push({ ms: performance.now() - started, query: s.query.slice(0, 40) });
      return (result as { affectedRows: number }).affectedRows;
    },
    read: async <T>(s: Statement) => (await db.connection.execute(s.query, s.params as never[]))[0] as T[],
  };

  const count = async (table: string): Promise<number> =>
    Number((await db.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0]!.n);
  const counts = async (): Promise<Record<string, number>> =>
    Object.fromEntries(await Promise.all(DATA_TABLES.map(async (t) => [t, await count(t)] as const)));

  beforeAll(async () => {
    book = [...generatePortfolio()];
    expected = {
      loan_origination: book.map((l) => originationRow(l.origination)),
      loan_outcome: book.map((l) => outcomeRow(l.summary, asOf)),
      cohort_default_agg: buildCohortAggregates(book.map((l) => l.summary), asOf).map(aggregateRow),
      portfolio_month_agg: portfolioMonths(book).map(portfolioRow),
      roll_rate_agg: rollMonths(book).flatMap(rollRows),
      portfolio_segment_month_agg: portfolioSegmentMonths(book).map(portfolioSegmentRow),
    };
    db = await createTestDatabase();
    await db.migrate();
    // Left over from a book with an earlier first quarter: the first chunk written removes it.
    await db.insert('cohort_default_agg', [
      { cohort: '2021Q4', dimension: 'all', segment: 'all', monthsOnBook: 12, loans: 1, exposure: 1, defaults: 0, defaultedExposure: 0, cdr: 0 },
    ]);
    // Every other quarter from the end, then the rest from the start: no order the code could rely on.
    const order = [...cohorts.filter((_, i) => i % 2 === 1).reverse(), ...cohorts.filter((_, i) => i % 2 === 0)];
    for (const cohort of order) await writeChunk(runner, DEFAULT_CONFIG, cohort);
  }, 600_000);
  afterAll(async () => {
    await db?.drop();
  });

  it('loads exactly the row counts of the whole book', async () => {
    expect(await counts()).toEqual({
      loan_origination: 67_500,
      loan_outcome: 67_500,
      cohort_default_agg: expected.cohort_default_agg.length,
      portfolio_month_agg: expected.portfolio_month_agg.length,
      roll_rate_agg: expected.roll_rate_agg.length,
      portfolio_segment_month_agg: expected.portfolio_segment_month_agg.length,
    });
    expect(expected.cohort_default_agg).toHaveLength(1_583);
    expect(expected.portfolio_month_agg).toHaveLength(360);
    expect(expected.roll_rate_agg).toHaveLength(1_014);
    expect(expected.portfolio_segment_month_agg).toHaveLength(4_606);
    expect(await db.rows("SELECT cohort FROM cohort_default_agg WHERE cohort = '2021Q4'")).toEqual([]);
  });

  it.each([...DATA_TABLES])('stores every row of %s as the builders made it', async (table) => {
    const stored = new Map((await db.rows<Row>(`SELECT * FROM ${table}`)).map((r) => [keyOf(table, r), r]));
    const wrong = expected[table].filter((r) => !sameRow(stored.get(keyOf(table, r)) ?? {}, r));
    expect(wrong.slice(0, 3)).toEqual([]);
    expect(stored.size).toBe(expected[table].length);
  });

  it("gives each year's CDR12, and each cohort's, as the engine does from memory", async () => {
    const cdr12 = async (group: string): Promise<number | null> => {
      const [row] = await db.rows<{ exposure: string | null; defaulted: string | null }>(
        `SELECT SUM(exposure) AS exposure, SUM(defaulted_exposure) AS defaulted FROM cohort_default_agg
         WHERE dimension = 'all' AND months_on_book = 12 AND cohort LIKE ?`,
        [`${group}%`],
      );
      return row?.exposure ? Number(row.defaulted) / Number(row.exposure) : null;
    };
    const summaries = book.map((l) => l.summary);
    const percent = (x: number | null) => (x === null ? null : (x * 100).toFixed(2));
    expect(await Promise.all(['2022', '2023', '2024', '2025'].map(async (y) => percent(await cdr12(y))))).toEqual(['6.58', '6.21', '7.88', null]);
    for (const group of ['2022', '2023', '2024', ...cohorts]) {
      const fromMemory = cdrAt(summaries.filter((s) => s.origination.cohort.startsWith(group)), 12, asOf)?.cdr ?? null;
      const fromDb = await cdr12(group);
      if (fromMemory === null) expect(fromDb, group).toBeNull();
      else expect(fromDb, group).toBeCloseTo(fromMemory, 8);
    }
  });

  it('keeps every statement far inside the 10-second limit on a write', () => {
    const worst = slowest.reduce((a, b) => (b.ms > a.ms ? b : a));
    console.log(`${slowest.length} statements: slowest ${worst.ms.toFixed(0)} ms (${worst.query}…)`);
    expect(worst.ms).toBeLessThan(2_000);
  });

  it('changes nothing when a chunk runs again', async () => {
    const before = await counts();
    const sample = await db.rows<Row>('SELECT * FROM loan_outcome WHERE cohort = ? ORDER BY loan_id LIMIT 50', ['2024Q2']);
    await writeChunk(runner, DEFAULT_CONFIG, '2024Q2');
    await writeChunk(runner, DEFAULT_CONFIG, '2022Q1');
    expect(await counts()).toEqual(before);
    expect(await db.rows<Row>('SELECT * FROM loan_outcome WHERE cohort = ? ORDER BY loan_id LIMIT 50', ['2024Q2'])).toEqual(sample);
  });

  it('recovers a chunk that stopped between its deletes and its inserts', async () => {
    const before = await counts();
    const statements = chunkStatements(DEFAULT_CONFIG, '2023Q3');
    const deletes = statements.filter((s) => s.query.startsWith('DELETE'));
    // The first insert of each loan table went in, then the function stopped.
    const partial = [...deletes, ...statements.filter((s) => s.query.startsWith('INSERT INTO loan_')).slice(0, 1)];
    for (const s of partial) await runner.write(s);
    expect(await count('loan_origination')).toBeLessThan(before.loan_origination!);
    // The platform's retry runs the whole chunk again.
    await writeChunk(runner, DEFAULT_CONFIG, '2023Q3');
    expect(await counts()).toEqual(before);
  });

  it('logs a run and its chunks, and ends it once', async () => {
    const run = newSeedRun('0b7d9e4a-0000-4000-8000-0000000000a1', DEFAULT_CONFIG, '2026-12-01 09:00:00');
    await runner.write(insertSeedRun(run));
    expect(await readLatestSeedRun(runner)).toEqual(run);

    for (const cohort of cohorts.slice(0, 14)) {
      await runner.write(recordSeedChunk(run.runId, { cohort, status: 'DONE', loans: 4500, error: null, finishedAt: '2026-12-01 09:01:00' }));
    }
    await runner.write(recordSeedChunk(run.runId, { cohort: cohorts[14]!, status: 'FAILED', loans: 0, error: 'Forge SQL timed out', finishedAt: '2026-12-01 09:02:00' }));
    expect(await readSeedProgress(runner, run)).toMatchObject({ chunksDone: 14, loansWritten: 63_000, failed: { cohort: cohorts[14] } });
    expect(await finishRunIfComplete(runner, run, '2026-12-01 09:03:00')).toBe(false);

    // The retry replaces the failed chunk's row rather than adding one.
    await runner.write(recordSeedChunk(run.runId, { cohort: cohorts[14]!, status: 'DONE', loans: 4500, error: null, finishedAt: '2026-12-01 09:04:00' }));
    expect(await count('seed_chunk')).toBe(15);
    expect(await finishRunIfComplete(runner, run, '2026-12-01 09:05:00')).toBe(true);
    expect(await readLatestSeedRun(runner)).toEqual({ ...run, status: 'DONE', finishedAt: '2026-12-01 09:05:00' });

    // A second finish, as from a duplicate event, finds the run ended and changes nothing.
    expect(await finishRunIfComplete(runner, run, '2026-12-01 09:06:00')).toBe(false);
    expect(await runner.write(finishSeedRun(run.runId, 'FAILED', '2026-12-01 09:07:00'))).toBe(0);
    expect((await readLatestSeedRun(runner))?.status).toBe('DONE');
  });
});
