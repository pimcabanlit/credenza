/**
 * Loading the synthetic book into Forge SQL, one cohort quarter at a time.
 *
 * The seed job is a queue of chunks, one per cohort quarter, that run one at a
 * time in any order (docs/architecture.md, "Seed as async events"). Every
 * stored book row belongs to one cohort, so a chunk builds and writes all of
 * its cohort's rows, aggregates included. Forge SQL has no transactions, so a
 * chunk first deletes its cohort's rows from each book table and then inserts
 * them again: each statement is safe on its own, and a chunk that runs twice,
 * or runs again after stopping half-way, leaves the same rows.
 *
 * This file has no database import and reads no clock. The caller passes a
 * `SqlRunner` (Forge SQL in the app, mysql2 in the tests) and the times.
 */
import { buildCohortAggregates } from '../analysis/aggregates';
import { DEFAULT_CONFIG, type GeneratorConfig } from '../generator/config';
import { cohortMonths, cohortsOf, generateOriginationMonth, type GeneratedLoan } from '../generator/generator';
import type { Cohort, Period } from '../types';
import type { Statement } from './queries';
import {
  AGGREGATE_COLUMNS,
  aggregateRow,
  ORIGINATION_COLUMNS,
  originationRow,
  OUTCOME_COLUMNS,
  outcomeRow,
  PORTFOLIO_COLUMNS,
  PORTFOLIO_SEGMENT_COLUMNS,
  portfolioMonths,
  portfolioRow,
  portfolioSegmentMonths,
  portfolioSegmentRow,
  ROLL_COLUMNS,
  rollMonths,
  rollRows,
  type Row,
  type SqlValue,
} from './rows';
import { DATA_TABLES } from './schema';

/** Runs statements: Forge SQL's `sql.prepare(query).bindParams(...params).execute()` in the app. */
export interface SqlRunner {
  /** Runs an INSERT, UPDATE or DELETE and returns the number of rows it changed. */
  write(statement: Statement): Promise<number>;
  /** Runs a SELECT and returns its rows. */
  read<T>(statement: Statement): Promise<T[]>;
}

export type BookTable = (typeof DATA_TABLES)[number];

/** The columns each book table is written with, in the migrations' order. */
export const BOOK_COLUMNS: { readonly [T in BookTable]: readonly string[] } = {
  loan_origination: ORIGINATION_COLUMNS,
  loan_outcome: OUTCOME_COLUMNS,
  cohort_default_agg: AGGREGATE_COLUMNS,
  portfolio_month_agg: PORTFOLIO_COLUMNS,
  roll_rate_agg: ROLL_COLUMNS,
  portfolio_segment_month_agg: PORTFOLIO_SEGMENT_COLUMNS,
};

/**
 * Rows per INSERT. An origination row binds 22 values of at most about 250 bytes in all, so the
 * largest batch of the default book is under 100 KB, far under Forge SQL's 1 MiB request limit. On
 * a local TiDB the slowest statement of the whole load took about 40 ms, far under the 10-second
 * limit for an INSERT or DELETE (test/integration/seed.test.ts).
 */
export const SEED_BATCH_ROWS = 400;

/** One cohort's rows for every book table. */
export type ChunkRows = { [T in BookTable]: Row<readonly string[]>[] };

/** Rows written per book table. */
export type ChunkCounts = { [T in BookTable]: number };

/** Checks that `cohort` is one the configured window books loans in, and returns its loans. */
export function chunkLoans(config: GeneratorConfig, cohort: Cohort): GeneratedLoan[] {
  if (!cohortsOf(config).includes(cohort)) throw new Error(`${cohort} is not a cohort of this book`);
  return cohortMonths(config, cohort).flatMap((period) => [...generateOriginationMonth(config, period)]);
}

/** Builds one cohort's rows for every book table, the same as that cohort's rows in the whole book. */
export function chunkRows(config: GeneratorConfig, cohort: Cohort): ChunkRows {
  const loans = chunkLoans(config, cohort);
  return {
    loan_origination: loans.map((l) => originationRow(l.origination)),
    loan_outcome: loans.map((l) => outcomeRow(l.summary, config.asOfPeriod)),
    cohort_default_agg: buildCohortAggregates(
      loans.map((l) => l.summary),
      config.asOfPeriod,
    ).map(aggregateRow),
    portfolio_month_agg: portfolioMonths(loans).map(portfolioRow),
    roll_rate_agg: rollMonths(loans).flatMap(rollRows),
    portfolio_segment_month_agg: portfolioSegmentMonths(loans).map(portfolioSegmentRow),
  };
}

const placeholders = (n: number): string => Array.from({ length: n }, () => '?').join(', ');

/**
 * INSERT statements for `rows` of a book table, `batchRows` rows each, every value bound. The table
 * and column names come from `BOOK_COLUMNS`, never from the rows.
 */
export function insertStatements(
  table: BookTable,
  rows: readonly Row<readonly string[]>[],
  batchRows: number = SEED_BATCH_ROWS,
): Statement[] {
  if (!Number.isInteger(batchRows) || batchRows < 1) throw new Error('batchRows must be a positive whole number');
  const columns = BOOK_COLUMNS[table];
  const tuple = `(${placeholders(columns.length)})`;
  const out: Statement[] = [];
  for (let i = 0; i < rows.length; i += batchRows) {
    const batch = rows.slice(i, i + batchRows);
    const params: SqlValue[] = [];
    for (const row of batch) {
      for (const c of columns) {
        const value = row[c];
        if (value === undefined) throw new Error(`${table} row has no value for ${c}`);
        params.push(value);
      }
    }
    out.push({
      query: `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${batch.map(() => tuple).join(', ')}`,
      params,
    });
  }
  return out;
}

/**
 * The statements that write `rows` as `cohort`'s chunk, in order: for each book table, delete the
 * cohort's rows and any rows of cohorts outside `bookCohorts` (left by a book of another shape);
 * then insert the rows.
 */
export function writeStatements(
  cohort: Cohort,
  bookCohorts: readonly Cohort[],
  rows: ChunkRows,
  batchRows: number = SEED_BATCH_ROWS,
): Statement[] {
  if (!bookCohorts.includes(cohort)) throw new Error(`${cohort} is not a cohort of this book`);
  const deletes: Statement[] = DATA_TABLES.flatMap((table) => [
    { query: `DELETE FROM ${table} WHERE cohort = ?`, params: [cohort] },
    { query: `DELETE FROM ${table} WHERE cohort NOT IN (${placeholders(bookCohorts.length)})`, params: [...bookCohorts] },
  ]);
  const inserts = DATA_TABLES.flatMap((table) => insertStatements(table, rows[table], batchRows));
  return [...deletes, ...inserts];
}

/** Every statement of one chunk of the book `config` describes. */
export function chunkStatements(config: GeneratorConfig, cohort: Cohort, batchRows: number = SEED_BATCH_ROWS): Statement[] {
  return writeStatements(cohort, cohortsOf(config), chunkRows(config, cohort), batchRows);
}

/** Writes one chunk, one statement after another, and returns the rows written per table. */
export async function writeChunk(
  runner: SqlRunner,
  config: GeneratorConfig,
  cohort: Cohort,
  batchRows: number = SEED_BATCH_ROWS,
): Promise<ChunkCounts> {
  const rows = chunkRows(config, cohort);
  for (const statement of writeStatements(cohort, cohortsOf(config), rows, batchRows)) await runner.write(statement);
  return {
    loan_origination: rows.loan_origination.length,
    loan_outcome: rows.loan_outcome.length,
    cohort_default_agg: rows.cohort_default_agg.length,
    portfolio_month_agg: rows.portfolio_month_agg.length,
    roll_rate_agg: rows.roll_rate_agg.length,
    portfolio_segment_month_agg: rows.portfolio_segment_month_agg.length,
  };
}

// The seed log: `seed_run` and `seed_chunk` (docs/data-model.md, "Stored tables").

export type SeedRunStatus = 'RUNNING' | 'DONE' | 'FAILED';
export type SeedChunkStatus = 'DONE' | 'FAILED';

/** One load of the book, as `seed_run` stores it. Times are UTC, `YYYY-MM-DD HH:MM:SS`. */
export interface SeedRun {
  runId: string;
  seed: number;
  firstOriginationPeriod: Period;
  lastOriginationPeriod: Period;
  asOfPeriod: Period;
  loansPerMonth: number;
  chunksTotal: number;
  status: SeedRunStatus;
  startedAt: string;
  finishedAt: string | null;
}

/** One chunk of a run, as `seed_chunk` stores it. */
export interface SeedChunk {
  cohort: Cohort;
  status: SeedChunkStatus;
  loans: number;
  error: string | null;
  finishedAt: string;
}

/** `seed_chunk.error` is VARCHAR(512). */
export const SEED_ERROR_MAX = 512;

/** A UTC time as Forge SQL's DATETIME takes it: `2026-12-01 09:30:00`. */
export function sqlDateTime(date: Date): string {
  if (Number.isNaN(date.getTime())) throw new Error('Invalid date');
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

/** The generator settings a run was started with: the app's defaults, with the stored fields. */
export function runConfig(run: Pick<SeedRun, 'seed' | 'firstOriginationPeriod' | 'lastOriginationPeriod' | 'asOfPeriod' | 'loansPerMonth'>): GeneratorConfig {
  return {
    ...DEFAULT_CONFIG,
    seed: run.seed,
    firstOriginationPeriod: run.firstOriginationPeriod,
    lastOriginationPeriod: run.lastOriginationPeriod,
    asOfPeriod: run.asOfPeriod,
    loansPerMonth: run.loansPerMonth,
  };
}

/** A new run of `config`, RUNNING, with one chunk per cohort quarter. */
export function newSeedRun(runId: string, config: GeneratorConfig, startedAt: string): SeedRun {
  return {
    runId,
    seed: config.seed,
    firstOriginationPeriod: config.firstOriginationPeriod,
    lastOriginationPeriod: config.lastOriginationPeriod,
    asOfPeriod: config.asOfPeriod,
    loansPerMonth: config.loansPerMonth,
    chunksTotal: cohortsOf(config).length,
    status: 'RUNNING',
    startedAt,
    finishedAt: null,
  };
}

export function insertSeedRun(run: SeedRun): Statement {
  return {
    query:
      'INSERT INTO seed_run (run_id, seed, first_origination_period, last_origination_period, as_of_period, loans_per_month, chunks_total, status, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    params: [
      run.runId,
      run.seed,
      run.firstOriginationPeriod,
      run.lastOriginationPeriod,
      run.asOfPeriod,
      run.loansPerMonth,
      run.chunksTotal,
      run.status,
      run.startedAt,
      run.finishedAt,
    ],
  };
}

/** Records a chunk as finished or failed. A chunk that runs again replaces its row. */
export function recordSeedChunk(runId: string, chunk: SeedChunk): Statement {
  const error = chunk.error === null ? null : chunk.error.slice(0, SEED_ERROR_MAX);
  return {
    query:
      'INSERT INTO seed_chunk (run_id, cohort, status, loans, error, finished_at) VALUES (?, ?, ?, ?, ?, ?) ' +
      'ON DUPLICATE KEY UPDATE status = VALUES(status), loans = VALUES(loans), error = VALUES(error), finished_at = VALUES(finished_at)',
    params: [runId, chunk.cohort, chunk.status, chunk.loans, error, chunk.finishedAt],
  };
}

/** Ends a RUNNING run as DONE or FAILED. A run that has already ended is left as it is. */
export function finishSeedRun(runId: string, status: Exclude<SeedRunStatus, 'RUNNING'>, finishedAt: string): Statement {
  return {
    query: "UPDATE seed_run SET status = ?, finished_at = ? WHERE run_id = ? AND status = 'RUNNING'",
    params: [status, finishedAt, runId],
  };
}

const RUN_COLUMNS =
  'run_id, seed, first_origination_period, last_origination_period, as_of_period, loans_per_month, chunks_total, status, started_at, finished_at';

/** The run started last; ties on the second go to the larger ID, so the answer never changes. */
export const latestSeedRun: Statement = {
  query: `SELECT ${RUN_COLUMNS} FROM seed_run ORDER BY started_at DESC, run_id DESC LIMIT 1`,
  params: [],
};

export function seedRunById(runId: string): Statement {
  return { query: `SELECT ${RUN_COLUMNS} FROM seed_run WHERE run_id = ? LIMIT 1`, params: [runId] };
}

export function seedChunksOf(runId: string): Statement {
  return {
    query: 'SELECT cohort, status, loans, error, finished_at FROM seed_chunk WHERE run_id = ? ORDER BY cohort LIMIT 200',
    params: [runId],
  };
}

export interface SeedRunRow {
  run_id: string;
  seed: number | string;
  first_origination_period: string;
  last_origination_period: string;
  as_of_period: string;
  loans_per_month: number | string;
  chunks_total: number | string;
  status: string;
  started_at: string;
  finished_at: string | null;
}

export interface SeedChunkRow {
  cohort: string;
  status: string;
  loans: number | string;
  error: string | null;
  finished_at: string;
}

const wholeNumber = (value: unknown, column: string): number => {
  const n = Number(value);
  if (!Number.isInteger(n)) throw new Error(`${column} is not a whole number: ${String(value)}`);
  return n;
};

function runStatus(value: string): SeedRunStatus {
  if (value === 'RUNNING' || value === 'DONE' || value === 'FAILED') return value;
  throw new Error(`Unknown seed run status "${value}"`);
}

function chunkStatus(value: string): SeedChunkStatus {
  if (value === 'DONE' || value === 'FAILED') return value;
  throw new Error(`Unknown seed chunk status "${value}"`);
}

/** Forge SQL returns DATETIME as text; some drivers add fractions of a second. */
const dateTime = (value: string): string => String(value).replace('T', ' ').slice(0, 19);

export function parseSeedRun(row: SeedRunRow): SeedRun {
  return {
    runId: row.run_id,
    seed: wholeNumber(row.seed, 'seed'),
    firstOriginationPeriod: row.first_origination_period,
    lastOriginationPeriod: row.last_origination_period,
    asOfPeriod: row.as_of_period,
    loansPerMonth: wholeNumber(row.loans_per_month, 'loans_per_month'),
    chunksTotal: wholeNumber(row.chunks_total, 'chunks_total'),
    status: runStatus(row.status),
    startedAt: dateTime(row.started_at),
    finishedAt: row.finished_at === null ? null : dateTime(row.finished_at),
  };
}

export function parseSeedChunk(row: SeedChunkRow): SeedChunk {
  return {
    cohort: row.cohort,
    status: chunkStatus(row.status),
    loans: wholeNumber(row.loans, 'loans'),
    error: row.error,
    finishedAt: dateTime(row.finished_at),
  };
}

/** A run and its chunks, for the progress the pages show. */
export interface SeedProgress {
  run: SeedRun;
  chunks: SeedChunk[];
  chunksDone: number;
  loansWritten: number;
  /** The first failed chunk, if any. */
  failed: SeedChunk | null;
}

export function seedProgress(run: SeedRun, chunks: readonly SeedChunk[]): SeedProgress {
  const done = chunks.filter((c) => c.status === 'DONE');
  return {
    run,
    chunks: [...chunks],
    chunksDone: done.length,
    loansWritten: done.reduce((s, c) => s + c.loans, 0),
    failed: chunks.find((c) => c.status === 'FAILED') ?? null,
  };
}

/** Reads a run and its chunks. */
export async function readSeedProgress(runner: SqlRunner, run: SeedRun): Promise<SeedProgress> {
  const rows = await runner.read<SeedChunkRow>(seedChunksOf(run.runId));
  return seedProgress(run, rows.map(parseSeedChunk));
}

/** The latest run, or null before the first load. */
export async function readLatestSeedRun(runner: SqlRunner): Promise<SeedRun | null> {
  const [row] = await runner.read<SeedRunRow>(latestSeedRun);
  return row ? parseSeedRun(row) : null;
}

/**
 * After a chunk is recorded as DONE: ends the run as DONE once every chunk is. Safe to call more
 * than once, and from any chunk. Returns true when this call ended the run.
 */
export async function finishRunIfComplete(runner: SqlRunner, run: SeedRun, finishedAt: string): Promise<boolean> {
  const progress = await readSeedProgress(runner, run);
  if (progress.failed || progress.chunksDone < run.chunksTotal) return false;
  return (await runner.write(finishSeedRun(run.runId, 'DONE', finishedAt))) > 0;
}
