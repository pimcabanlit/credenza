// The Forge SQL schema against a real TiDB (see test/support/tidb.ts): every migration runs, running
// them again changes no column or index, no column is JSON, and a generated book and everything built
// from it fit the columns, with money that comes back to the cent. A finding's JSON text, and a seed
// run with its chunks, come back as written. TiDB's default SQL mode is strict, so a value that is too
// long or out of range fails the insert instead of being cut.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCohortAggregates } from '../../src/analysis/aggregates';
import { DEFAULT_CONFIG } from '../../src/generator/config';
import { cohortsOf, generatePortfolio, type GeneratedLoan } from '../../src/generator/generator';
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
} from '../../src/sql/rows';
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

  it('changes no table, column or index when the migrations run again', async () => {
    const shape = async () => ({
      columns: await db.rows(
        'SELECT table_name, column_name, column_type, is_nullable, column_key FROM information_schema.columns WHERE table_schema = DATABASE() ORDER BY table_name, ordinal_position',
      ),
      indexes: await db.rows(
        'SELECT table_name, index_name, seq_in_index, column_name, non_unique FROM information_schema.statistics WHERE table_schema = DATABASE() ORDER BY table_name, index_name, seq_in_index',
      ),
    });
    const before = await shape();
    await db.migrate();
    expect(await shape()).toEqual(before);
    expect(await tableNames()).toEqual([...TABLES].sort());
    expect(before.indexes.length).toBeGreaterThan(TABLES.length);
    expect(MIGRATIONS.length).toBeGreaterThan(0);
  });

  it('stores no column as JSON', async () => {
    const json = await db.rows(
      "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND data_type = 'json'",
    );
    expect(json).toEqual([]);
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

  it('stores the cohort, portfolio, segment and roll-rate aggregates under their primary keys', async () => {
    const aggregates = buildCohortAggregates(loans.map((l) => l.summary), asOf).map(aggregateRow);
    const months = portfolioMonths(loans).map(portfolioRow);
    const segments = portfolioSegmentMonths(loans).map(portfolioSegmentRow);
    const rolls = rollMonths(loans).flatMap(rollRows);
    await db.insert('cohort_default_agg', aggregates);
    await db.insert('portfolio_month_agg', months);
    await db.insert('portfolio_segment_month_agg', segments);
    await db.insert('roll_rate_agg', rolls);
    expect(await count('cohort_default_agg')).toBe(aggregates.length);
    expect(await count('portfolio_month_agg')).toBe(months.length);
    expect(await count('portfolio_segment_month_agg')).toBe(segments.length);
    expect(await count('roll_rate_agg')).toBe(rolls.length);
  });

  it("gives back a finding's JSON text as written", async () => {
    const finding = {
      findingId: '6f1c2d4e-0000-4000-8000-000000000001',
      targetCohorts: JSON.stringify(['2024Q1', '2024Q2', '2024Q3', '2024Q4']),
      baselineCohorts: JSON.stringify(['2023Q1', '2023Q2', '2023Q3', '2023Q4']),
      asOfPeriod: asOf,
      segmentJson: JSON.stringify({ channel: 'WEBI', riskBand: 'C', incomeVerified: 'NVRF' }),
      metric: 'CDR',
      monthsOnBook: 12,
      baseline: '0.062100',
      currentValue: '0.078800',
      delta: '0.016700',
      createdAt: '2026-12-01 09:30:00',
      confluencePageIds: JSON.stringify(['98305', '98311']),
      jiraIssueKeys: JSON.stringify([]),
    };
    await db.insert('risk_finding', [finding]);
    const [row] = await db.rows<Record<string, unknown>>('SELECT * FROM risk_finding WHERE finding_id = ?', [finding.findingId]);
    // The columns v012 added take their defaults: OPEN, no owner, no change, nobody recorded as opening it.
    const defaults = { status: 'OPEN', owner_account_id: null, status_changed_by: null, status_changed_at: null, created_by: null, event_seq: 0 };
    expect(row).toEqual({ ...Object.fromEntries(Object.entries(finding).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v])), ...defaults });
    expect(JSON.parse(String(row!.segment_json))).toEqual({ channel: 'WEBI', riskBand: 'C', incomeVerified: 'NVRF' });
  });

  it('keeps a seed run and one row per chunk, even when a chunk runs again', async () => {
    const [first, second] = cohortsOf(DEFAULT_CONFIG);
    const runId = '0b7d9e4a-0000-4000-8000-000000000002';
    await db.insert('seed_run', [
      {
        runId,
        seed: DEFAULT_CONFIG.seed,
        firstOriginationPeriod: DEFAULT_CONFIG.firstOriginationPeriod,
        lastOriginationPeriod: DEFAULT_CONFIG.lastOriginationPeriod,
        asOfPeriod: asOf,
        loansPerMonth: DEFAULT_CONFIG.loansPerMonth,
        chunksTotal: cohortsOf(DEFAULT_CONFIG).length,
        status: 'RUNNING',
        startedAt: '2026-12-01 09:00:00',
        finishedAt: null,
      },
    ]);
    // A chunk is written when it finishes or fails; a retry replaces its row instead of adding one.
    const writeChunk = (cohort: string, status: string, loans: number, error: string | null, finishedAt: string) =>
      db.rows(
        `INSERT INTO seed_chunk (run_id, cohort, status, loans, error, finished_at) VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE status = VALUES(status), loans = VALUES(loans), error = VALUES(error), finished_at = VALUES(finished_at)`,
        [runId, cohort, status, loans, error, finishedAt],
      );
    await writeChunk(first!, 'DONE', 4500, null, '2026-12-01 09:01:00');
    await writeChunk(second!, 'FAILED', 0, 'Forge SQL timed out', '2026-12-01 09:02:00');
    await writeChunk(second!, 'DONE', 4500, null, '2026-12-01 09:03:00');

    const [run] = await db.rows<{ seed: number; status: string; finished_at: string | null }>(
      'SELECT seed, status, finished_at FROM seed_run WHERE run_id = ?',
      [runId],
    );
    expect(run).toEqual({ seed: DEFAULT_CONFIG.seed, status: 'RUNNING', finished_at: null });
    expect(await db.rows('SELECT cohort, status, loans, error, finished_at FROM seed_chunk WHERE run_id = ? ORDER BY cohort', [runId])).toEqual([
      { cohort: first, status: 'DONE', loans: 4500, error: null, finished_at: '2026-12-01 09:01:00' },
      { cohort: second, status: 'DONE', loans: 4500, error: null, finished_at: '2026-12-01 09:03:00' },
    ]);
  });
});
