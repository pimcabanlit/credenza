// Save a finding (Phase 3, task 4): "Save as finding" runs the drill-down again on the server and
// stores the segment it ends on, once; the finding reads back as saved after the book is loaded again;
// and a finding whose segment the book loaded now doesn't have says so instead of failing, on the
// server and in the page's words. On the
// stand-in for Forge SQL in support/fake-book-db.ts; core's integration tests run the same statements
// on TiDB.

import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, drillDown as drillDownInMemory, cohortsFor, generatePortfolio, type LoanSummary } from '@credenza/core';
import { fakeBookDb } from './support/fake-book-db';

vi.mock('../src/setup/service', () => ({ isSetupReady: vi.fn(async () => false) }));
vi.mock('../src/db/forge-sql', () => ({ forgeSql: { read: vi.fn(), write: vi.fn() } }));

const { findingIdFor, getFinding, groupName, listFindings, readFinding, readFindings, runSaveFinding, saveFinding } = await import('../src/investigation/findings');
const { bookNote, comparisonWords, findingRows, findingTiles, saveAnswer, segmentWords } = await import('../src/frontend/findings-text');

const book = (over: Partial<typeof DEFAULT_CONFIG> = {}) => {
  const config = { ...DEFAULT_CONFIG, ...over };
  return { config, loans: [...generatePortfolio(config)].map((l) => l.summary) };
};
const main = book();
const inGroup = (loans: LoanSummary[], group: string) => {
  const cohorts = new Set(cohortsFor(group));
  return loans.filter((l) => cohorts.has(l.origination.cohort));
};

function setup(b = main, status = 'DONE') {
  const db = fakeBookDb(b.config, b.loans, status);
  const lines: string[] = [];
  let at = Date.parse('2026-11-30T07:50:12Z');
  const deps = { runner: db.runner, log: (l: string) => lines.push(l), now: () => 0, clock: () => new Date((at += 1000)) };
  return { db, lines, deps };
}

const PICKS = { target: '2024', baseline: '2023', monthsOnBook: 12 };

describe('saving a finding', () => {
  it("stores the drill-down's last segment with the engine's figures, the path in order, and no links yet", async () => {
    const { db, lines, deps } = setup();
    const saved = await runSaveFinding(PICKS, deps);
    if (saved.outcome !== 'SAVED') throw new Error(`expected SAVED, got ${saved.outcome}`);
    expect(saved.alreadySaved).toBe(false);

    const steps = await drillDownInMemory(inGroup(main.loans, '2024'), inGroup(main.loans, '2023'), 12, main.config.asOfPeriod);
    const last = steps.at(-1)!;
    const page = await readFinding({ findingId: saved.findingId }, db.runner);
    if (page.outcome !== 'FOUND') throw new Error(`expected FOUND, got ${page.outcome}`);
    expect(page.finding).toMatchObject({
      findingId: saved.findingId,
      target: '2024',
      baseline: '2023',
      targetCohorts: cohortsFor('2024'),
      baselineCohorts: cohortsFor('2023'),
      asOfPeriod: '202510',
      segment: steps.map((s) => ({ dimension: s.driver.dimension, segment: s.driver.segment })),
      metric: 'CDR',
      monthsOnBook: 12,
      createdAt: '2026-11-30 07:50:13',
    });
    // As `npm run summary` prints it: channel=WEBI > riskBand=C > incomeVerified=NVRF, 18.17% -> 27.75%.
    expect(page.finding.segment.map((s) => `${s.dimension}=${s.segment}`).join(' > ')).toBe('channel=WEBI > riskBand=C > incomeVerified=NVRF');
    expect(page.finding.baselineValue).toBeCloseTo(last.driver.baselineCdr, 6);
    expect(page.finding.currentValue).toBeCloseTo(last.driver.targetCdr, 6);
    expect(page.finding.baselineValue.toFixed(4)).toBe('0.1817');
    expect(page.finding.currentValue.toFixed(4)).toBe('0.2775');
    expect(page.finding.delta).toBeCloseTo(page.finding.currentValue - page.finding.baselineValue, 6);
    expect(db.findings.get(saved.findingId)).toMatchObject({ confluence_page_ids: '[]', jira_issue_keys: '[]' });
    expect(lines.at(-1)).toMatch(/^Finding .* saved: 2024 vs 2023 at 12 months, 3 steps$/);
  });

  it('keeps one finding when the same picks are saved again, with the time it was first saved', async () => {
    const { db, deps } = setup();
    const first = await runSaveFinding(PICKS, deps);
    const again = await runSaveFinding({ ...PICKS }, deps);
    expect(again).toEqual({ outcome: 'SAVED', findingId: first.outcome === 'SAVED' ? first.findingId : '', alreadySaved: true });
    expect(db.findings.size).toBe(1);
    expect([...db.findings.values()][0]!.created_at).toBe('2026-11-30 07:50:13');
  });

  it('takes only the picks from the page: figures sent along are ignored, and bad picks are refused', async () => {
    const { db, deps } = setup();
    const forged = await runSaveFinding({ ...PICKS, baselineCdr: 0.01, targetCdr: 0.99, segment: { riskBand: 'A' } }, deps);
    const honest = await runSaveFinding(PICKS, deps);
    // The same finding either way: the second save finds the first one.
    expect(forged).toMatchObject({ outcome: 'SAVED', alreadySaved: false });
    expect(honest).toEqual({ ...forged, alreadySaved: true });
    expect(db.findings.size).toBe(1);

    expect(await runSaveFinding({ target: '2024', baseline: '2024', monthsOnBook: 12 }, deps)).toEqual({ outcome: 'NOT_SAVED', reason: 'Pick two different cohorts.' });
    expect(await runSaveFinding({ target: "2024' OR 1=1", baseline: '2023', monthsOnBook: 12 }, deps)).toMatchObject({ outcome: 'NOT_SAVED' });
    expect(await runSaveFinding(null, deps)).toMatchObject({ outcome: 'NOT_SAVED' });
    expect(db.findings.size).toBe(1);
  });

  it('saves nothing when the drill-down has no segment to save, and says why', async () => {
    const { db, deps } = setup();
    expect(await runSaveFinding({ target: '2023', baseline: '2022', monthsOnBook: 12 }, deps)).toEqual({
      outcome: 'NOT_SAVED',
      reason: "Nothing to save: 2023's CDR is not above 2022's.",
    });
    expect(await runSaveFinding({ target: '2025', baseline: '2024', monthsOnBook: 12 }, deps)).toEqual({
      outcome: 'NOT_SAVED',
      reason: 'Nothing to save: 2025 has no loans observed for 12 months yet.',
    });
    expect(db.findings.size).toBe(0);
    expect(db.writes).toHaveLength(0);
  });

  it('saves nothing while no book is loaded, or before setup is done', async () => {
    const { db, deps } = setup(main, 'RUNNING');
    expect(await runSaveFinding(PICKS, deps)).toEqual({ outcome: 'NO_BOOK' });
    expect(db.writes).toHaveLength(0);
    expect(await saveFinding(PICKS)).toEqual({ outcome: 'NO_BOOK' });
    expect(await listFindings()).toEqual({ state: 'NO_SETUP' });
    expect(await getFinding({ findingId: 'x' })).toEqual({ outcome: 'NO_SETUP' });
  });
});

describe('reading a finding back', () => {
  it('shows the same figures after the book is loaded again, says it was loaded since, and counts the segment in it', async () => {
    const { db, deps } = setup();
    const saved = await runSaveFinding(PICKS, deps);
    if (saved.outcome !== 'SAVED') throw new Error('expected SAVED');
    const before = await readFinding({ findingId: saved.findingId }, db.runner);
    if (before.outcome !== 'FOUND') throw new Error('expected FOUND');
    // Saved after the load finished (05:05:18), so not loaded since.
    expect(before.book).toMatchObject({ state: 'LOADED', loadedAfterSaving: false });

    db.reload(main, '2026-11-30 09:12:40');
    const after = await readFinding({ findingId: saved.findingId }, db.runner);
    if (after.outcome !== 'FOUND') throw new Error('expected FOUND');
    expect(after.finding).toEqual(before.finding);
    expect(after.book).toEqual({ state: 'LOADED', asOfPeriod: '202510', loadedAfterSaving: true, targetLoans: expect.any(Number), baselineLoans: expect.any(Number) });
    if (after.book.state !== 'LOADED') throw new Error('expected LOADED');
    expect(after.book.targetLoans).toBeGreaterThan(500);
    expect(after.book.baselineLoans).toBeGreaterThan(100);
  });

  it('says so when the book loaded now has none of the segment, and still shows the figures as saved', async () => {
    const { db, deps } = setup();
    const saved = await runSaveFinding(PICKS, deps);
    if (saved.outcome !== 'SAVED') throw new Error('expected SAVED');
    // A book of 2022 and 2023 only: 2024's loans are gone, 2023's are still there.
    db.reload(book({ lastOriginationPeriod: '202312', asOfPeriod: '202412' }), '2026-11-30 09:12:40');
    const page = await readFinding({ findingId: saved.findingId }, db.runner);
    if (page.outcome !== 'FOUND') throw new Error('expected FOUND');
    expect(page.finding.currentValue.toFixed(4)).toBe('0.2775');
    expect(page.book).toMatchObject({ state: 'LOADED', asOfPeriod: '202412', loadedAfterSaving: true, targetLoans: 0 });
    if (page.book.state !== 'LOADED') throw new Error('expected LOADED');
    expect(page.book.baselineLoans).toBeGreaterThan(0);
  }, 30_000);

  it("doesn't check the segment while a load runs, and says when there is no finding by that id", async () => {
    const { db, deps } = setup();
    const saved = await runSaveFinding(PICKS, deps);
    if (saved.outcome !== 'SAVED') throw new Error('expected SAVED');
    db.reload(main, '2026-11-30 09:12:40', 'RUNNING');
    expect(await readFinding({ findingId: saved.findingId }, db.runner)).toMatchObject({ outcome: 'FOUND', book: { state: 'NOT_READY', status: 'RUNNING' } });
    expect(await readFinding({ findingId: '00000000-0000-8000-8000-000000000000' }, db.runner)).toEqual({ outcome: 'NOT_FOUND' });
    const reads = db.reads.length;
    expect(await readFinding({ findingId: "x' OR '1'='1" }, db.runner)).toEqual({ outcome: 'NOT_FOUND' });
    expect(await readFinding(undefined, db.runner)).toEqual({ outcome: 'NOT_FOUND' });
    expect(db.reads.length).toBe(reads);
  });

  it('lists the findings newest first', async () => {
    const { db, deps } = setup();
    const a = await runSaveFinding(PICKS, deps);
    const b = await runSaveFinding({ target: '2024', baseline: '2023', monthsOnBook: 9 }, deps);
    const list = await readFindings(db.runner);
    if (list.state !== 'READY' || a.outcome !== 'SAVED' || b.outcome !== 'SAVED') throw new Error('expected two saved findings');
    expect(list.findings.map((f) => [f.findingId, f.monthsOnBook])).toEqual([
      [b.findingId, 9],
      [a.findingId, 12],
    ]);
    expect(list.more).toBe(false);
  });
});

describe("a finding's id and group names", () => {
  it('is a version 8 UUID from the finding, the same for the same finding', () => {
    const input = {
      targetCohorts: cohortsFor('2024'),
      baselineCohorts: cohortsFor('2023'),
      asOfPeriod: '202510',
      segment: { channel: 'WEBI' },
      metric: 'CDR' as const,
      monthsOnBook: 12,
      baseline: 0.06,
      current: 0.09,
    };
    const id = findingIdFor(input);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(findingIdFor({ ...input })).toBe(id);
    expect(findingIdFor({ ...input, current: 0.091 })).not.toBe(id);
  });

  it('names a year by its year, a quarter by itself, and anything else by its quarters', () => {
    expect(groupName(cohortsFor('2024'))).toBe('2024');
    expect(groupName(['2024Q2'])).toBe('2024Q2');
    expect(groupName(['2024Q1', '2024Q2'])).toBe('2024Q1, 2024Q2');
  });
});

describe('the Findings section in words', () => {
  const f = {
    findingId: '0f3c2a1b-9d8e-8c7b-a6f5-e4d3c2b1a090',
    target: '2024',
    baseline: '2023',
    targetCohorts: cohortsFor('2024'),
    baselineCohorts: cohortsFor('2023'),
    asOfPeriod: '202510',
    segment: [
      { dimension: 'channel', segment: 'WEBI' },
      { dimension: 'riskBand', segment: 'C' },
      { dimension: 'incomeVerified', segment: 'NVRF' },
    ],
    metric: 'CDR',
    monthsOnBook: 12,
    baselineValue: 0.181701,
    currentValue: 0.27751,
    delta: 0.095809,
    createdAt: '2026-11-30 07:50:12',
  };
  const loaded = { state: 'LOADED' as const, asOfPeriod: '202510', loadedAfterSaving: false, targetLoans: 858, baselineLoans: 169 };

  it('names a finding by its segment and its cohorts, with the figures as saved', () => {
    expect(segmentWords(f.segment)).toBe('Channel: Web, Risk band: C, Income: Not verified');
    expect(segmentWords([])).toBe('All loans');
    expect(comparisonWords(f)).toBe('2024 against 2023, at 12 months');
    expect(findingTiles(f).map((t) => [t.label, t.value])).toEqual([
      ['2023, CDR at 12 months', '18.17%'],
      ['2024, CDR at 12 months', '27.75%'],
      ['Change', '+9.58 points'],
    ]);
    expect(findingRows([f], 'Asia/Manila')).toEqual([
      { findingId: f.findingId, segment: 'Channel: Web, Risk band: C, Income: Not verified', cohorts: '2024 against 2023, at 12 months', values: '18.17% to 27.75%', change: '+9.58 points', saved: 'Nov 30, 2026, 3:50 PM' },
    ]);
  });

  it("says what the book loaded now holds of the segment, and warns only when a group has none", () => {
    expect(bookNote(f, loaded)).toEqual({ lines: ['In the book loaded now, this segment has 858 loans of 2024 and 169 of 2023 observed for 12 months.'] });
    const again = bookNote(f, { ...loaded, loadedAfterSaving: true });
    expect(again.warning).toBeUndefined();
    expect(again.lines[0]).toBe('The book was loaded again after this finding was saved, with data to October 2025. The figures here are as saved, from the book loaded then.');
    const gone = bookNote(f, { ...loaded, asOfPeriod: '202412', loadedAfterSaving: true, targetLoans: 0 });
    expect(gone.warning).toEqual({
      title: 'This segment is not in the book loaded now',
      text: 'The book loaded now has no loans of 2024 in this segment observed for 12 months. The figures here are as saved, from the book loaded then.',
    });
    expect(gone.lines).toEqual(['The book was loaded again after this finding was saved, with data to December 2024.']);
    expect(bookNote(f, { state: 'NONE' }).lines[0]).toMatch(/^No book is loaded now\./);
    expect(bookNote(f, { state: 'NOT_READY', status: 'RUNNING' }).lines[0]).toMatch(/^The book is loading now/);
  });

  it('says why nothing was saved, and nothing when the finding opens', () => {
    expect(saveAnswer({ outcome: 'SAVED', findingId: f.findingId, alreadySaved: true })).toBeNull();
    expect(saveAnswer({ outcome: 'NOT_SAVED', reason: 'Pick two different cohorts.' })).toBe('Pick two different cohorts.');
    expect(saveAnswer({ outcome: 'NO_BOOK' })).toBe('A finding can be saved once the book is loaded.');
  });
});
