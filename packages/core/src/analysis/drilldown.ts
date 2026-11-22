import { cdrAt, observedMonths } from '../metrics/cdr';
import { SEGMENT_DIMENSIONS, type LoanSummary, type Period, type SegmentDimension } from '../types';
import { matchesFilter, segmentValue, type SegmentFilter } from './segments';

export interface SegmentContribution {
  segment: string;
  targetWeight: number;
  baselineWeight: number;
  targetCdr: number;
  baselineCdr: number;
  /** Change explained by this segment's default rate moving: baselineWeight × (targetCdr − baselineCdr). */
  rateEffect: number;
  /**
   * Change explained by the segment's share of the book moving:
   * (targetWeight − baselineWeight) × (targetCdr − overall target CDR).
   * Growing a segment that is riskier than average adds to the change; growing
   * a safer one reduces it. Subtracting the overall rate keeps the sum exact
   * because the weights on each side add up to 1.
   */
  mixEffect: number;
  /** rateEffect + mixEffect. The contributions of all segments add up to the total change. */
  contribution: number;
  targetLoans: number;
  baselineLoans: number;
  /**
   * How far the segment's effect is from noise, as a z-score on loan counts.
   * For a rate-driven segment: did its default rate move more than the rest
   * of the group's (difference in differences)? For a mix-driven segment: is
   * it riskier than the rest of the target group? Balance weighting is right
   * for the size of the change but lets a few large loans look meaningful, so
   * significance is judged on counts.
   */
  zScore: number;
}

export interface CdrChangeBreakdown {
  dimension: SegmentDimension;
  monthsOnBook: number;
  targetCdr: number;
  baselineCdr: number;
  delta: number;
  segments: SegmentContribution[];
}

interface Bucket {
  exposure: number;
  defaulted: number;
  loans: number;
  defaults: number;
}

function bucketsBy(loans: readonly LoanSummary[], dimension: SegmentDimension, monthsOnBook: number, asOf: Period) {
  const buckets = new Map<string, Bucket>();
  let total = 0;
  let loanCount = 0;
  let defaults = 0;
  for (const loan of loans) {
    if (observedMonths(loan, asOf) < monthsOnBook) continue;
    const key = segmentValue(loan.origination, dimension);
    const b = buckets.get(key) ?? { exposure: 0, defaulted: 0, loans: 0, defaults: 0 };
    const w = loan.origination.originalPrincipal;
    b.exposure += w;
    b.loans += 1;
    if (loan.defaultLoanAge !== null && loan.defaultLoanAge <= monthsOnBook) {
      b.defaulted += w;
      b.defaults += 1;
      defaults += 1;
    }
    buckets.set(key, b);
    total += w;
    loanCount += 1;
  }
  return { buckets, total, loans: loanCount, defaults };
}

/**
 * Split the change in balance-weighted CDR between two groups of loans (for
 * example the 2024 and 2023 cohorts) into per-segment rate and mix effects.
 */
export function cdrChangeBySegment(
  target: readonly LoanSummary[],
  baseline: readonly LoanSummary[],
  dimension: SegmentDimension,
  monthsOnBook: number,
  asOf: Period,
): CdrChangeBreakdown {
  const t = bucketsBy(target, dimension, monthsOnBook, asOf);
  const b = bucketsBy(baseline, dimension, monthsOnBook, asOf);
  if (t.total === 0 || b.total === 0) {
    throw new Error(`No loans observed for ${monthsOnBook} months in one of the groups`);
  }
  const overallTarget = sum(t.buckets, (v) => v.defaulted) / t.total;
  const overallBaseline = sum(b.buckets, (v) => v.defaulted) / b.total;
  const keys = new Set([...t.buckets.keys(), ...b.buckets.keys()]);
  const segments: SegmentContribution[] = [];
  for (const segment of keys) {
    const tb = t.buckets.get(segment);
    const bb = b.buckets.get(segment);
    const targetWeight = tb ? tb.exposure / t.total : 0;
    const baselineWeight = bb ? bb.exposure / b.total : 0;
    const targetCdr = tb && tb.exposure > 0 ? tb.defaulted / tb.exposure : 0;
    const baselineCdr = bb && bb.exposure > 0 ? bb.defaulted / bb.exposure : 0;
    const rateEffect = baselineWeight * (targetCdr - baselineCdr);
    const mixEffect = (targetWeight - baselineWeight) * (targetCdr - overallTarget);
    segments.push({
      segment,
      targetWeight,
      baselineWeight,
      targetCdr,
      baselineCdr,
      rateEffect,
      mixEffect,
      contribution: rateEffect + mixEffect,
      targetLoans: tb?.loans ?? 0,
      baselineLoans: bb?.loans ?? 0,
      zScore: segmentZ(tb, bb, t, b, Math.abs(rateEffect) >= Math.abs(mixEffect) ? 'rate' : 'mix', mixEffect),
    });
  }
  segments.sort((x, y) => y.contribution - x.contribution);
  return {
    dimension,
    monthsOnBook,
    targetCdr: overallTarget,
    baselineCdr: overallBaseline,
    delta: overallTarget - overallBaseline,
    segments,
  };
}

interface Counts {
  loans: number;
  defaults: number;
}

const variance = (c: Counts): number => {
  if (c.loans === 0) return 0;
  const p = c.defaults / c.loans;
  return (p * (1 - p)) / c.loans;
};
const rate = (c: Counts): number => (c.loans === 0 ? 0 : c.defaults / c.loans);
const rest = (all: Counts, part: Counts | undefined): Counts => ({
  loans: all.loans - (part?.loans ?? 0),
  defaults: all.defaults - (part?.defaults ?? 0),
});

/**
 * Significance of one segment's effect, on loan counts.
 *
 * Rate-driven: did the segment's default rate move more than the rest of the
 * book's did? A difference in differences, so a segment that only shares a
 * book-wide rise scores near 0.
 *
 * Mix-driven: is the segment that grew (or shrank) riskier than the rest of
 * the target group? Signed so that a mix effect adding to the change is
 * positive.
 */
function segmentZ(
  tb: Counts | undefined,
  bb: Counts | undefined,
  t: Counts,
  b: Counts,
  kind: 'rate' | 'mix',
  mixEffect: number,
): number {
  const ts = tb ?? { loans: 0, defaults: 0 };
  const bs = bb ?? { loans: 0, defaults: 0 };
  if (kind === 'mix') {
    return Math.sign(mixEffect) * Math.abs(twoProportionZ(ts.defaults, ts.loans, ...restPair(t, tb)));
  }
  const tr = rest(t, tb);
  const br = rest(b, bb);
  if (ts.loans === 0 || bs.loans === 0 || tr.loans === 0 || br.loans === 0) return 0;
  const did = rate(ts) - rate(bs) - (rate(tr) - rate(br));
  const se = Math.sqrt(variance(ts) + variance(bs) + variance(tr) + variance(br));
  return se === 0 ? 0 : did / se;
}

function restPair(all: Counts, part: Counts | undefined): [number, number] {
  const r = rest(all, part);
  return [r.defaults, r.loans];
}

/** Two-proportion z-score, (p1 − p2) / pooled standard error; 0 when either side is empty. */
export function twoProportionZ(defaults1: number, n1: number, defaults2: number, n2: number): number {
  if (n1 === 0 || n2 === 0) return 0;
  const pooled = (defaults1 + defaults2) / (n1 + n2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  return se === 0 ? 0 : (defaults1 / n1 - defaults2 / n2) / se;
}

function sum(map: Map<string, Bucket>, f: (b: Bucket) => number): number {
  let s = 0;
  for (const v of map.values()) s += f(v);
  return s;
}

export interface Driver {
  dimension: SegmentDimension;
  segment: string;
  contribution: number;
  /** Share of the total change this one segment explains. */
  shareOfChange: number;
  targetCdr: number;
  baselineCdr: number;
  targetWeight: number;
  baselineWeight: number;
  zScore: number;
  /**
   * Share of the change over the segment's share of the book (the larger of
   * the two periods). Near 1 means the segment is big rather than unusual: an
   * effect spread evenly over the book gives every segment a lift of about 1.
   */
  lift: number;
}

/**
 * Dimensions the drill-down narrows by. Policy version is left out: its
 * segments are periods of time, so comparing a cohort's UL-v3 loans with an
 * older cohort that had none says nothing like for like. Once the drill-down
 * has found the segment, the agent reads which policies those loans were
 * booked under and pulls the matching Confluence pages.
 */
export const DRILL_DIMENSIONS: readonly SegmentDimension[] = SEGMENT_DIMENSIONS.filter((d) => d !== 'policyVersion');

function toDriver(dimension: SegmentDimension, seg: SegmentContribution, delta: number): Driver {
  const shareOfChange = seg.contribution / delta;
  return {
    dimension,
    segment: seg.segment,
    contribution: seg.contribution,
    shareOfChange,
    targetCdr: seg.targetCdr,
    baselineCdr: seg.baselineCdr,
    targetWeight: seg.targetWeight,
    baselineWeight: seg.baselineWeight,
    zScore: seg.zScore,
    lift: shareOfChange / Math.max(seg.targetWeight, seg.baselineWeight),
  };
}

/** Every segment of every dimension as a candidate driver, strongest contribution first. */
export function candidateDrivers(
  target: readonly LoanSummary[],
  baseline: readonly LoanSummary[],
  monthsOnBook: number,
  asOf: Period,
  dimensions: readonly SegmentDimension[] = DRILL_DIMENSIONS,
): Driver[] {
  const out: Driver[] = [];
  for (const dimension of dimensions) {
    const breakdown = cdrChangeBySegment(target, baseline, dimension, monthsOnBook, asOf);
    if (breakdown.delta === 0) continue;
    for (const seg of breakdown.segments) out.push(toDriver(dimension, seg, breakdown.delta));
  }
  return out.sort((x, y) => y.contribution - x.contribution);
}

/**
 * For each dimension, the segment that explains most of the CDR change, ranked
 * by how much of the change it explains. This is the first step of the
 * investigation: "most of the increase comes from risk band C".
 */
export function rankDrivers(
  target: readonly LoanSummary[],
  baseline: readonly LoanSummary[],
  monthsOnBook: number,
  asOf: Period,
  dimensions: readonly SegmentDimension[] = SEGMENT_DIMENSIONS,
): Driver[] {
  const seen = new Set<SegmentDimension>();
  return candidateDrivers(target, baseline, monthsOnBook, asOf, dimensions).filter((d) => {
    if (seen.has(d.dimension)) return false;
    seen.add(d.dimension);
    return true;
  });
}

export interface DrillStep {
  filter: SegmentFilter;
  driver: Driver;
}

export interface DrillOptions {
  depth?: number;
  /** Stop when the best segment explains less than this share of the remaining change. */
  minShare?: number;
  /** Ignore segments the baseline barely has; they cannot be compared like for like. */
  minBaselineWeight?: number;
  /** Ignore segments whose rate change is within noise (two-proportion z-score). */
  minZ?: number;
  /** Ignore segments that explain the change only in proportion to their size. */
  minLift?: number;
  dimensions?: readonly SegmentDimension[];
}

/**
 * Greedy drill-down: take the strongest driver, narrow both groups to it, and
 * repeat up to `depth` times. Produces paths such as
 * riskBand=C → channel=WEBI → incomeVerified=NVRF.
 *
 * A segment is drilled into only if it explains a real share of the change,
 * more than its size alone would, the baseline has enough of it to compare,
 * and its own rate change is beyond noise. When nothing qualifies the drill-down stops, which is the honest
 * answer: the change is spread out, not concentrated.
 */
export function drillDown(
  target: readonly LoanSummary[],
  baseline: readonly LoanSummary[],
  monthsOnBook: number,
  asOf: Period,
  options: DrillOptions = {},
): DrillStep[] {
  const {
    depth = 3,
    minShare = 0.25,
    minBaselineWeight = 0.02,
    minZ = 2,
    minLift = 1.25,
    dimensions = DRILL_DIMENSIONS,
  } = options;
  const steps: DrillStep[] = [];
  const filter: SegmentFilter = {};
  let t = target;
  let b = baseline;
  for (let i = 0; i < depth; i++) {
    const remaining = dimensions.filter((d) => !(d in filter));
    let drivers: Driver[];
    try {
      drivers = candidateDrivers(t, b, monthsOnBook, asOf, remaining);
    } catch {
      break;
    }
    const top = drivers.find((d) => d.baselineWeight >= minBaselineWeight && d.zScore >= minZ && d.lift >= minLift);
    if (!top || top.shareOfChange < minShare || top.contribution <= 0) break;
    filter[top.dimension] = top.segment;
    steps.push({ filter: { ...filter }, driver: top });
    t = t.filter((l) => matchesFilter(l.origination, filter));
    b = b.filter((l) => matchesFilter(l.origination, filter));
  }
  return steps;
}

/** Convenience: CDR for the loans matching a filter. */
export function segmentCdr(
  loans: readonly LoanSummary[],
  filter: SegmentFilter,
  monthsOnBook: number,
  asOf: Period,
): number | null {
  return cdrAt(
    loans.filter((l) => matchesFilter(l.origination, filter)),
    monthsOnBook,
    asOf,
  )?.cdr ?? null;
}
