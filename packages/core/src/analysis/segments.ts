import type { LoanOrigination, SegmentDimension } from '../types';

export function dtiBand(dti: number): string {
  if (dti < 0.3) return '<30%';
  if (dti < 0.4) return '30-40%';
  if (dti < 0.5) return '40-50%';
  return '50%+';
}

/** The segment a loan falls in for one drill-down dimension. */
export function segmentValue(o: LoanOrigination, dimension: SegmentDimension): string {
  switch (dimension) {
    case 'riskBand':
      return o.riskBand;
    case 'channel':
      return o.channel;
    case 'product':
      return o.product;
    case 'policyVersion':
      return o.policyVersion;
    case 'incomeVerified':
      return o.incomeVerified;
    case 'dtiBand':
      return dtiBand(o.dti);
    case 'region':
      return o.region;
    case 'customerType':
      return o.customerType;
  }
}

export type SegmentFilter = Partial<Record<SegmentDimension, string>>;

export function matchesFilter(o: LoanOrigination, filter: SegmentFilter): boolean {
  for (const [dimension, value] of Object.entries(filter) as [SegmentDimension, string][]) {
    if (segmentValue(o, dimension) !== value) return false;
  }
  return true;
}
