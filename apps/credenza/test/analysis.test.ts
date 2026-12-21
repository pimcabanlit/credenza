// An investigation's Analysis (Phase 5, task 2) on support/fake-book-db.ts: the drill-down for the finding's
// own cohorts and month on book, run again on the book loaded now. On the book it was saved from it ends
// where the finding was saved, with the same figures; on another book it says it no longer does; only the
// id is taken from the request, and nothing is written.
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, generatePortfolio, parseFinding } from '@credenza/core';
import { fakeBookDb } from './support/fake-book-db';

vi.mock('../src/setup/service', () => ({ isSetupReady: vi.fn(async () => false) }));
vi.mock('../src/db/forge-sql', () => ({ forgeSql: { read: vi.fn(), write: vi.fn() } }));

const { runAnalysis, getAnalysis, endsAsSaved } = await import('../src/investigation/analysis');
const { readCurves } = await import('../src/investigation/curves');
const { runDrillDown } = await import('../src/investigation/drilldown');
const { runSaveFinding } = await import('../src/investigation/findings');
const { analysisNote } = await import('../src/frontend/workspace-text');

const book = (over: Partial<typeof DEFAULT_CONFIG> = {}) => {
  const config = { ...DEFAULT_CONFIG, ...over };
  return { config, loans: [...generatePortfolio(config)].map((l) => l.summary) };
};
const main = book();
const PICKS = { target: '2024', baseline: '2023', monthsOnBook: 12 };

async function setup() {
  const db = fakeBookDb(main.config, main.loans);
  const deps = { runner: db.runner, log: () => undefined, now: () => 0, clock: () => new Date('2026-11-30T07:50:12Z') };
  const saved = await runSaveFinding(PICKS, deps, 'user-1');
  if (saved.outcome !== 'SAVED') throw new Error(`expected SAVED, got ${saved.outcome}`);
  return { db, deps, findingId: saved.findingId };
}

describe("an investigation's analysis", () => {
  it("runs the drill-down for the finding's own cohorts and month, and ends where it was saved", { timeout: 30_000 }, async () => {
    const { db, deps, findingId } = await setup();
    const writes = db.writes.length;
    const view = await runAnalysis({ findingId }, deps);
    if (view.outcome !== 'READY') throw new Error(`expected READY, got ${view.outcome}`);
    expect(view.request).toEqual(PICKS);
    expect(view.drill).toEqual(await runDrillDown(PICKS, deps));
    // The curves are read with the run, so the chart and the steps are one book's.
    expect(view.curves).toEqual(await readCurves(db.runner));
    expect(view.curves.state).toBe('READY');
    expect(view.asSaved).toBe(true);
    expect(analysisNote(view)).toEqual({ warning: false, text: 'Run again on the book loaded now, the drill-down ends on the segment this investigation was saved with, with the same figures.' });
    // Reads only.
    expect(db.writes.length).toBe(writes);
  });

  it('takes only the id from the request: other picks sent with it are ignored', async () => {
    const { deps, findingId } = await setup();
    const view = await runAnalysis({ findingId, target: '2025', baseline: '2022', monthsOnBook: 6 }, deps);
    expect(view).toMatchObject({ outcome: 'READY', request: PICKS });
  });

  it('says so when the book loaded now no longer ends there, or is not loaded', async () => {
    const { db, deps, findingId } = await setup();
    const view = await runAnalysis({ findingId }, deps);
    if (view.outcome !== 'READY' || view.drill.outcome !== 'FOUND') throw new Error('expected a path');
    const [row] = db.findings.values();
    const finding = parseFinding(row!);
    // Another path, a shorter one, or other figures: none of them is the finding as saved.
    const steps = view.drill.steps;
    expect(endsAsSaved(finding, view.drill)).toBe(true);
    expect(endsAsSaved(finding, { ...view.drill, steps: steps.slice(0, -1) })).toBe(false);
    expect(endsAsSaved(finding, { ...view.drill, steps: steps.map((s, i) => (i === 0 ? { ...s, segment: 'BRCH' } : s)) })).toBe(false);
    expect(endsAsSaved(finding, { ...view.drill, steps: steps.map((s, i) => (i === steps.length - 1 ? { ...s, targetCdr: s.targetCdr + 0.01 } : s)) })).toBe(false);
    expect(endsAsSaved(finding, { outcome: 'SPREAD', headline: view.drill.headline, thresholds: view.drill.thresholds })).toBe(false);

    expect(analysisNote({ ...view, asSaved: false })).toEqual({ warning: true, text: 'On the book loaded now the drill-down ends on another segment, or with other figures. The figures on Summary are as saved.' });
    expect(analysisNote({ ...view, asSaved: false, drill: { outcome: 'NO_RISE', headline: view.drill.headline } }).text).toMatch(/^On the book loaded now the drill-down no longer finds this segment\./);

    // The same finding, with no book loaded now.
    const unloaded = fakeBookDb(main.config, main.loans, 'RUNNING');
    for (const [id, r] of db.findings) unloaded.findings.set(id, r);
    const later = await runAnalysis({ findingId }, { ...deps, runner: unloaded.runner });
    if (later.outcome !== 'READY') throw new Error(`expected READY, got ${later.outcome}`);
    expect(later.drill).toEqual({ outcome: 'NO_BOOK' });
    expect(later.curves).toEqual({ state: 'NO_BOOK' });
    expect(later.asSaved).toBe(false);
    expect(analysisNote(later)).toEqual({ warning: false, text: "The book isn't loaded now, so the drill-down can't be run again. The figures on Summary are as saved." });
  });

  it('answers nothing for an id that is not one, an unknown one, or before setup', async () => {
    const { deps } = await setup();
    for (const payload of [undefined, {}, { findingId: "x' OR '1'='1" }, { findingId: '00000000-0000-8000-8000-000000000000' }]) {
      expect(await runAnalysis(payload, deps)).toEqual({ outcome: 'NOT_FOUND' });
    }
    expect(await getAnalysis({ findingId: '00000000-0000-8000-8000-000000000000' })).toEqual({ outcome: 'NO_SETUP' });
  });
});
