// The stored tables against the metrics they replace: the monthly and event rows are no longer
// stored, so each metric must still come out of the smaller tables exactly as it does from the
// monthly tape in memory.

import { describe, expect, it } from 'vitest';
import { buildCohortAggregates } from '../src/analysis/aggregates';
import { DEFAULT_CONFIG } from '../src/generator/config';
import { generatePortfolio } from '../src/generator/generator';
import { observedPd12 } from '../src/metrics/pd';
import { emptyRollFlows, nplRatio, recoveryRate, rollMatrix, rollRates, type RollFrom } from '../src/metrics/portfolio';
import { addMonths, comparePeriods } from '../src/period';
import {
  AGGREGATE_COLUMNS,
  aggregateRow,
  ORIGINATION_COLUMNS,
  originationRow,
  OUTCOME_COLUMNS,
  outcomeRow,
  PORTFOLIO_COLUMNS,
  portfolioMonths,
  portfolioRow,
  ROLL_COLUMNS,
  rollMonths,
  rollRows,
} from '../src/sql/rows';
import type { LoanPerformanceMonth } from '../src/types';

const asOf = DEFAULT_CONFIG.asOfPeriod;
const loans = [...generatePortfolio({ ...DEFAULT_CONFIG, loansPerMonth: 200 })];
const summaries = loans.map((l) => l.summary);
const rowsByPeriod = new Map<string, LoanPerformanceMonth[]>();
for (const l of loans) {
  for (const m of l.months) {
    const list = rowsByPeriod.get(m.period) ?? [];
    list.push(m);
    rowsByPeriod.set(m.period, list);
  }
}
const periods = [...rowsByPeriod.keys()].sort();
const months = portfolioMonths(loans);
const rolls = rollMonths(loans);
const outcomes = summaries.map((s) => outcomeRow(s, asOf));
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

describe('row builders', () => {
  it('write exactly their table columns, in order', () => {
    expect(Object.keys(originationRow(loans[0]!.origination))).toEqual([...ORIGINATION_COLUMNS]);
    expect(Object.keys(outcomes[0]!)).toEqual([...OUTCOME_COLUMNS]);
    expect(Object.keys(aggregateRow(buildCohortAggregates(summaries.slice(0, 10), asOf)[0]!))).toEqual([...AGGREGATE_COLUMNS]);
    expect(Object.keys(portfolioRow(months[0]!))).toEqual([...PORTFOLIO_COLUMNS]);
    expect(Object.keys(rollRows(rolls[0]!)[0]!)).toEqual([...ROLL_COLUMNS]);
  });

  it('store the DTI band the drill-down groups by', () => {
    const o = loans[0]!.origination;
    expect(originationRow({ ...o, dti: 0.45 }).dti_band).toBe('40-50%');
  });
});

describe('portfolio_month_agg', () => {
  it('gives the NPL ratio of every month', () => {
    for (const p of periods) {
      const expected = nplRatio(rowsByPeriod.get(p)!, p);
      const month = months.filter((m) => m.period === p);
      expect(sum(month.map((m) => m.outstandingPrincipal))).toBeCloseTo(expected.outstandingPrincipal, 4);
      expect(sum(month.map((m) => m.nonPerformingPrincipal))).toBeCloseTo(expected.nonPerformingPrincipal, 4);
    }
  });

  it('counts each default once, in its default month, with its EAD', () => {
    for (const m of months) {
      const defaulted = summaries.filter((s) => s.origination.cohort === m.cohort && s.defaultPeriod === m.period);
      expect(m.newDefaults).toBe(defaulted.length);
      expect(m.newDefaultEad).toBeCloseTo(sum(defaulted.map((s) => s.ead)), 4);
    }
  });

  it('keeps every recovered peso', () => {
    expect(sum(months.map((m) => m.recovered))).toBeCloseTo(sum(summaries.flatMap((s) => s.recoveriesByMonth)), 2);
  });

  it('has one row per cohort and month, oldest first', () => {
    const keys = months.map((m) => `${m.cohort}|${m.period}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual([...keys].sort());
  });
});

describe('roll_rate_agg', () => {
  it('gives the roll rates of every pair of months', () => {
    for (const p of periods.slice(1)) {
      const expected = rollRates(rowsByPeriod.get(addMonths(p, -1))!, rowsByPeriod.get(p)!);
      const acc = emptyRollFlows();
      for (const row of rolls.filter((r) => r.period === p).flatMap(rollRows)) {
        const from = String(row.from_bucket) as RollFrom;
        acc.exposure[from] += Number(row.exposure);
        acc.flows[from]['0'] += Number(row.to_current);
        acc.flows[from]['1'] += Number(row.to_dpd30);
        acc.flows[from]['2'] += Number(row.to_dpd60);
        acc.flows[from].default += Number(row.to_default);
        acc.flows[from].paidOff += Number(row.to_paid_off);
      }
      const stored = rollMatrix(acc);
      for (const from of ['0', '1', '2'] as const) {
        expect(stored.exposure[from]).toBeCloseTo(expected.exposure[from], 2);
        for (const to of ['0', '1', '2', 'default', 'paidOff'] as const) {
          expect(stored.matrix[from][to]).toBeCloseTo(expected.matrix[from][to], 8);
        }
      }
    }
  });

  it('accounts for every starting peso', () => {
    for (const row of rolls.flatMap(rollRows)) {
      const out = Number(row.to_current) + Number(row.to_dpd30) + Number(row.to_dpd60) + Number(row.to_default) + Number(row.to_paid_off);
      expect(out).toBeCloseTo(Number(row.exposure), 1);
      expect([0, 1, 2]).toContain(row.from_bucket);
    }
  });
});

describe('loan_outcome', () => {
  it('gives the 12-month recovery rate', () => {
    const expected = recoveryRate(summaries, 12, asOf);
    const complete = outcomes.filter((r) => r.recovery_window_complete === 1);
    expect(complete).toHaveLength(expected.defaults);
    expect(sum(complete.map((r) => Number(r.ead)))).toBeCloseTo(expected.ead, 2);
    expect(sum(complete.map((r) => Number(r.recovered_12m)))).toBeCloseTo(expected.recovered, 2);
  });

  it('holds what observed PD12 needs', () => {
    const at = '202401';
    const expected = observedPd12(summaries, at, asOf);
    const end = addMonths(at, 12);
    const cells: Record<string, { performing: number; defaults: number }> = {};
    loans.forEach((l, i) => {
      const o = originationRow(l.origination);
      const r = outcomes[i]!;
      const before = (p: unknown, q: string): boolean => p !== null && comparePeriods(String(p), q) < 0;
      const performing =
        comparePeriods(String(o.first_payment_period), at) <= 0 &&
        !(r.default_period !== null && comparePeriods(String(r.default_period), at) <= 0) &&
        !before(r.terminal_period, at);
      if (!performing) return;
      const cell = (cells[String(o.risk_band)] ??= { performing: 0, defaults: 0 });
      cell.performing += 1;
      const d = r.default_period;
      if (d !== null && comparePeriods(String(d), at) > 0 && comparePeriods(String(d), end) <= 0) cell.defaults += 1;
    });
    for (const [band, cell] of Object.entries(expected)) {
      expect(cells[band]).toEqual({ performing: cell.performing, defaults: cell.defaults });
    }
  });

  it('counts months observed the way the CDR does', () => {
    loans.forEach((l, i) => {
      expect(outcomes[i]!.observed_months).toBeGreaterThanOrEqual(l.months.length);
      expect(outcomes[i]!.default_loan_age).toBe(l.summary.defaultLoanAge);
    });
  });
});
