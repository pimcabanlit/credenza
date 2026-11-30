import { describe, expect, it } from 'vitest';
import { MIGRATIONS, TABLES, DATA_TABLES } from '../src/sql/schema';
import {
  AGGREGATE_COLUMNS,
  ORIGINATION_COLUMNS,
  OUTCOME_COLUMNS,
  PORTFOLIO_COLUMNS,
  ROLL_COLUMNS,
} from '../src/sql/rows';
import { origination } from './fixtures';

const snake = (s: string): string => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const tableSql = (name: string): string => MIGRATIONS.find((m) => m.sql.includes(`EXISTS ${name} (`))!.sql;

/** Column names of a CREATE TABLE, in order (lines that start with a name and a type, not keys). */
const columnsOf = (name: string): string[] =>
  tableSql(name)
    .split('\n')
    .slice(1)
    .map((line) => /^ {2}([a-z0-9_]+) [A-Z]/.exec(line)?.[1])
    .filter((c): c is string => c !== undefined);

describe('Forge SQL migrations', () => {
  it('have unique, ordered names', () => {
    const names = MIGRATIONS.map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort()).toEqual(names);
  });

  it('create every table once and use no foreign keys', () => {
    for (const t of TABLES) expect(MIGRATIONS.filter((m) => m.sql.includes(`EXISTS ${t} (`))).toHaveLength(1);
    expect(MIGRATIONS).toHaveLength(TABLES.length);
    for (const m of MIGRATIONS) expect(m.sql).not.toMatch(/FOREIGN KEY|REFERENCES/i);
  });

  it('keep findings and actions out of what a reseed empties', () => {
    expect(DATA_TABLES).not.toContain('risk_finding' as never);
    expect(DATA_TABLES).not.toContain('finding_action' as never);
  });

  it('have exactly the columns the row builders write, in order', () => {
    expect(columnsOf('loan_origination')).toEqual([...ORIGINATION_COLUMNS]);
    expect(columnsOf('loan_outcome')).toEqual([...OUTCOME_COLUMNS]);
    expect(columnsOf('cohort_default_agg')).toEqual([...AGGREGATE_COLUMNS]);
    expect(columnsOf('portfolio_month_agg')).toEqual([...PORTFOLIO_COLUMNS]);
    expect(columnsOf('roll_rate_agg')).toEqual([...ROLL_COLUMNS]);
  });

  it('store every field of the origination record', () => {
    for (const field of Object.keys(origination())) expect(columnsOf('loan_origination')).toContain(snake(field));
  });
});
