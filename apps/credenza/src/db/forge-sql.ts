// Forge SQL behind core's SqlRunner, so @credenza/core's statements (bound parameters, no Forge
// import) run here unchanged. One statement per call: Forge SQL has no transactions.

import { sql, type UpdateQueryResponse } from '@forge/sql';
import type { SqlRunner, Statement } from '@credenza/core';

export const forgeSql: SqlRunner = {
  write: async (statement) => {
    const result = await sql.prepare<UpdateQueryResponse>(statement.query).bindParams(...statement.params).execute();
    return result.rows.affectedRows;
  },
  read: async <T>(statement: Statement) => {
    const result = await sql.prepare<T>(statement.query).bindParams(...statement.params).execute();
    return result.rows as T[];
  },
};

/**
 * The tables that exist, for the progress shown while setup runs. SHOW TABLES is allowed by Forge
 * SQL's query policy; migrationRunner.list() is not used for this, because it goes through the DDL
 * API and spends the 25-a-minute DDL allowance the migration needs (Qorren's forge-setup.md, lesson 12).
 */
export async function listTables(): Promise<string[]> {
  const result = await sql.executeRaw<Record<string, unknown>>('SHOW TABLES');
  return result.rows.map((row) => String(Object.values(row)[0]));
}
