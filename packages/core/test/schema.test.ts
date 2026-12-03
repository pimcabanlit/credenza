import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, TABLES, DATA_TABLES } from '../src/sql/schema';
import {
  AGGREGATE_COLUMNS,
  ORIGINATION_COLUMNS,
  OUTCOME_COLUMNS,
  PORTFOLIO_COLUMNS,
  PORTFOLIO_SEGMENT_COLUMNS,
  ROLL_COLUMNS,
} from '../src/sql/rows';
import { origination } from './fixtures';

const snake = (s: string): string => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const tableSql = (name: string): string => MIGRATIONS.find((m) => m.sql.includes(`EXISTS ${name} (`))!.sql;

interface Column {
  name: string;
  type: string;
  nullable: boolean;
}

interface TableShape {
  columns: Column[];
  primaryKey: string[];
  indexes: string[][];
}

const list = (cols: string): string[] => cols.split(',').map((c) => c.trim());

/** The ALTER TABLE migrations that add columns to a table, in order. */
const alterSql = (name: string): string[] => MIGRATIONS.filter((m) => m.sql.startsWith(`ALTER TABLE ${name}\n`)).map((m) => m.sql);

/** An added column's line: `  ADD COLUMN IF NOT EXISTS name TYPE [NOT] NULL [DEFAULT x],`. */
const ADDED = /^ {2}ADD COLUMN IF NOT EXISTS ([a-z0-9_]+) ([A-Z].*?) (NOT NULL|NULL)(?: DEFAULT [^,]+)?,?$/;

/**
 * A table's columns in order (the CREATE TABLE's lines that start with a name and a type, then each
 * column a later ALTER TABLE adds), primary key and indexes.
 */
function migrationTable(name: string): TableShape {
  const lines = tableSql(name).split('\n').slice(1);
  const columns: Column[] = [];
  const indexes: string[][] = [];
  let primaryKey: string[] = [];
  for (const line of lines) {
    const column = /^ {2}([a-z0-9_]+) ([A-Z].*?) (NOT NULL|NULL)( PRIMARY KEY)?,?$/.exec(line);
    if (column) {
      columns.push({ name: column[1]!, type: column[2]!, nullable: column[3] === 'NULL' });
      if (column[4]) primaryKey = [column[1]!];
      continue;
    }
    const pk = /^ {2}PRIMARY KEY \(([^)]+)\),?$/.exec(line);
    if (pk) primaryKey = list(pk[1]!);
    const key = /^ {2}KEY [a-z0-9_]+ \(([^)]+)\),?$/.exec(line);
    if (key) indexes.push(list(key[1]!));
  }
  for (const sql of alterSql(name)) {
    for (const line of sql.split('\n').slice(1)) {
      const added = ADDED.exec(line);
      if (!added) throw new Error(`Unread line in an ALTER TABLE of ${name}: ${line}`);
      columns.push({ name: added[1]!, type: added[2]!, nullable: added[3] === 'NULL' });
    }
  }
  return { columns, primaryKey, indexes };
}

/** Column names of a CREATE TABLE, in order. */
const columnsOf = (name: string): string[] => migrationTable(name).columns.map((c) => c.name);

/**
 * The tables docs/data-model.md lists under "## Stored tables": each `### \`table\`` heading, the
 * primary key and indexes its text names, and the rows of its | Column | Type | Meaning | table.
 */
function documentedTables(): Map<string, TableShape> {
  const doc = readFileSync(new URL('../../../docs/data-model.md', import.meta.url), 'utf8');
  const start = doc.indexOf('\n## Stored tables\n');
  const end = doc.indexOf('\n## ', start + 1);
  expect(start).toBeGreaterThan(-1);
  const section = doc.slice(start, end === -1 ? undefined : end);
  const tables = new Map<string, TableShape>();
  for (const part of section.split('\n### `').slice(1)) {
    const name = part.slice(0, part.indexOf('`'));
    const text = part.replace(/\s+/g, ' ');
    const keys = (re: RegExp): string[][] =>
      [...text.matchAll(re)].map((m) => list(m[1]!.replace(/^\(|\)$/g, '')));
    const columns = part
      .split('\n')
      .map((line) => /^\| `([a-z0-9_]+)` \| ([^|]+?)(, null)? \|/.exec(line))
      .filter((m) => m !== null)
      .map((m) => ({ name: m[1]!, type: m[2]!, nullable: m[3] !== undefined }));
    tables.set(name, {
      columns,
      primaryKey: keys(/Primary key `([^`]+)`/g)[0] ?? [],
      indexes: keys(/index on `([^`]+)`/g),
    });
  }
  return tables;
}

describe('Forge SQL migrations', () => {
  it('have unique, ordered names', () => {
    const names = MIGRATIONS.map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort()).toEqual(names);
  });

  it('create every table once, add columns only, idempotently, and use no foreign keys or JSON columns', () => {
    for (const t of TABLES) expect(MIGRATIONS.filter((m) => m.sql.includes(`EXISTS ${t} (`))).toHaveLength(1);
    const alters = MIGRATIONS.filter((m) => m.sql.startsWith('ALTER TABLE '));
    expect(MIGRATIONS).toHaveLength(TABLES.length + alters.length);
    for (const m of MIGRATIONS) {
      expect(m.sql).toMatch(/^(CREATE TABLE IF NOT EXISTS |ALTER TABLE [a-z_]+\n {2}ADD COLUMN IF NOT EXISTS )/);
      expect(m.sql).not.toMatch(/\b(FOREIGN KEY|REFERENCES|DROP|RENAME|MODIFY|CHANGE)\b/i);
    }
    // Every ALTER is of a table an earlier migration created, and every line of it is read.
    for (const m of alters) {
      const table = /^ALTER TABLE ([a-z_]+)\n/.exec(m.sql)![1]!;
      const created = MIGRATIONS.findIndex((c) => c.sql.includes(`EXISTS ${table} (`));
      expect(created, m.name).toBeGreaterThan(-1);
      expect(created, m.name).toBeLessThan(MIGRATIONS.indexOf(m));
      expect(() => migrationTable(table)).not.toThrow();
    }
    for (const t of TABLES) for (const c of migrationTable(t).columns) expect(c.type).not.toMatch(/JSON/i);
  });

  it('give every table a primary key, and parse every line of each CREATE TABLE', () => {
    for (const t of TABLES) {
      const shape = migrationTable(t);
      expect(shape.primaryKey.length, t).toBeGreaterThan(0);
      // One line for the header and one for the closing parenthesis; every other line was read.
      const added = alterSql(t).reduce((n, sql) => n + sql.split('\n').length - 1, 0);
      const parsed = shape.columns.length - added + shape.indexes.length + (shape.primaryKey.length > 1 ? 1 : 0);
      expect(parsed, t).toBe(tableSql(t).split('\n').length - 2);
    }
  });

  it("keep findings, actions, the seed log and the agent's steps out of what a reseed empties", () => {
    for (const t of ['risk_finding', 'finding_action', 'seed_run', 'seed_chunk', 'agent_step', 'decision_event']) {
      expect(DATA_TABLES).not.toContain(t as never);
      expect(TABLES).toContain(t as never);
    }
  });

  it('have exactly the columns the row builders write, in order', () => {
    expect(columnsOf('loan_origination')).toEqual([...ORIGINATION_COLUMNS]);
    expect(columnsOf('loan_outcome')).toEqual([...OUTCOME_COLUMNS]);
    expect(columnsOf('cohort_default_agg')).toEqual([...AGGREGATE_COLUMNS]);
    expect(columnsOf('portfolio_month_agg')).toEqual([...PORTFOLIO_COLUMNS]);
    expect(columnsOf('roll_rate_agg')).toEqual([...ROLL_COLUMNS]);
    expect(columnsOf('portfolio_segment_month_agg')).toEqual([...PORTFOLIO_SEGMENT_COLUMNS]);
  });

  it('store every field of the origination record', () => {
    for (const field of Object.keys(origination())) expect(columnsOf('loan_origination')).toContain(snake(field));
  });
});

describe('docs/data-model.md, "Stored tables"', () => {
  const documented = documentedTables();

  it('lists exactly the tables the migrations create', () => {
    expect([...documented.keys()].sort()).toEqual([...TABLES].sort());
  });

  it.each([...TABLES])('lists exactly the columns, types, nulls, primary key and indexes of %s', (table) => {
    const doc = documented.get(table)!;
    const sql = migrationTable(table);
    expect(doc.columns).toEqual(sql.columns);
    expect(doc.primaryKey).toEqual(sql.primaryKey);
    expect(doc.indexes).toEqual(sql.indexes);
  });
});
