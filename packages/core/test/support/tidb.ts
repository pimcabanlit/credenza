// A throwaway database on a real TiDB (the engine behind Forge SQL) for the integration tests. They
// run only when CREDENZA_TIDB_URL is set, for example:
//   docker run -d --name tidb -p 4000:4000 pingcap/tidb:v8.5.0
//   CREDENZA_TIDB_URL=mysql://root@127.0.0.1:4000 npm test
// CI sets it in the "Integration (TiDB)" job, with TiDB as a service container.

import { randomUUID } from 'node:crypto';
import { createConnection, type Connection } from 'mysql2/promise';
import { MIGRATIONS } from '../../src/sql/schema';

export const TIDB_URL = process.env.CREDENZA_TIDB_URL;

export interface TestDatabase {
  connection: Connection;
  /** Runs every migration in order, as the app's install and upgrade will. */
  migrate: () => Promise<void>;
  /** Inserts objects with camelCase fields into the table's snake_case columns, with bound parameters. */
  insert: (table: string, rows: readonly object[]) => Promise<void>;
  rows: <T = Record<string, unknown>>(query: string, params?: unknown[]) => Promise<T[]>;
  drop: () => Promise<void>;
}

const snake = (s: string): string => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

export async function createTestDatabase(): Promise<TestDatabase> {
  if (!TIDB_URL) throw new Error('CREDENZA_TIDB_URL is not set');
  // The name is made here, not taken from input, so it is safe to put in the statement.
  const name = `credenza_it_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const admin = await createConnection(TIDB_URL);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  // dateStrings: DATE and DATETIME come back as text, as Forge SQL returns them; DECIMAL is text too.
  const connection = await createConnection({ uri: TIDB_URL, database: name, dateStrings: true, timezone: 'Z' });
  return {
    connection,
    migrate: async () => {
      for (const m of MIGRATIONS) await connection.query(m.sql);
    },
    insert: async (table, rows) => {
      const first = rows[0];
      if (!first) return;
      const columns = Object.keys(first);
      const row = `(${columns.map(() => '?').join(', ')})`;
      // Table and column names come from the schema and the data model, never from input.
      for (let i = 0; i < rows.length; i += 200) {
        const batch = rows.slice(i, i + 200) as Record<string, unknown>[];
        await connection.execute(
          `INSERT INTO ${table} (${columns.map(snake).join(', ')}) VALUES ${batch.map(() => row).join(', ')}`,
          batch.flatMap((r) => columns.map((c) => r[c] ?? null)) as never[],
        );
      }
    },
    rows: async (query, params = []) => (await connection.query(query, params))[0] as never,
    drop: async () => {
      await connection.query(`DROP DATABASE ${name}`);
      await connection.end();
    },
  };
}
