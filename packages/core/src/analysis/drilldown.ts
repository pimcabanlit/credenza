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

/** Loan counts and balances for one segment, at one month on book. */
export interface SegmentCounts {
  /** Original principal of loans observed at least `monthsOnBook` months. */
  exposure: number;
  /** Original principal of those that defaulted by then. */
  defaulted: number;
  loans: number;
  defaults: number;
}

/** Code-unit order, the same on every machine (unlike `localeCompare`). */
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Segment value to its counts, for one dimension. */
export type SegmentBuckets = Map<string, SegmentCounts>;

const emptyCounts = (): SegmentCounts => ({ exposure: 0, defaulted: 0, loans: 0, defaults: 0 });

/**
 * One of the two groups has no loan observed for the months on book asked for, so there is no
 * change to split. The drill-down stops on this error and on no other: any other failure (a
 * query that did not run, for example) is thrown, because a path built from part of the book
 * would look like a finding.
 */
export class NoObservedLoansError extends Error {
  constructor(monthsOnBook: number) {
    super(`No loans observed for ${monthsOnBook} months in one of the groups`);
    this.name = 'NoObservedLoansError';
  }
}

/** Group loans by one dimension, counting only loans observed for at least `monthsOnBook` months. */
export function bucketLoans(
  loans: readonly LoanSummary[],
  dimension: SegmentDimension,
  monthsOnBook: number,
  asOf: Period,
): SegmentBuckets {
  const buckets: SegmentBuckets = new Map();
  for (const loan of loans) {
    if (observedMonths(loan, asOf) < monthsOnBook) continue;
    const key = segmentValue(loan.origination, dimension);
    const b = buckets.get(key) ?? emptyCounts();
    const w = loan.origination.originalPrincipal;
    b.exposure += w;
    b.loans += 1;
    if (loan.defaultLoanAge !== null && loan.defaultLoanAge <= monthsOnBook) {
      b.defaulted += w;
      b.defaults += 1;
    }
    buckets.set(key, b);
  }
  return buckets;
}

function totals(buckets: SegmentBuckets): SegmentCounts {
  const t = emptyCounts();
  for (const v of buckets.values()) {
    t.exposure += v.exposure;
    t.defaulted += v.defaulted;
    t.loans += v.loans;
    t.defaults += v.defaults;
  }
  return t;
}

/**
 * Split the change in balance-weighted CDR between two groups into per-segment
 * rate and mix effects, from grouped counts. The counts can come from memory
 * (`bucketLoans`) or from a database GROUP BY.
 */
export function decomposeChange(
  target: SegmentBuckets,
  baseline: SegmentBuckets,
  dimension: SegmentDimension,
  monthsOnBook: number,
): CdrChangeBreakdown {
  const t = totals(target);
  const b = totals(baseline);
  if (t.exposure === 0 || b.exposure === 0) {
    throw new NoObservedLoansError(monthsOnBook);
  }
  const overallTarget = t.defaulted / t.exposure;
  const overallBaseline = b.defaulted / b.exposure;
  // Sorted, so the result does not depend on the order the counts arrived in (memory or SQL).
  const keys = [...new Set([...target.keys(), ...baseline.keys()])].sort();
  const segments: SegmentContribution[] = [];
  for (const segment of keys) {
    const tb = target.get(segment);
    const bb = baseline.get(segment);
    const targetWeight = tb ? tb.exposure / t.exposure : 0;
    const baselineWeight = bb ? bb.exposure / b.exposure : 0;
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
  segments.sort((x, y) => y.contribution - x.contribution || compareText(x.segment, y.segment));
  return {
    dimension,
    monthsOnBook,
    targetCdr: overallTarget,
    baselineCdr: overallBaseline,
    delta: overallTarget - overallBaseline,
    segments,
  };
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
  return decomposeChange(
    bucketLoans(target, dimension, monthsOnBook, asOf),
    bucketLoans(baseline, dimension, monthsOnBook, asOf),
    dimension,
    monthsOnBook,
  );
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

export interface Driver {
  dimension: SegmentDimension;
  segment: string;
  contribution: number;
  /** The part of `contribution` from the segment's default rate moving (see `SegmentContribution`). */
  rateEffect: number;
  /** The part of `contribution` from the segment's share of the book moving. */
  mixEffect: number;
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
    rateEffect: seg.rateEffect,
    mixEffect: seg.mixEffect,
    shareOfChange,
    targetCdr: seg.targetCdr,
    baselineCdr: seg.baselineCdr,
    targetWeight: seg.targetWeight,
    baselineWeight: seg.baselineWeight,
    zScore: seg.zScore,
    lift: shareOfChange / Math.max(seg.targetWeight, seg.baselineWeight),
  };
}

function driversOf(breakdown: CdrChangeBreakdown): Driver[] {
  if (breakdown.delta === 0) return [];
  return breakdown.segments.map((seg) => toDriver(breakdown.dimension, seg, breakdown.delta));
}

const byContribution = (x: Driver, y: Driver): number =>
  y.contribution - x.contribution || compareText(x.dimension, y.dimension) || compareText(x.segment, y.segment);

/** Every segment of every dimension as a candidate driver, strongest contribution first. */
export function candidateDrivers(
  target: readonly LoanSummary[],
  baseline: readonly LoanSummary[],
  monthsOnBook: number,
  asOf: Period,
  dimensions: readonly SegmentDimension[] = DRILL_DIMENSIONS,
): Driver[] {
  return dimensions
    .flatMap((d) => driversOf(cdrChangeBySegment(target, baseline, d, monthsOnBook, asOf)))
    .sort(byContribution);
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
 * The thresholds `drillDownFrom` uses when none are given, so a page can say what a segment had to
 * pass. Changing one changes every drill-down.
 */
export const DRILL_DEFAULTS = {
  depth: 3,
  minShare: 0.25,
  minBaselineWeight: 0.02,
  minZ: 2,
  minLift: 1.25,
} as const;

/**
 * Where the drill-down gets its grouped counts. `memorySource` groups loans in
 * memory; `queryBucketSource` (`sql/queries.ts`) asks the database for a GROUP
 * BY, so the app never has to load the loans themselves.
 */
export interface BucketSource {
  buckets(
    side: 'target' | 'baseline',
    dimension: SegmentDimension,
    filter: SegmentFilter,
  ): SegmentBuckets | Promise<SegmentBuckets>;
}

export function memorySource(
  target: readonly LoanSummary[],
  baseline: readonly LoanSummary[],
  monthsOnBook: number,
  asOf: Period,
): BucketSource {
  return {
    buckets(side, dimension, filter) {
      const loans = (side === 'target' ? target : baseline).filter((l) => matchesFilter(l.origination, filter));
      return bucketLoans(loans, dimension, monthsOnBook, asOf);
    },
  };
}

/** One dimension's breakdown, for the loans matching `filter`, from any source. */
export async function breakdownFrom(
  source: BucketSource,
  dimension: SegmentDimension,
  monthsOnBook: number,
  filter: SegmentFilter = {},
): Promise<CdrChangeBreakdown> {
  const [t, b] = await Promise.all([
    source.buckets('target', dimension, filter),
    source.buckets('baseline', dimension, filter),
  ]);
  return decomposeChange(t, b, dimension, monthsOnBook);
}

/**
 * Greedy drill-down: take the strongest driver, narrow both groups to it, and
 * repeat up to `depth` times. Produces paths such as
 * riskBand=C → channel=WEBI → incomeVerified=NVRF.
 *
 * A segment is drilled into only if it explains a real share of the change,
 * more than its size alone would, the baseline has enough of it to compare,
 * and its own rate change is beyond noise. When nothing qualifies the
 * drill-down stops, which is the honest answer: the change is spread out, not
 * concentrated.
 */
export async function drillDownFrom(
  source: BucketSource,
  monthsOnBook: number,
  options: DrillOptions = {},
): Promise<DrillStep[]> {
  const {
    depth = DRILL_DEFAULTS.depth,
    minShare = DRILL_DEFAULTS.minShare,
    minBaselineWeight = DRILL_DEFAULTS.minBaselineWeight,
    minZ = DRILL_DEFAULTS.minZ,
    minLift = DRILL_DEFAULTS.minLift,
    dimensions = DRILL_DIMENSIONS,
  } = options;
  const steps: DrillStep[] = [];
  const filter: SegmentFilter = {};
  for (let i = 0; i < depth; i++) {
    const remaining = dimensions.filter((d) => !(d in filter));
    let drivers: Driver[];
    try {
      const breakdowns = await Promise.all(remaining.map((d) => breakdownFrom(source, d, monthsOnBook, filter)));
      drivers = breakdowns.flatMap(driversOf).sort(byContribution);
    } catch (error) {
      if (error instanceof NoObservedLoansError) break;
      throw error;
    }
    const top = drivers.find((d) => d.baselineWeight >= minBaselineWeight && d.zScore >= minZ && d.lift >= minLift);
    if (!top || top.shareOfChange < minShare || top.contribution <= 0) break;
    filter[top.dimension] = top.segment;
    steps.push({ filter: { ...filter }, driver: top });
  }
  return steps;
}

/** `drillDownFrom` over two in-memory groups of loans. */
export function drillDown(
  target: readonly LoanSummary[],
  baseline: readonly LoanSummary[],
  monthsOnBook: number,
  asOf: Period,
  options: DrillOptions = {},
): Promise<DrillStep[]> {
  return drillDownFrom(memorySource(target, baseline, monthsOnBook, asOf), monthsOnBook, options);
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
