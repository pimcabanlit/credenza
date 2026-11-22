import { describe, expect, it } from 'vitest';
import { addMonths, cohortOf, comparePeriods, monthsBetween, period, periodOfDate, periodRange, yearOf } from '../src/period';
import { Rng } from '../src/rng';

describe('period', () => {
  it('adds months across year ends', () => {
    expect(addMonths('202311', 3)).toBe('202402');
    expect(addMonths('202401', -1)).toBe('202312');
    expect(period(2024, 4)).toBe('202404');
  });
  it('counts months between periods', () => {
    expect(monthsBetween('202302', '202402')).toBe(12);
    expect(monthsBetween('202402', '202302')).toBe(-12);
    expect(comparePeriods('202404', '202404')).toBe(0);
  });
  it('maps periods to quarters and years', () => {
    expect(cohortOf('202403')).toBe('2024Q1');
    expect(cohortOf('202404')).toBe('2024Q2');
    expect(cohortOf('202412')).toBe('2024Q4');
    expect(yearOf('202412')).toBe(2024);
    expect(periodOfDate('2024-07-09')).toBe('202407');
  });
  it('lists an inclusive range', () => {
    expect(periodRange('202311', '202402')).toEqual(['202311', '202312', '202401', '202402']);
  });
  it('rejects malformed periods', () => {
    expect(() => addMonths('202413', 1)).toThrow(/Invalid period/);
    expect(() => addMonths('2024-01', 1)).toThrow(/Invalid period/);
  });
});

describe('Rng', () => {
  it('is deterministic for a seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const xs = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(xs);
    expect(new Rng(43).next()).not.toBe(xs[0]);
  });
  it('stays in range', () => {
    const rng = new Rng(7);
    for (let i = 0; i < 1000; i++) {
      const u = rng.next();
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
      const n = rng.int(3, 5);
      expect([3, 4, 5]).toContain(n);
    }
  });
  it('picks weighted keys in proportion', () => {
    const rng = new Rng(1);
    let a = 0;
    for (let i = 0; i < 10_000; i++) if (rng.weighted({ a: 3, b: 1 }) === 'a') a += 1;
    expect(a / 10_000).toBeCloseTo(0.75, 1);
  });
});
