import { periodOfDate } from '../period';
import type { DpdBucket, LoanEvent, LoanOrigination, LoanPerformanceMonth } from '../types';

/**
 * Derive lifecycle events from consecutive monthly rows. Events are never
 * entered by hand: they are whatever changed between one month and the next.
 */
export function deriveEvents(origination: LoanOrigination, months: readonly LoanPerformanceMonth[]): LoanEvent[] {
  const events: LoanEvent[] = [
    {
      loanId: origination.loanId,
      period: periodOfDate(origination.originationDate),
      eventType: 'ORIGINATED',
      amount: origination.originalPrincipal,
      defaultReason: null,
    },
  ];
  const push = (row: LoanPerformanceMonth, eventType: LoanEvent['eventType'], amount: number): void => {
    events.push({
      loanId: row.loanId,
      period: row.period,
      eventType,
      amount,
      defaultReason: eventType === 'DEFAULTED' ? row.defaultReason : null,
    });
  };

  let prevBucket: DpdBucket = 0;
  let prevRestructured = false;
  let prevDefaulted = false;

  for (const row of months) {
    const defaulted = row.accountStatus === 'DFLT';
    const restructured = row.accountStatus === 'RNAR' || row.accountStatus === 'RARR';

    if (defaulted && !prevDefaulted) {
      push(row, 'DEFAULTED', row.currentPrincipal);
    } else if (!defaulted) {
      if (restructured && !prevRestructured) {
        push(row, 'RESTRUCTURED', row.currentPrincipal);
      } else if (row.dpdBucket > prevBucket) {
        push(row, prevBucket === 0 ? 'BECAME_DELINQUENT' : 'ROLLED', row.arrearsBalance);
      } else if (row.dpdBucket === 0 && prevBucket > 0) {
        push(row, 'CURED', row.amountPaid);
      }
    }

    if (row.recoveredAmount > 0) push(row, 'RECOVERY_RECEIVED', row.recoveredAmount);

    switch (row.zeroBalanceCode) {
      case 'PREPAID':
        push(row, 'PREPAID', row.amountPaid);
        break;
      case 'MATURED':
        push(row, 'MATURED', row.amountPaid);
        break;
      case 'CHARGED_OFF':
        push(row, 'CHARGED_OFF', row.removalPrincipal ?? 0);
        break;
      case 'SOLD':
        push(row, 'DEBT_SOLD', row.saleProceeds ?? 0);
        break;
      default:
        break;
    }

    prevBucket = row.dpdBucket;
    prevRestructured = restructured || prevRestructured;
    prevDefaulted = defaulted;
  }
  return events;
}
