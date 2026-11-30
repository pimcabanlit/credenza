// An in-memory stand-in for Forge SQL that understands the seed's statements: the seed_run and
// seed_chunk log as @credenza/core writes and reads it, and the book's DELETEs and INSERTs, whose
// rows it counts per table and cohort. Anything else throws, so a new statement can't pass unseen.

import { BOOK_COLUMNS, type SeedChunkRow, type SeedRunRow, type SqlRunner, type Statement } from '@credenza/core';

type Table = keyof typeof BOOK_COLUMNS;

export class FakeSeedDb {
  runs: SeedRunRow[] = [];
  chunks = new Map<string, SeedChunkRow & { run_id: string }>();
  /** Rows per book table, per cohort. */
  book = new Map<Table, Map<string, number>>();
  statements: Statement[] = [];
  /** Throw this from the next write that matches, once. */
  failNext?: { match: RegExp; error: unknown; times: number };

  rows(table: Table): number {
    return [...(this.book.get(table)?.values() ?? [])].reduce((a, b) => a + b, 0);
  }

  runner: SqlRunner = {
    write: async (s) => this.write(s),
    read: async <T>(s: Statement) => this.read(s) as T[],
  };

  private write(s: Statement): number {
    this.statements.push(s);
    if (this.failNext && this.failNext.times > 0 && this.failNext.match.test(s.query)) {
      this.failNext.times -= 1;
      throw this.failNext.error;
    }
    const q = s.query;
    const p = s.params;
    if (q.startsWith('INSERT INTO seed_run ')) {
      const [run_id, seed, first, last, asOf, lpm, total, status, started, finished] = p;
      this.runs.push({
        run_id: String(run_id),
        seed: Number(seed),
        first_origination_period: String(first),
        last_origination_period: String(last),
        as_of_period: String(asOf),
        loans_per_month: Number(lpm),
        chunks_total: Number(total),
        status: String(status),
        started_at: String(started),
        finished_at: finished === null ? null : String(finished),
      });
      return 1;
    }
    if (q.startsWith('INSERT INTO seed_chunk ')) {
      const [run_id, cohort, status, loans, error, finished_at] = p;
      this.chunks.set(`${run_id}|${cohort}`, {
        run_id: String(run_id),
        cohort: String(cohort),
        status: String(status),
        loans: Number(loans),
        error: error === null ? null : String(error),
        finished_at: String(finished_at),
      });
      return 1;
    }
    if (q.startsWith('UPDATE seed_run SET status = ?, finished_at = ? WHERE run_id = ? AND status = ')) {
      const run = this.runs.find((r) => r.run_id === p[2] && r.status === 'RUNNING');
      if (!run) return 0;
      run.status = String(p[0]);
      run.finished_at = String(p[1]);
      return 1;
    }
    const del = /^DELETE FROM ([a-z_]+) WHERE cohort (= \?|NOT IN)/.exec(q);
    if (del) {
      const counts = this.book.get(del[1] as Table) ?? new Map<string, number>();
      let removed = 0;
      for (const cohort of [...counts.keys()]) {
        const hit = del[2] === '= ?' ? cohort === p[0] : !p.includes(cohort);
        if (hit) {
          removed += counts.get(cohort)!;
          counts.delete(cohort);
        }
      }
      return removed;
    }
    const ins = /^INSERT INTO ([a-z_]+) \(([^)]+)\) VALUES /.exec(q);
    if (ins && ins[1]! in BOOK_COLUMNS) {
      const table = ins[1] as Table;
      const columns = ins[2]!.split(', ');
      const at = columns.indexOf('cohort');
      const counts = this.book.get(table) ?? new Map<string, number>();
      for (let i = 0; i < p.length; i += columns.length) {
        const cohort = String(p[i + at]);
        counts.set(cohort, (counts.get(cohort) ?? 0) + 1);
      }
      this.book.set(table, counts);
      return p.length / columns.length;
    }
    throw new Error(`FakeSeedDb cannot write: ${q.slice(0, 80)}`);
  }

  private read(s: Statement): unknown[] {
    const q = s.query;
    if (q.includes('FROM seed_run ORDER BY started_at DESC, run_id DESC LIMIT 1')) {
      const sorted = [...this.runs].sort((a, b) => (a.started_at === b.started_at ? b.run_id.localeCompare(a.run_id) : b.started_at.localeCompare(a.started_at)));
      return sorted.slice(0, 1).map((r) => ({ ...r }));
    }
    if (q.startsWith('SELECT cohort, status, loans, error, finished_at FROM seed_chunk WHERE run_id = ?')) {
      return [...this.chunks.values()]
        .filter((c) => c.run_id === s.params[0])
        .sort((a, b) => a.cohort.localeCompare(b.cohort))
        .map((c) => ({ cohort: c.cohort, status: c.status, loans: c.loans, error: c.error, finished_at: c.finished_at }));
    }
    const count = /^SELECT COUNT\(\*\) AS n FROM ([a-z_]+)$/.exec(q);
    if (count) return [{ n: String(this.rows(count[1] as Table)) }];
    throw new Error(`FakeSeedDb cannot read: ${q.slice(0, 80)}`);
  }
}
