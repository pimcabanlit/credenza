// The agent's steps (`agent_step`) on a real TiDB: v011 run again changes nothing, steps written and read
// back as stored, the newest explanation, and the steps an explanation may draw on (the finding's, the
// person's curves in the 2 hours before the save, never a save) on the table's indexes, and one person's
// steps since a time, for scoring an agent test-set run.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accountStepsBetweenQuery,
  checkExplanation,
  explanationStepsQuery,
  insertStepStatement,
  latestExplanationQuery,
  parseExplanation,
  parseSteps,
  parseTestSteps,
  type ExplanationRow,
  type NewStep,
  type StepRow,
} from '../../src/sql/agent';
import { MIGRATIONS } from '../../src/sql/schema';
import type { Statement } from '../../src/sql/queries';
import { createTestDatabase, TIDB_URL, type TestDatabase } from '../support/tidb';

const FINDING = 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1';
const OTHER = 'db0e5fb7-3347-8f54-bfb9-36ab3ff98de2';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const figure = (name: string, value: string) => ({ name, value, about: '2024', source: 'cohort_default_agg' });

const step = (n: number, over: Partial<NewStep>): NewStep => ({
  stepId: id(n),
  accountId: 'acc-1',
  actionKey: 'explain-cdr-change',
  findingId: FINDING,
  outcome: 'READY',
  figures: [],
  numbers: [],
  explanation: null,
  createdAt: '2026-12-02 03:00:00',
  ...over,
});

describe.skipIf(!TIDB_URL)('agent steps on TiDB', () => {
  let db: TestDatabase;
  const write = async (s: Statement) => {
    const [result] = await db.connection.execute(s.query, s.params as never[]);
    return (result as { affectedRows: number }).affectedRows;
  };
  const read = async <T>(s: Statement) => (await db.connection.execute(s.query, s.params as never[]))[0] as T[];

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.migrate();
  });
  afterAll(async () => db?.drop());

  it('creates the table once, with its indexes, and running v011 again changes nothing', async () => {
    const shape = async () => [
      (await db.rows<{ Field: string; Type: string; Null: string }>('SHOW COLUMNS FROM agent_step')).map((c) => [c.Field, c.Type, c.Null]),
      (await db.rows<{ Key_name: string; Column_name: string }>('SHOW INDEX FROM agent_step')).map((i) => [i.Key_name, i.Column_name]),
    ];
    const before = await shape();
    expect(before[0]).toEqual([
      ['step_id', 'varchar(36)', 'NO'],
      ['account_id', 'varchar(128)', 'NO'],
      ['action_key', 'varchar(32)', 'NO'],
      ['finding_id', 'varchar(36)', 'YES'],
      ['outcome', 'varchar(32)', 'NO'],
      ['figures_json', 'mediumtext', 'NO'],
      ['numbers_json', 'mediumtext', 'NO'],
      ['explanation', 'text', 'YES'],
      ['created_at', 'datetime', 'NO'],
    ]);
    expect(before[1]).toEqual(
      expect.arrayContaining([
        ['PRIMARY', 'step_id'],
        ['idx_step_finding', 'finding_id'],
        ['idx_step_finding', 'created_at'],
        ['idx_step_account', 'account_id'],
        ['idx_step_account', 'created_at'],
      ]),
    );
    expect(before[1]).toHaveLength(5);
    await db.connection.query(MIGRATIONS.find((m) => m.name === 'v011_create_agent_step')!.sql);
    expect(await shape()).toEqual(before);
  });

  it('reads back the newest explanation, and checks it against only the steps it may draw on', async () => {
    const steps: NewStep[] = [
      // The finding's own steps, by anyone, up to the save.
      step(1, { figures: [figure('CDR at 12 months', '27.75%')], numbers: [{ value: '27.75', in: 'FIGURE', figure: 0, unit: '%' }, { value: '12', in: 'FIGURE', figure: 0 }] }),
      step(2, { accountId: 'acc-2', actionKey: 'find-policy-context', numbers: [{ value: '11', in: 'SUMMARY' }], createdAt: '2026-12-01 09:00:00' }),
      // The person's curves an hour before the save, and three hours before.
      step(3, { actionKey: 'get-cohort-curves', findingId: null, numbers: [{ value: '18.17', in: 'SUMMARY' }], createdAt: '2026-12-02 02:14:00' }),
      step(4, { actionKey: 'get-cohort-curves', findingId: null, numbers: [{ value: '14.02', in: 'SUMMARY' }], createdAt: '2026-12-02 00:14:00' }),
      // The person's portfolio overview (Phase 7, task 10) in the 2 hours before the save counts like the curves.
      step(10, { actionKey: 'get-portfolio-overview', findingId: null, numbers: [{ value: '4.62', in: 'SUMMARY' }], createdAt: '2026-12-02 02:30:00' }),
      // Someone else's curves, and another finding's step.
      step(5, { accountId: 'acc-2', actionKey: 'get-cohort-curves', findingId: null, numbers: [{ value: '33', in: 'SUMMARY' }], createdAt: '2026-12-02 03:00:00' }),
      step(6, { findingId: OTHER, numbers: [{ value: '44', in: 'SUMMARY' }] }),
      // The finding's step after the save, which the agent could not have read.
      step(9, { numbers: [{ value: '66', in: 'SUMMARY' }], createdAt: '2026-12-02 03:20:00' }),
      // Two saves; the newer one's verdict names 55, which must never count.
      step(7, { actionKey: 'save-explanation', outcome: 'SAVED', numbers: [{ value: '55', in: 'SUMMARY' }], explanation: 'Older.', createdAt: '2026-12-02 03:05:00' }),
      step(8, { actionKey: 'save-explanation', outcome: 'SAVED', numbers: [{ value: '55', in: 'SUMMARY' }], explanation: 'CDR at 12 months: 27.8%, 18.17% and 14.02%; z-score 4.62; 11 tickets; 33, 44, 55 and 66.', createdAt: '2026-12-02 03:14:00' }),
    ];
    for (const s of steps) expect(await write(insertStepStatement(s))).toBe(1);

    const [row] = await read<ExplanationRow>(latestExplanationQuery(FINDING));
    const saved = parseExplanation(row!);
    expect(saved).toEqual({ stepId: id(8), findingId: FINDING, accountId: 'acc-1', text: steps.find((x) => x.stepId === id(8))!.explanation, savedAt: '2026-12-02 03:14:00' });

    const { steps: drawn, more } = parseSteps(await read<StepRow>(explanationStepsQuery(saved)));
    expect(more).toBe(false);
    expect(drawn.map((s) => s.stepId)).toEqual([id(1), id(10), id(3), id(2)]);
    expect(drawn[0]!.figures).toEqual([figure('CDR at 12 months', '27.75%')]);
    expect(checkExplanation(saved.text, drawn).unchecked).toEqual(['14.02', '33', '44', '55', '66']);
  });

  it("reads one person's steps from a time until another, oldest first, saves included, on idx_step_account", async () => {
    // The steps above: acc-1's at 03:00 (1, 6), 03:05 (7), 03:14 (8) and 03:20 (9); acc-2's at 03:00 (5) is someone else's.
    const between = async (from: string, to: string) => parseTestSteps(await read<StepRow>(accountStepsBetweenQuery('acc-1', from, to)));
    const { steps: since, more } = await between('2026-12-02 03:00:00', '2026-12-02 04:00:00');
    expect(more).toBe(false);
    expect(since.map((s) => s.stepId)).toEqual([id(1), id(6), id(7), id(8), id(9)]);
    expect(since.every((s) => s.accountId === 'acc-1')).toBe(true);
    // From the time, up to but not including the next question's.
    expect((await between('2026-12-02 03:05:00', '2026-12-02 03:20:00')).steps.map((s) => s.stepId)).toEqual([id(7), id(8)]);
    const s = accountStepsBetweenQuery('acc-1', '2026-12-02 03:00:00', '2026-12-02 04:00:00');
    const [plan] = await db.connection.query(`EXPLAIN ${s.query}`, s.params);
    expect(JSON.stringify(plan)).toContain('idx_step_account');
  });

  it('refuses a step with no account, as the column requires', async () => {
    await expect(db.connection.execute('INSERT INTO agent_step (step_id, action_key, outcome, figures_json, numbers_json, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id(9), 'x-y', 'READY', '[]', '[]', '2026-12-02 03:00:00'])).rejects.toThrow();
  });
});
