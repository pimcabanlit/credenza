import { describe, expect, it } from 'vitest';
import { cdrAt, cdrCurve, observedMonths } from '../src/metrics/cdr';
import { isPerformingAt, observedPd12 } from '../src/metrics/pd';
import { exposureAtDefault, nplRatio, recoveryRate, rollRates } from '../src/metrics/portfolio';
import { month, summary } from './fixtures';

describe('cdrAt', () => {
  const asOf = '202312';
  const loans = [
    summary({ o: { loanId: 'L1', firstPaymentPeriod: '202302', originalPrincipal: 100_000 }, defaultLoanAge: 3 }),
    summary({ o: { loanId: 'L2', firstPaymentPeriod: '202302', originalPrincipal: 300_000 } }),
    summary({ o: { loanId: 'L3', firstPaymentPeriod: '202309', originalPrincipal: 100_000 }, defaultLoanAge: 2 }),
    summary({ o: { loanId: 'L4', firstPaymentPeriod: '202312', originalPrincipal: 50_000 } }),
  ];

  it('counts months observed including the first payment month', () => {
    expect(observedMonths(loans[0]!, asOf)).toBe(11);
    expect(observedMonths(loans[3]!, asOf)).toBe(1);
  });

  it('weights by original principal and leaves out loans too young to reach the month', () => {
    expect(cdrAt(loans, 2, asOf)?.cdr).toBeCloseTo(0.2);
    const at3 = cdrAt(loans, 3, asOf);
    expect(at3).toMatchObject({ loans: 3, exposure: 500_000, defaults: 2, defaultedExposure: 200_000 });
    expect(at3?.cdr).toBeCloseTo(0.4);
    expect(cdrAt(loans, 6, asOf)?.cdr).toBeCloseTo(0.25);
    expect(cdrAt(loans, 12, asOf)).toBeNull();
  });

  it('supports count weighting', () => {
    expect(cdrAt(loans, 3, asOf, 'count')?.cdr).toBeCloseTo(2 / 3);
  });

  it('builds a curve up to the longest history', () => {
    const curve = cdrCurve(loans, asOf);
    expect(curve).toHaveLength(11);
    expect(curve.map((p) => p.monthsOnBook)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

describe('observedPd12', () => {
  const loans = [
    summary({ o: { loanId: 'P1', firstPaymentPeriod: '202212' }, defaultPeriod: '202306' }),
    summary({ o: { loanId: 'P2', firstPaymentPeriod: '202212' }, defaultPeriod: '202212' }),
    summary({ o: { loanId: 'P3', firstPaymentPeriod: '202212' }, terminalPeriod: '202212', terminalCode: 'PREPAID' }),
    summary({ o: { loanId: 'P4', firstPaymentPeriod: '202302' } }),
    summary({ o: { loanId: 'P5', firstPaymentPeriod: '202212' }, defaultPeriod: '202401' }),
    summary({ o: { loanId: 'P6', firstPaymentPeriod: '202212', riskBand: 'A' } }),
    summary({ o: { loanId: 'P7', firstPaymentPeriod: '202212' }, defaultPeriod: '202402' }),
  ];

  it('only counts loans performing at the start', () => {
    expect(loans.map((l) => isPerformingAt(l, '202301'))).toEqual([true, false, false, false, true, true, true]);
  });

  it('counts defaults in the following 12 months, end month included', () => {
    const pd = observedPd12(loans, '202301', '202402');
    expect(pd.C).toEqual({ performing: 3, defaults: 2, pd: 2 / 3 });
    expect(pd.A).toEqual({ performing: 1, defaults: 0, pd: 0 });
  });

  it('refuses a window the data does not cover', () => {
    expect(() => observedPd12(loans, '202301', '202312')).toThrow(/needs 12 months/);
  });
});

describe('portfolio metrics', () => {
  it('nplRatio counts 90+ DPD and defaulted principal for the month', () => {
    const rows = [
      month({ loanId: 'a', period: '202303', currentPrincipal: 100 }),
      month({ loanId: 'b', period: '202303', currentPrincipal: 50, dpdBucket: 3, accountStatus: 'DFLT' }),
      month({ loanId: 'c', period: '202303', currentPrincipal: 30, dpdBucket: 2, accountStatus: 'ARRE' }),
      month({ loanId: 'd', period: '202304', currentPrincipal: 20, dpdBucket: 3, accountStatus: 'DFLT' }),
      month({ loanId: 'e', period: '202303', currentPrincipal: 0, accountStatus: 'RDMD' }),
    ];
    const r = nplRatio(rows, '202303');
    expect(r).toMatchObject({ outstandingPrincipal: 180, nonPerformingPrincipal: 50 });
    expect(r.nplRatio).toBeCloseTo(50 / 180);
    expect(nplRatio([], '202303').nplRatio).toBe(0);
  });

  const defaults = [
    summary({ o: { loanId: 'D1' }, defaultPeriod: '202306', ead: 1_000, recoveriesByMonth: [100, 50, 25, 999] }),
    summary({ o: { loanId: 'D2' }, defaultPeriod: '202311', ead: 1_000, recoveriesByMonth: [500] }),
    summary({ o: { loanId: 'D3' }, defaultPeriod: '202301', ead: 1_000, recoveriesByMonth: [] }),
    summary({ o: { loanId: 'N1' } }),
  ];

  it('recoveryRate uses only defaults with the full workout window observed', () => {
    const r = recoveryRate(defaults, 3, '202312');
    expect(r).toMatchObject({ defaults: 2, ead: 2_000, recovered: 175 });
    expect(r.recoveryRate).toBeCloseTo(0.0875);
    expect(r.lgd).toBeCloseTo(0.9125);
  });

  it('exposureAtDefault sums EAD of defaults in the window', () => {
    expect(exposureAtDefault(defaults, '202301', '202306')).toEqual({ defaults: 2, ead: 2_000 });
  });

  it('rollRates are balance-weighted and skip loans already out', () => {
    const previous = [
      month({ loanId: 'a', currentPrincipal: 100 }),
      month({ loanId: 'b', currentPrincipal: 100 }),
      month({ loanId: 'c', currentPrincipal: 50, dpdBucket: 1, accountStatus: 'ARRE' }),
      month({ loanId: 'd', currentPrincipal: 50, dpdBucket: 1, accountStatus: 'ARRE' }),
      month({ loanId: 'e', currentPrincipal: 40, dpdBucket: 2, accountStatus: 'ARRE' }),
      month({ loanId: 'f', currentPrincipal: 70, dpdBucket: 3, accountStatus: 'DFLT' }),
      month({ loanId: 'g', currentPrincipal: 100 }),
    ];
    const current = [
      month({ loanId: 'a', period: '202303' }),
      month({ loanId: 'b', period: '202303', dpdBucket: 1, accountStatus: 'ARRE' }),
      month({ loanId: 'c', period: '202303', dpdBucket: 3, accountStatus: 'DFLT' }),
      month({ loanId: 'd', period: '202303' }),
      month({ loanId: 'e', period: '202303', currentPrincipal: 0, accountStatus: 'RDMD', zeroBalanceCode: 'PREPAID' }),
      month({ loanId: 'f', period: '202303', dpdBucket: 3, accountStatus: 'DFLT' }),
    ];
    const { matrix, exposure } = rollRates(previous, current);
    expect(exposure).toEqual({ '0': 200, '1': 100, '2': 40 });
    expect(matrix['0']).toEqual({ '0': 0.5, '1': 0.5, '2': 0, default: 0, paidOff: 0 });
    expect(matrix['1']).toEqual({ '0': 0.5, '1': 0, '2': 0, default: 0.5, paidOff: 0 });
    expect(matrix['2']).toEqual({ '0': 0, '1': 0, '2': 0, default: 0, paidOff: 1 });
  });
});
