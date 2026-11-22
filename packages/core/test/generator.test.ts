import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, POLICIES } from '../src/generator/config';
import { annuityPayment, generatePortfolio, policyFor, riskMultiplier, type GeneratedLoan } from '../src/generator/generator';
import { monthsBetween } from '../src/period';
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
      if (o.dti > cap + 0.005) expect(o.exceptionRef).toMatch(/^CRX-\d+$/);
    }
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
