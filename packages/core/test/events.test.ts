import { describe, expect, it } from 'vitest';
import { deriveEvents } from '../src/generator/events';
import { summarizeLoan } from '../src/generator/summary';
import { month, origination } from './fixtures';

const o = origination();

describe('deriveEvents', () => {
  it('derives delinquency, roll, cure and payoff from month-to-month changes', () => {
    const rows = [
      month({ period: '202302', loanAge: 1 }),
      month({ period: '202303', loanAge: 2, dpdBucket: 1, daysPastDue: 35, accountStatus: 'ARRE', arrearsBalance: 9_456, amountPaid: 0 }),
      month({ period: '202304', loanAge: 3, dpdBucket: 2, daysPastDue: 64, accountStatus: 'ARRE', arrearsBalance: 18_912, amountPaid: 0 }),
      month({ period: '202305', loanAge: 4, amountPaid: 28_368 }),
      month({ period: '202306', loanAge: 5, currentPrincipal: 0, accountStatus: 'RDMD', zeroBalanceCode: 'PREPAID', amountPaid: 60_000, removalPrincipal: 59_000 }),
    ];
    const types = deriveEvents(o, rows).map((e) => `${e.period}:${e.eventType}`);
    expect(types).toEqual([
      '202301:ORIGINATED',
      '202303:BECAME_DELINQUENT',
      '202304:ROLLED',
      '202305:CURED',
      '202306:PREPAID',
    ]);
  });

  it('derives default, recoveries, debt sale and keeps the default reason', () => {
    const rows = [
      month({ period: '202302', loanAge: 1 }),
      month({ period: '202303', loanAge: 2, dpdBucket: 3, accountStatus: 'DFLT', defaultReason: 'UPXX', currentPrincipal: 90_000 }),
      month({ period: '202304', loanAge: 3, dpdBucket: 3, accountStatus: 'DFLT', defaultReason: 'UPXX', currentPrincipal: 85_000, recoveredAmount: 5_000 }),
      month({ period: '202305', loanAge: 4, dpdBucket: 3, accountStatus: 'DFLT', defaultReason: 'UPXX', currentPrincipal: 0, zeroBalanceCode: 'SOLD', saleProceeds: 10_000, removalPrincipal: 85_000 }),
    ];
    const events = deriveEvents(o, rows);
    expect(events.map((e) => e.eventType)).toEqual(['ORIGINATED', 'DEFAULTED', 'RECOVERY_RECEIVED', 'DEBT_SOLD']);
    expect(events[1]).toMatchObject({ amount: 90_000, defaultReason: 'UPXX' });
    expect(events[3]).toMatchObject({ amount: 10_000, defaultReason: null });

    const s = summarizeLoan(o, rows);
    expect(s).toMatchObject({ defaultPeriod: '202303', defaultLoanAge: 2, ead: 90_000, terminalCode: 'SOLD', terminalPeriod: '202305' });
    expect(s.recoveriesByMonth).toEqual([5_000, 10_000]);
  });

  it('emits RESTRUCTURED once, then tracks arrears on the restructured loan', () => {
    const rows = [
      month({ period: '202302', loanAge: 1, dpdBucket: 1, accountStatus: 'ARRE', amountPaid: 0 }),
      month({ period: '202303', loanAge: 2, accountStatus: 'RNAR' }),
      month({ period: '202304', loanAge: 3, accountStatus: 'RNAR' }),
      month({ period: '202305', loanAge: 4, dpdBucket: 1, accountStatus: 'RARR', amountPaid: 0 }),
    ];
    expect(deriveEvents(o, rows).map((e) => e.eventType)).toEqual([
      'ORIGINATED',
      'BECAME_DELINQUENT',
      'RESTRUCTURED',
      'BECAME_DELINQUENT',
    ]);
  });
});
