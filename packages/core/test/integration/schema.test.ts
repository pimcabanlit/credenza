// The Forge SQL schema against a real TiDB (see test/support/tidb.ts): every migration runs, running
// them again changes nothing, and a generated book and everything built from it fit the columns,
// with money that comes back to the cent. TiDB's default SQL mode is strict, so a value that is too
// long or out of range fails the insert instead of being cut.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCohortAggregates } from '../../src/analysis/aggregates';
import { DEFAULT_CONFIG } from '../../src/generator/config';
import { generatePortfolio, type GeneratedLoan } from '../../src/generator/generator';
import { aggregateRow, originationRow, outcomeRow, portfolioMonths, portfolioRow, rollMonths, rollRows } from '../../src/sql/rows';
import { MIGRATIONS, TABLES } from '../../src/sql/schema';
import { createTestDatabase, TIDB_URL, type TestDatabase } from '../support/tidb';

const cents = (x: number | string | null): number => Math.round(Number(x) * 100);
const asOf = DEFAULT_CONFIG.asOfPeriod;

describe.skipIf(!TIDB_URL)('Forge SQL schema on TiDB', () => {
  let db: TestDatabase;
  const loans: GeneratedLoan[] = [...generatePortfolio({ ...DEFAULT_CONFIG, loansPerMonth: 5 })];
  const outcomes = loans.map((l) => outcomeRow(l.summary, asOf));
  const tableNames = async () =>
    (await db.rows<{ name: string }>('SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name')).map((r) => r.name);
  const count = async (table: string) => Number((await db.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0]!.n);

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

  it('stores a generated book: one origination and one outcome row per loan', async () => {
    await db.insert('loan_origination', loans.map((l) => originationRow(l.origination)));
    await db.insert('loan_outcome', outcomes);
    expect(await count('loan_origination')).toBe(loans.length);
    expect(await count('loan_outcome')).toBe(loans.length);
  });

  it('gives money back to the cent', async () => {
    const [sql] = await db.rows<{ principal: string }>('SELECT SUM(original_principal) AS principal FROM loan_origination');
    expect(cents(sql!.principal)).toBe(loans.reduce((s, l) => s + cents(l.origination.originalPrincipal), 0));

    const stored = await db.rows<{ loan_id: string; ead: string; recovered_12m: string }>(
      'SELECT loan_id, ead, recovered_12m FROM loan_outcome ORDER BY loan_id',
    );
    const expected = new Map(outcomes.map((o) => [o.loan_id, o]));
    expect(stored).toHaveLength(loans.length);
    for (const r of stored) {
      expect(cents(r.ead)).toBe(cents(expected.get(r.loan_id)!.ead));
      expect(cents(r.recovered_12m)).toBe(cents(expected.get(r.loan_id)!.recovered_12m));
    }
  });

  it('stores the cohort, portfolio and roll-rate aggregates under their primary keys', async () => {
    const aggregates = buildCohortAggregates(loans.map((l) => l.summary), asOf).map(aggregateRow);
    const months = portfolioMonths(loans).map(portfolioRow);
    const rolls = rollMonths(loans).flatMap(rollRows);
    await db.insert('cohort_default_agg', aggregates);
    await db.insert('portfolio_month_agg', months);
    await db.insert('roll_rate_agg', rolls);
    expect(await count('cohort_default_agg')).toBe(aggregates.length);
    expect(await count('portfolio_month_agg')).toBe(months.length);
    expect(await count('roll_rate_agg')).toBe(rolls.length);
  });
});
