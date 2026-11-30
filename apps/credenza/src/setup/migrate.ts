// Applies @credenza/core's migrations with Forge SQL's migrationRunner, retrying while the
// per-install DDL rate limit (25 statements a minute) catches up. Runs only in the jobs consumer,
// which may run for 15 minutes; a resolver (25 seconds) never runs it.

import { migrationRunner } from '@forge/sql';
import { MIGRATIONS } from '@credenza/core';

/** The part of migrationRunner used here, so tests can pass a fake. */
export interface RunnerLike {
  run(): Promise<string[]>;
}

export interface ApplyOptions {
  /** Stop retrying at this time (ms since the epoch) and throw the last error. */
  deadlineMs: number;
  /** Wait between attempts. A rate-limit window is one minute. */
  retryDelayMs: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  log: (line: string) => void;
}

let enqueued = false;

/** Registers every migration with migrationRunner, once per function instance. */
export function schemaRunner(): RunnerLike {
  if (!enqueued) {
    for (const m of MIGRATIONS) migrationRunner.enqueue(m.name, m.sql);
    enqueued = true;
  }
  return migrationRunner;
}

/**
 * Runs the pending migrations until all are applied or the deadline passes. Each attempt resumes
 * where the last stopped: migrationRunner skips the names it has recorded, and every statement is
 * CREATE TABLE IF NOT EXISTS. Returns the names this call applied (none on a second run).
 */
export async function applyMigrations(runner: RunnerLike, opts: ApplyOptions): Promise<string[]> {
  const applied: string[] = [];
  for (let attempt = 1; ; attempt += 1) {
    try {
      applied.push(...(await runner.run()));
      opts.log(`Schema migration finished on attempt ${attempt}: ${applied.length} applied by this run`);
      return applied;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (opts.now() + opts.retryDelayMs >= opts.deadlineMs) {
        opts.log(`Schema migration gave up after attempt ${attempt}: ${message}`);
        throw error;
      }
      opts.log(`Schema migration attempt ${attempt} stopped (${message}); retrying`);
      await opts.sleep(opts.retryDelayMs);
    }
  }
}
