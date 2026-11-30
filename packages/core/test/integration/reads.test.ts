// The investigation page's reads on a real TiDB, for two books: the default seed and seed 7. Each book
// is loaded chunk by chunk with writeChunk, as the app's seed job loads it, and then the curves from
// cohort_default_agg, the drill-down from the grouped counts and a segment's policy mix must equal
// what the in-memory engine gives for the same loans. A finding saved from the drill-down is stored
// once and read back as saved, and its segment's loans are counted as the engine counts them. Each query's time is checked against Forge
// SQL's 5-second SELECT limit, with room to spare because this TiDB is local.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AGGREGATE_MOBS } from '../../src/analysis/aggregates';
import { DRILL_DIMENSIONS, drillDown, drillDownFrom } from '../../src/analysis/drilldown';
import { matchesFilter } from '../../src/analysis/segments';
import { DEFAULT_CONFIG } from '../../src/generator/config';
import { cohortsOf, generatePortfolio } from '../../src/generator/generator';
import { cdrAt, observedMonths } from '../../src/metrics/cdr';
import { cohortCurveQuery, cohortGroups, curveFor, defaultComparison, parseCurveRows, pointAt, type CurveRow } from '../../src/sql/curves';
import {
  bucketQuery,
  cohortsFor,
  exceptionRefsQuery,
  parseExceptionRefs,
  parsePolicyMix,
  policyMixQuery,
  queryBucketSource,
  type BucketRow,
  type PolicyMix,
  type PolicyMixRow,
  type Statement,
} from '../../src/sql/queries';
import { writeChunk, type SqlRunner } from '../../src/sql/seed';
import {
  findingQuery,
  insertFindingStatement,
  listFindingsQuery,
  parseFinding,
  parseFindingList,
  parseSegmentLoans,
  segmentLoansQuery,
  updateFindingLinksStatement,
  type FindingInput,
  type FindingRow,
} from '../../src/sql/findings';
import { exceptionLoansQuery, parseExceptionLoans, type ExceptionLoanRow } from '../../src/sql/sample';
import { newestPolicy } from '../../src/generator/sample-content';
import type { LoanSummary } from '../../src/types';
import { createTestDatabase, TIDB_URL, type TestDatabase } from '../support/tidb';

describe.skipIf(!TIDB_URL).each([DEFAULT_CONFIG.seed, 7])('the page reads on TiDB (seed %i)', (seed) => {
  const config = { ...DEFAULT_CONFIG, seed };
  const asOf = config.asOfPeriod;
  let db: TestDatabase;
  let runner: SqlRunner;
  let loans: LoanSummary[] = [];
  /** Each read's time, for the last test. */
  const times: { ms: number; query: string }[] = [];

  /** Runs a read as the app's SqlRunner does over Forge SQL, and times it. */
  async function read<T>(s: Statement): Promise<T[]> {
    const started = performance.now();
    const [rows] = await db.connection.execute(s.query, s.params as never[]);
    times.push({ ms: performance.now() - started, query: s.query.slice(0, 50).replace(/\s+/g, ' ') });
    return rows as T[];
  }
  const inGroup = (group: string): LoanSummary[] => {
    const cohorts = new Set(cohortsFor(group));
    return loans.filter((l) => cohorts.has(l.origination.cohort));
  };

  beforeAll(async () => {
    loans = [...generatePortfolio(config)].map((l) => l.summary);
    db = await createTestDatabase();
    await db.migrate();
    runner = {
      write: async (s) => ((await db.connection.execute(s.query, s.params as never[]))[0] as { affectedRows: number }).affectedRows,
      read,
    };
    for (const cohort of cohortsOf(config)) await writeChunk(runner, config, cohort);
    times.length = 0;
  }, 600_000);
  afterAll(async () => {
    await db?.drop();
  });

  it('gives every year and quarter the curve the engine gives in memory', async () => {
    const rows = parseCurveRows(await read<CurveRow>(cohortCurveQuery()));
    const { years, quarters } = cohortGroups(rows);
    expect(years).toEqual(['2022', '2023', '2024', '2025']);
    expect(quarters).toEqual(cohortsOf(config));
    let points = 0;
    for (const group of [...years, ...quarters]) {
      const curve = curveFor(rows, group);
      for (const m of AGGREGATE_MOBS) {
        const expected = cdrAt(inGroup(group), m, asOf);
        const point = pointAt(curve, m);
        if (expected === null) {
          expect(point, `${group} at ${m}`).toBeNull();
          continue;
        }
        points += 1;
        expect(point?.cdr, `${group} at ${m}`).toBeCloseTo(expected.cdr, 10);
        expect(point, `${group} at ${m}`).toMatchObject({ loans: expected.loans, defaults: expected.defaults });
      }
    }
    expect(points).toBeGreaterThan(80);
    expect(defaultComparison(rows)).toEqual({ target: '2024', baseline: '2023', monthsOnBook: 12 });
  });

  it.each([
    ['2024', '2023'],
    ['2023', '2022'],
  ])('drills down %s against %s to the same path and figures as in memory', async (target, baseline) => {
    const run = (s: Statement) => read<BucketRow>(s);
    const fromDb = await drillDownFrom(queryBucketSource(run, cohortsFor(target), cohortsFor(baseline), 12), 12);
    const inMemory = await drillDown(inGroup(target), inGroup(baseline), 12, asOf);
    expect(fromDb).toEqual(inMemory);
    if (target === '2024') expect(fromDb.length).toBeGreaterThan(0);
  });

  it("gives the policy mix of the drill-down's last segment, adding up to that step's loans", async () => {
    const steps = await drillDown(inGroup('2024'), inGroup('2023'), 12, asOf);
    const last = steps.at(-1)!;
    const fromDb = parsePolicyMix(await read<PolicyMixRow>(policyMixQuery(cohortsFor('2024'), last.filter, 12)));

    const segment = inGroup('2024').filter((l) => observedMonths(l, asOf) >= 12 && matchesFilter(l.origination, last.filter));
    const expected = new Map<string, PolicyMix>();
    for (const l of segment) {
      const o = l.origination;
      const p = expected.get(o.policyVersion) ?? { policyVersion: o.policyVersion, loans: 0, exposure: 0, exceptions: 0 };
      p.loans += 1;
      p.exposure += o.originalPrincipal;
      if (o.exceptionRef !== null) p.exceptions += 1;
      expected.set(o.policyVersion, p);
    }
    const want = [...expected.values()].sort((a, b) => (a.policyVersion < b.policyVersion ? -1 : 1));
    const counts = (mix: PolicyMix[]) => mix.map((p) => ({ policyVersion: p.policyVersion, loans: p.loans, exceptions: p.exceptions }));
    expect(counts(fromDb)).toEqual(counts(want));
    fromDb.forEach((p, i) => expect(p.exposure).toBeCloseTo(want[i]!.exposure, 2));

    const stepLoans = fromDb.reduce((n, p) => n + p.loans, 0);
    const counted = cdrAt(segment, 12, asOf)!.loans;
    expect(stepLoans).toBe(counted);
  });

  it("saves the drill-down's last segment as a finding once, reads it back as saved, and counts its loans as the engine does", async () => {
    const steps = await drillDown(inGroup('2024'), inGroup('2023'), 12, asOf);
    const last = steps.at(-1)!;
    const input: FindingInput = {
      targetCohorts: cohortsFor('2024'),
      baselineCohorts: cohortsFor('2023'),
      asOfPeriod: asOf,
      segment: last.filter,
      metric: 'CDR',
      monthsOnBook: 12,
      baseline: last.driver.baselineCdr,
      current: last.driver.targetCdr,
    };
    const id = '6e1d6a8c-3f2b-4d5e-8a9b-0c1d2e3f4a5b';
    await runner.write(insertFindingStatement(id, input, '2026-11-30 07:50:12'));
    // The same finding again changes nothing: one row, as saved first. (Drivers count the row the
    // duplicate key found differently, so the row itself is what's checked, not the count.)
    await runner.write(insertFindingStatement(id, input, '2026-11-30 08:00:00'));

    const stored = parseFinding((await read<FindingRow>(findingQuery(id)))[0]!);
    expect(stored).toMatchObject({ findingId: id, segment: last.filter, monthsOnBook: 12, createdAt: '2026-11-30 07:50:12', jiraIssueKeys: [] });
    expect(Object.keys(stored.segment)).toEqual(Object.keys(last.filter));
    expect(stored.baseline).toBeCloseTo(last.driver.baselineCdr, 6);
    expect(stored.current).toBeCloseTo(last.driver.targetCdr, 6);
    expect(stored.delta).toBeCloseTo(stored.current - stored.baseline, 6);
    expect(parseFindingList(await read<FindingRow>(listFindingsQuery())).findings.map((f) => f.findingId)).toEqual([id]);

    for (const group of ['2024', '2023']) {
      const counted = parseSegmentLoans(await read<{ loans: string }>(segmentLoansQuery(cohortsFor(group), last.filter, 12)));
      const expected = inGroup(group).filter((l) => observedMonths(l, asOf) >= 12 && matchesFilter(l.origination, last.filter)).length;
      expect(counted, group).toBe(expected);
      expect(counted, group).toBeGreaterThan(0);
    }
    // A segment the book doesn't have counts none.
    expect(parseSegmentLoans(await read<{ loans: string }>(segmentLoansQuery(cohortsFor('2024'), { ...last.filter, region: 'NOWHERE' }, 12)))).toBe(0);

    // The Explain step's links: written twice, the same row, and the figures untouched.
    const links = { confluencePageIds: ['7110683'], jiraIssueKeys: ['LEO-56', 'LEO-57'] };
    await runner.write(updateFindingLinksStatement(id, links));
    await runner.write(updateFindingLinksStatement(id, links));
    const linked = parseFinding((await read<FindingRow>(findingQuery(id)))[0]!);
    expect(linked).toMatchObject({ ...links, createdAt: '2026-11-30 07:50:12' });
    expect(linked.current).toBe(stored.current);
  });

  it("reads the exception numbers on the drill-down's last segment, the same as the engine's", async () => {
    const steps = await drillDown(inGroup('2024'), inGroup('2023'), 12, asOf);
    const last = steps.at(-1)!;
    for (const group of ['2024', '2023']) {
      const fromDb = parseExceptionRefs(await read<{ exception_ref: string }>(exceptionRefsQuery(cohortsFor(group), last.filter, 12)));
      const expected = inGroup(group)
        .filter((l) => observedMonths(l, asOf) >= 12 && matchesFilter(l.origination, last.filter) && l.origination.exceptionRef !== null)
        .map((l) => l.origination.exceptionRef!)
        .sort();
      expect(fromDb, group).toEqual({ refs: expected.slice(0, 50), more: expected.length > 50, old: 0 });
      // On the default book: 11 exceptions among the 667 loans of 2024 observed for 12 months.
      if (seed === DEFAULT_CONFIG.seed && group === '2024') expect(fromDb.refs).toHaveLength(11);
    }
  });

  it("reads the newest policy's exceptions for the sample tickets, each once, as the engine books them", async () => {
    const version = newestPolicy().version;
    const exceptions = parseExceptionLoans(await read<ExceptionLoanRow>(exceptionLoansQuery(version)));
    const expected = loans
      .map((l) => l.origination)
      .filter((o) => o.policyVersion === version && o.exceptionRef !== null)
      .map((o) => ({ ref: o.exceptionRef, loanId: o.loanId, dti: o.dti, date: o.originationDate }))
      .sort((a, b) => String(a.ref).localeCompare(String(b.ref)));
    expect(exceptions.map((e) => ({ ref: e.exceptionRef, loanId: e.loanId, dti: e.dti, date: e.originationDate }))).toEqual(expected);
    expect(new Set(exceptions.map((e) => e.exceptionRef)).size).toBe(exceptions.length);
    if (seed === DEFAULT_CONFIG.seed) expect(exceptions).toHaveLength(339);
  });

  it('answers each read, run alone, in well under the 5-second limit', async () => {
    // The drill-down sends a level's grouped queries together, and this test's one connection runs
    // them in turn, so those timings include the wait. Each read is timed again here on its own.
    const steps = await drillDown(inGroup('2024'), inGroup('2023'), 12, asOf);
    const statements: Statement[] = [cohortCurveQuery(), policyMixQuery(cohortsFor('2024'), steps.at(-1)?.filter ?? {}, 12)];
    for (const filter of [{}, ...steps.map((s) => s.filter)]) {
      for (const dimension of DRILL_DIMENSIONS.filter((d) => !(d in filter))) {
        for (const group of ['2024', '2023']) statements.push(bucketQuery(cohortsFor(group), dimension, filter, 12));
      }
    }
    times.length = 0;
    for (const s of statements) await read(s);
    const worst = times.reduce((a, b) => (b.ms > a.ms ? b : a));
    const total = times.reduce((n, t) => n + t.ms, 0);
    console.log(`seed ${seed}: ${times.length} reads one at a time, slowest ${worst.ms.toFixed(0)} ms (${worst.query}…), ${total.toFixed(0)} ms in all`);
    expect(worst.ms).toBeLessThan(1_000);
  });
});
