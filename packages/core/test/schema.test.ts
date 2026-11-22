import { describe, expect, it } from 'vitest';
import { MIGRATIONS, TABLES } from '../src/sql/schema';
import { origination, month } from './fixtures';

const snake = (s: string): string => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const tableSql = (name: string): string => MIGRATIONS.find((m) => m.sql.includes(`EXISTS ${name} (`))!.sql;

describe('Forge SQL migrations', () => {
  it('have unique, ordered names', () => {
    const names = MIGRATIONS.map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort()).toEqual(names);
  });

  it('create every table once and use no foreign keys', () => {
    for (const t of TABLES) expect(MIGRATIONS.filter((m) => m.sql.includes(`EXISTS ${t} (`))).toHaveLength(1);
    for (const m of MIGRATIONS) expect(m.sql).not.toMatch(/FOREIGN KEY|REFERENCES/i);
  });

  it('have a column for every field of the data model', () => {
    for (const field of Object.keys(origination())) expect(tableSql('loan_origination')).toContain(`  ${snake(field)} `);
    for (const field of Object.keys(month())) expect(tableSql('loan_performance_month')).toContain(`  ${snake(field)} `);
  });
});
