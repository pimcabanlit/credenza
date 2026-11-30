// The Forge SQL schema against a real TiDB (see test/support/tidb.ts): every migration runs, running
// them again changes nothing, and a generated book and its cohort aggregates fit the columns, with
// money that comes back to the cent. TiDB's default SQL mode is strict, so a value that is too long
// or out of range fails the insert instead of being cut.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCohortAggregates } from '../../src/analysis/aggregates';
import { DEFAULT_CONFIG } from '../../src/generator/config';
import { generatePortfolio, type GeneratedLoan } from '../../src/generator/generator';
import { MIGRATIONS, TABLES } from '../../src/sql/schema';
import { createTestDatabase, TIDB_URL, type TestDatabase } from '../support/tidb';

const cents = (x: number): number => Math.round(x * 100);

describe.skipIf(!TIDB_URL)('Forge SQL schema on TiDB', () => {
  let db: TestDatabase;
  const loans: GeneratedLoan[] = [...generatePortfolio({ ...DEFAULT_CONFIG, loansPerMonth: 5 })];
  const tableNames = async () =>
    (await db.rows<{ name: string }>('SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name')).map((r) => r.name);

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(async () => {
    await db?.drop();
  });

  it('runs every migration and creates every table', async () => {
    await db.migrate();
    expect(await tableNames()).toEqual([...TABLES].sort());
  });

  it('changes nothing when the migrations run again', async () => {
    const before = await db.rows('SELECT table_name, column_name, column_type FROM information_schema.columns WHERE table_schema = DATABASE() ORDER BY table_name, ordinal_position');
    await db.migrate();
    const after = await db.rows('SELECT table_name, column_name, column_type FROM information_schema.columns WHERE table_schema = DATABASE() ORDER BY table_name, ordinal_position');
    expect(after).toEqual(before);
    expect(MIGRATIONS.length).toBeGreaterThan(0);
  });

  it('stores a generated book in the loan tables', async () => {
    const months = loans.flatMap((l) => l.months);
    const events = loans.flatMap((l) => l.events);
    await db.insert('loan_origination', loans.map((l) => l.origination));
    await db.insert('loan_performance_month', months);
    await db.insert('loan_event', events);

    const count = async (table: string) => Number((await db.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0]!.n);
    expect(await count('loan_origination')).toBe(loans.length);
    expect(await count('loan_performance_month')).toBe(months.length);
    expect(await count('loan_event')).toBe(events.length);
  });

  it('gives money back to the cent', async () => {
    const [sql] = await db.rows<{ principal: string }>('SELECT SUM(original_principal) AS principal FROM loan_origination');
    const js = loans.reduce((s, l) => s + cents(l.origination.originalPrincipal), 0);
    expect(cents(Number(sql!.principal))).toBe(js);

    const byLoan = await db.rows<{ loan_id: string; paid: string }>(
      'SELECT loan_id, SUM(amount_paid) AS paid FROM loan_performance_month GROUP BY loan_id ORDER BY loan_id',
    );
    const expected = new Map(loans.map((l) => [l.origination.loanId, l.months.reduce((s, m) => s + cents(m.amountPaid), 0)]));
    expect(byLoan).toHaveLength(loans.length);
    for (const r of byLoan) expect(cents(Number(r.paid))).toBe(expected.get(r.loan_id));
  });

  it('stores the cohort aggregates under their primary key', async () => {
    const aggregates = buildCohortAggregates(
      loans.map((l) => l.summary),
      DEFAULT_CONFIG.asOfPeriod,
    );
    await db.insert('cohort_default_agg', aggregates);
    const [row] = await db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM cohort_default_agg');
    expect(Number(row!.n)).toBe(aggregates.length);
  });
});
