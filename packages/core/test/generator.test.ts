import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, POLICIES } from '../src/generator/config';
import {
  annuityPayment,
  cohortMonths,
  cohortsOf,
  exceptionRefFor,
  generateOriginationMonth,
  generatePortfolio,
  monthSeed,
  policyFor,
  riskMultiplier,
  type GeneratedLoan,
} from '../src/generator/generator';
import { monthsBetween, periodRange } from '../src/period';
import { Rng } from '../src/rng';
import { origination } from './fixtures';

const small = { ...DEFAULT_CONFIG, loansPerMonth: 150 };
const loans: GeneratedLoan[] = [...generatePortfolio(small)];

describe('annuityPayment', () => {
  it('pays off the principal over the term', () => {
    const r = 0.24 / 12;
    const pmt = annuityPayment(100_000, r, 12);
    let balance = 100_000;
    for (let i = 0; i < 12; i++) balance = balance * (1 + r) - pmt;
    expect(balance).toBeCloseTo(0, 6);
    expect(annuityPayment(1_200, 0, 12)).toBe(100);
    expect(annuityPayment(0, r, 12)).toBe(0);
  });
});

describe('policyFor and riskMultiplier', () => {
  it('switches to UL-v3 in April 2024', () => {
    expect(policyFor('202403').version).toBe('UL-v2');
    expect(policyFor('202404').version).toBe('UL-v3');
    expect(POLICIES.map((p) => p.version)).toEqual(['UL-v2', 'UL-v3']);
  });
  it('only relaxes band C web applications', () => {
    const v3 = policyFor('202404');
    expect(v3.dtiCap('C', 'WEBI')).toBe(0.5);
    expect(v3.dtiCap('C', 'BRCH')).toBe(0.4);
    expect(v3.dtiCap('D', 'WEBI')).toBe(0.35);
  });
  it('raises risk with DTI above 40% and with unverified income', () => {
    expect(riskMultiplier(origination({ dti: 0.3 }))).toBe(1);
    expect(riskMultiplier(origination({ dti: 0.5 }))).toBeGreaterThan(1);
    expect(riskMultiplier(origination({ incomeVerified: 'NVRF' }))).toBeGreaterThan(1);
  });
});

describe('generatePortfolio', () => {
  it('is deterministic for a seed', () => {
    const again = [...generatePortfolio({ ...small, loansPerMonth: 5 })];
    const first = loans.slice(0, 5);
    expect(again.slice(0, 5).map((l) => l.summary)).toEqual(first.map((l) => l.summary));
  });

  it('creates the configured number of loans with unique ids', () => {
    const months = monthsBetween(small.firstOriginationPeriod, small.lastOriginationPeriod) + 1;
    expect(loans).toHaveLength(months * small.loansPerMonth);
    expect(new Set(loans.map((l) => l.origination.loanId)).size).toBe(loans.length);
  });

  it('keeps monthly rows consistent', () => {
    for (const { origination: o, months } of loans) {
      expect(months[0]?.period).toBe(o.firstPaymentPeriod);
      let defaulted = false;
      months.forEach((row, i) => {
        expect(row.loanAge).toBe(i + 1);
        expect(row.currentPrincipal).toBeGreaterThanOrEqual(0);
        expect(row.currentPrincipal).toBeLessThanOrEqual(o.originalPrincipal + 0.01);
        expect(monthsBetween(row.period, small.asOfPeriod)).toBeGreaterThanOrEqual(0);
        if (defaulted) expect(row.accountStatus).toBe('DFLT');
        if (row.accountStatus === 'DFLT') {
          defaulted = true;
          expect(row.defaultReason).not.toBeNull();
          expect(row.dpdBucket).toBe(3);
        }
        if (row.zeroBalanceCode) {
          expect(i).toBe(months.length - 1);
          expect(row.currentPrincipal).toBe(0);
        }
      });
    }
  });

  it('respects the DTI cap except for documented exceptions', () => {
    for (const { origination: o } of loans) {
      const cap = policyFor(o.originationDate.slice(0, 4) + o.originationDate.slice(5, 7)).dtiCap(o.riskBand, o.channel);
      if (o.dti > cap + 0.005) expect(o.exceptionRef).toMatch(/^CRX-\d{2}Q[1-4]-\d{7}$/);
    }
  });

  it('numbers each exception after its loan, so no two loans share one', () => {
    const refs = loans.flatMap(({ origination: o }) => (o.exceptionRef ? [o.exceptionRef] : []));
    expect(refs.length).toBeGreaterThan(0);
    expect(new Set(refs).size).toBe(refs.length);
    for (const { origination: o } of loans) if (o.exceptionRef) expect(o.exceptionRef).toBe(exceptionRefFor(o.loanId));
    expect(exceptionRefFor('C24Q20000153')).toBe('CRX-24Q2-0000153');
  });

  it('derives at most one default per loan and matches the summary', () => {
    for (const { events, summary, origination: o } of loans) {
      expect(events[0]?.eventType).toBe('ORIGINATED');
      const defaults = events.filter((e) => e.eventType === 'DEFAULTED');
      expect(defaults.length).toBeLessThanOrEqual(1);
      expect(defaults[0]?.period ?? null).toBe(summary.defaultPeriod);
      if (summary.defaultPeriod) expect(summary.ead).toBeGreaterThan(0);
      expect(summary.origination).toBe(o);
    }
  });

  it('produces every lifecycle outcome', () => {
    const types = new Set(loans.flatMap((l) => l.events.map((e) => e.eventType)));
    for (const t of ['BECAME_DELINQUENT', 'ROLLED', 'CURED', 'RESTRUCTURED', 'DEFAULTED', 'PREPAID', 'MATURED', 'CHARGED_OFF', 'RECOVERY_RECEIVED', 'DEBT_SOLD']) {
      expect(types).toContain(t);
    }
  });
});

describe('per-month random streams', () => {
  const months = periodRange(DEFAULT_CONFIG.firstOriginationPeriod, DEFAULT_CONFIG.lastOriginationPeriod);
  const book = [...generatePortfolio()];

  it('gives the same loans for a month generated alone as in the whole book, in any order', () => {
    const byMonth = new Map<string, GeneratedLoan[]>();
    for (const loan of book) {
      const p = loan.origination.originationDate.slice(0, 4) + loan.origination.originationDate.slice(5, 7);
      const list = byMonth.get(p) ?? [];
      list.push(loan);
      byMonth.set(p, list);
    }
    expect([...byMonth.keys()]).toEqual(months);
    for (const p of [...months].reverse()) {
      expect([...generateOriginationMonth(DEFAULT_CONFIG, p)]).toEqual(byMonth.get(p));
    }
  });

  it('numbers loans in one sequence across months', () => {
    const seqs = book.map((l) => Number(l.origination.loanId.slice(-7)));
    expect(seqs).toEqual(Array.from({ length: book.length }, (_, i) => i + 1));
    expect(new Set(book.map((l) => l.origination.loanId)).size).toBe(book.length);
  });

  it('refuses a month outside the window and books nothing from the cut-off on', () => {
    expect(() => [...generateOriginationMonth(DEFAULT_CONFIG, '202112')]).toThrow(/outside/);
    expect(() => [...generateOriginationMonth(DEFAULT_CONFIG, '202510')]).toThrow(/outside/);
    expect([...generateOriginationMonth({ ...DEFAULT_CONFIG, asOfPeriod: '202509' }, '202509')]).toEqual([]);
  });

  it('lists the cohort quarters and their months', () => {
    const cohorts = cohortsOf(DEFAULT_CONFIG);
    expect(cohorts).toHaveLength(15);
    expect(cohorts[0]).toBe('2022Q1');
    expect(cohorts.at(-1)).toBe('2025Q3');
    expect(cohortMonths(DEFAULT_CONFIG, '2024Q2')).toEqual(['202404', '202405', '202406']);
    expect(cohortMonths(DEFAULT_CONFIG, '2025Q4')).toEqual([]);
    expect(cohorts.flatMap((c) => cohortMonths(DEFAULT_CONFIG, c))).toEqual(months);
  });

  describe('no two months share random draws', () => {
    // Rng (mulberry32) steps its state by a fixed odd constant on every draw, so its states run
    // round one cycle of 2^32. A stream that starts at state s and makes n draws covers positions
    // pos(s) .. pos(s) + n - 1 of that cycle, where pos(s) = s × C^-1 mod 2^32. Two months would
    // share draws if one month's span reached the start of another's.
    const C = 0x6d2b79f5n;
    const M = 1n << 32n;
    let inverse = 1n;
    for (let i = 0; i < 5; i++) inverse = (inverse * (2n - C * inverse)) % M;
    inverse = (inverse + M) % M;
    const position = (state: number): bigint => (BigInt(state) * inverse) % M;

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('steps the state by that constant, as the check assumes', () => {
      expect((C * inverse) % M).toBe(1n);
      const a = new Rng(12345);
      for (let i = 0; i < 1000; i++) a.next();
      expect(a.next()).toBe(new Rng(Number((12345n + 1000n * C) % M)).next());
    });

    it.each([DEFAULT_CONFIG.seed, 1, 2])('seed %i', (seed) => {
      const config = { ...DEFAULT_CONFIG, seed };
      const next = Rng.prototype.next;
      let draws = 0;
      vi.spyOn(Rng.prototype, 'next').mockImplementation(function (this: Rng) {
        draws += 1;
        return next.call(this);
      });
      const streams = months.map((p, i) => {
        draws = 0;
        for (const loan of generateOriginationMonth(config, p)) void loan;
        return { start: position(monthSeed(seed, i)), draws: BigInt(draws) };
      });
      for (const a of streams) {
        expect(a.draws).toBeGreaterThan(0n);
        for (const b of streams) {
          if (a === b) continue;
          const gap = (b.start - a.start + M) % M;
          expect(gap).toBeGreaterThanOrEqual(a.draws);
        }
      }
    });
  });
});
