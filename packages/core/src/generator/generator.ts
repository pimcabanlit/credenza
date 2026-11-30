import { addMonths, cohortOf, comparePeriods, monthsBetween, periodRange, yearOf } from '../period';
import { Rng } from '../rng';
import type {
  AccountStatus,
  Channel,
  DefaultReason,
  DpdBucket,
  LoanEvent,
  LoanOrigination,
  LoanPerformanceMonth,
  LoanSummary,
  Period,
  Product,
  RecoveryStage,
  RiskBand,
  ZeroBalanceCode,
} from '../types';
import {
  BAND_PARAMS,
  BEHAVIOUR,
  CHANNEL_WEIGHTS,
  DEFAULT_CONFIG,
  POLICIES,
  PRODUCT_PARAMS,
  REGION_WEIGHTS,
  WORKOUT,
  seasoning,
  type GeneratorConfig,
  type UnderwritingPolicy,
} from './config';
import { deriveEvents } from './events';
import { summarizeLoan } from './summary';

export interface GeneratedLoan {
  origination: LoanOrigination;
  months: LoanPerformanceMonth[];
  events: LoanEvent[];
  summary: LoanSummary;
}

const round2 = (x: number): number => Math.round(x * 100) / 100;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** Level monthly payment for an amortising loan. */
export function annuityPayment(principal: number, monthlyRate: number, months: number): number {
  if (principal <= 0) return 0;
  if (months <= 0) return principal * (1 + monthlyRate);
  if (monthlyRate === 0) return principal / months;
  return (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months));
}

export function policyFor(originationPeriod: Period): UnderwritingPolicy {
  let current: UnderwritingPolicy | undefined;
  for (const p of POLICIES) {
    if (comparePeriods(p.effectiveFrom, originationPeriod) <= 0) current = p;
  }
  if (!current) throw new Error(`No underwriting policy in force at ${originationPeriod}`);
  return current;
}

function loanIdFor(originationPeriod: Period, seq: number): string {
  // After Freddie Mac's PYYQnXXXXXXX layout: C + 2-digit year + quarter + sequence.
  const cohort = cohortOf(originationPeriod);
  const yy = String(yearOf(originationPeriod) % 100).padStart(2, '0');
  return `C${yy}${cohort.slice(4)}${String(seq).padStart(7, '0')}`;
}

/**
 * The exception's number, from the loan's own id: C24Q20000153 has CRX-24Q2-0000153. Loan ids are
 * unique, so every exception number is too, and each one can label its own Jira ticket.
 */
export function exceptionRefFor(loanId: string): string {
  return `CRX-${loanId.slice(1, 5)}-${loanId.slice(5)}`;
}

export function originateLoan(rng: Rng, originationPeriod: Period, seq: number): LoanOrigination {
  const riskBand = rng.weighted(
    Object.fromEntries(Object.entries(BAND_PARAMS).map(([band, p]) => [band, p.weight])) as Record<RiskBand, number>,
  );
  const band = BAND_PARAMS[riskBand];
  const product = rng.weighted(
    Object.fromEntries(Object.entries(PRODUCT_PARAMS).map(([k, p]) => [k, p.weight])) as Record<Product, number>,
  );
  const productParams = PRODUCT_PARAMS[product];
  const channel = rng.weighted(CHANNEL_WEIGHTS) as Channel;
  const policy = policyFor(originationPeriod);
  const cap = policy.dtiCap(riskBand, channel);

  let dti = clamp(rng.normal(band.dtiMean + policy.applicantDtiShift(riskBand, channel), 0.08), 0.05, 0.65);
  let exceptionRef: string | null = null;
  if (dti > cap) {
    if (rng.bool(BEHAVIOUR.exceptionRate)) {
      exceptionRef = exceptionRefFor(loanIdFor(originationPeriod, seq));
    } else {
      dti = clamp(cap - rng.uniform(0, 0.08), 0.05, cap);
    }
  }

  const termMonths = rng.pick(productParams.terms);
  const originalPrincipal = Math.round(clamp(rng.logNormal(productParams.medianPrincipal, productParams.principalSigma), 2_000, 2_000_000) / 100) * 100;
  const day = rng.int(1, 28);
  const firstPaymentPeriod = addMonths(originationPeriod, 1);

  return {
    loanId: loanIdFor(originationPeriod, seq),
    cohort: cohortOf(originationPeriod),
    originationDate: `${originationPeriod.slice(0, 4)}-${originationPeriod.slice(4)}-${String(day).padStart(2, '0')}`,
    firstPaymentPeriod,
    maturityPeriod: addMonths(firstPaymentPeriod, termMonths - 1),
    product,
    originalPrincipal,
    interestRate: round2(clamp(rng.normal(band.annualRate, 0.01), 0.06, 0.6) * 100) / 100,
    termMonths,
    riskBand,
    pdAtOrigination: band.pdAtOrigination,
    creditScore: Math.round(clamp(rng.normal(band.creditScoreMean, 25), 300, 850)),
    dti: round2(dti),
    monthlyIncome: Math.round(clamp(rng.logNormal(35_000, 0.45), 12_000, 600_000) / 100) * 100,
    incomeVerified: rng.weighted(policy.incomeVerification(riskBand, channel)),
    employmentStatus: rng.weighted({ EMPLOYED: 0.7, SELF_EMPLOYED: 0.22, OTHER: 0.08 }),
    channel,
    region: rng.weighted(REGION_WEIGHTS),
    customerType: rng.bool(0.35) ? 'EXISTING' : 'NEW',
    policyVersion: policy.version,
    exceptionRef,
  };
}

/** Hazard multiplier from the borrower's characteristics. */
export function riskMultiplier(o: LoanOrigination): number {
  const dtiEffect = 1 + BEHAVIOUR.dtiSlope * Math.max(0, o.dti - BEHAVIOUR.dtiThreshold);
  const incomeEffect = o.incomeVerified === 'VRFD' ? 1 : BEHAVIOUR.unverifiedIncomeMultiplier;
  return dtiEffect * incomeEffect;
}

function statusFor(bucket: DpdBucket, restructured: boolean): AccountStatus {
  if (bucket === 0) return restructured ? 'RNAR' : 'PERF';
  return restructured ? 'RARR' : 'ARRE';
}

/** Simulate one loan month by month up to the data cut-off. */
export function simulateLoan(rng: Rng, o: LoanOrigination, asOf: Period): LoanPerformanceMonth[] {
  const band = BAND_PARAMS[o.riskBand];
  const mult = riskMultiplier(o);
  const rollMult = Math.sqrt(mult);
  const r = o.interestRate / 12;

  const rows: LoanPerformanceMonth[] = [];
  let balance = o.originalPrincipal;
  let remaining = o.termMonths;
  let payment = annuityPayment(balance, r, remaining);
  let bucket: DpdBucket = 0;
  let restructured = false;
  let defaulted = false;
  let defaultReason: DefaultReason | null = null;
  let monthsSinceDefault = 0;
  let ead = 0;

  const amortiseOnce = (): number => {
    const interest = balance * r;
    const principalPaid = Math.min(balance, Math.max(0, payment - interest));
    balance -= principalPaid;
    remaining -= 1;
    return principalPaid + interest;
  };

  const maxMonths = o.termMonths + 48;
  let loanAge = 0;
  for (const period of periodRange(o.firstPaymentPeriod, asOf)) {
    loanAge += 1;
    if (loanAge > maxMonths) break;

    let amountPaid = 0;
    let recoveredAmount = 0;
    let zeroBalanceCode: ZeroBalanceCode | null = null;
    let removalPrincipal: number | null = null;
    let saleProceeds: number | null = null;
    let recoveryStage: RecoveryStage | null = null;
    let enteredDefault = false;

    if (!defaulted) {
      const scheduled = payment;
      if (bucket === 0) {
        if (rng.bool(band.prepayRate)) {
          amountPaid = balance * (1 + r);
          removalPrincipal = balance;
          balance = 0;
          zeroBalanceCode = 'PREPAID';
        } else if (rng.bool(Math.min(0.5, band.missRate * mult * seasoning(loanAge)))) {
          bucket = 1;
        } else {
          amountPaid = amortiseOnce();
          if (balance < 0.5) {
            balance = 0;
            removalPrincipal = 0;
            zeroBalanceCode = 'MATURED';
          }
        }
      } else {
        const roll = Math.min(0.9, (bucket === 1 ? band.roll1to2 : band.roll2to3) * rollMult);
        const cure = (bucket === 1 ? band.cureFrom1 : band.cureFrom2) / rollMult;
        const restructure = restructured ? 0 : BEHAVIOUR.restructureProbability;
        const utp = bucket === 1 ? BEHAVIOUR.unlikelyToPayFrom1 : BEHAVIOUR.unlikelyToPayFrom2;
        const u = rng.next();
        if (u < roll) {
          if (bucket === 1) {
            bucket = 2;
          } else {
            enteredDefault = true;
            defaultReason = 'PDXX';
          }
        } else if (u < roll + cure) {
          for (let i = 0; i <= bucket && balance > 0; i++) amountPaid += amortiseOnce();
          bucket = 0;
        } else if (u < roll + cure + restructure) {
          restructured = true;
          bucket = 0;
          remaining = Math.max(remaining, 1) + 6;
          payment = annuityPayment(balance, r, remaining);
        } else if (u < roll + cure + restructure + utp) {
          enteredDefault = true;
          defaultReason = 'UPXX';
        } else {
          amountPaid = amortiseOnce();
        }
        if (!enteredDefault && balance < 0.5) {
          balance = 0;
          removalPrincipal = 0;
          zeroBalanceCode = 'MATURED';
          bucket = 0;
        }
      }
      if (enteredDefault) {
        defaulted = true;
        bucket = 3;
        ead = balance;
        recoveryStage = 'COLLECTION';
      }
      const daysPastDue = defaulted ? 90 + rng.int(0, 29) : bucket === 0 ? 0 : bucket * 30 + rng.int(0, 29);
      rows.push({
        loanId: o.loanId,
        period,
        loanAge,
        currentPrincipal: round2(balance),
        scheduledPayment: round2(scheduled),
        amountPaid: round2(amountPaid),
        daysPastDue,
        dpdBucket: bucket,
        arrearsBalance: round2(defaulted ? Math.min(balance, scheduled * 3) : bucket * scheduled),
        accountStatus: defaulted ? 'DFLT' : zeroBalanceCode ? 'RDMD' : statusFor(bucket, restructured),
        defaultReason: defaulted ? defaultReason : null,
        zeroBalanceCode,
        removalPrincipal: removalPrincipal === null ? null : round2(removalPrincipal),
        saleProceeds: null,
        recoveredAmount: 0,
        recoveryStage,
      });
      if (zeroBalanceCode) break;
      continue;
    }

    // Workout after default.
    monthsSinceDefault += 1;
    recoveryStage = monthsSinceDefault <= WORKOUT.collectionMonths ? 'COLLECTION' : 'RECOVERY';
    if (monthsSinceDefault === WORKOUT.debtSaleMonth && rng.bool(WORKOUT.debtSaleProbability)) {
      saleProceeds = balance * rng.uniform(WORKOUT.debtSalePriceMin, WORKOUT.debtSalePriceMax);
      removalPrincipal = balance;
      zeroBalanceCode = 'SOLD';
      balance = 0;
    } else {
      if (rng.bool(WORKOUT.monthlyRecoveryProbability)) {
        recoveredAmount = Math.min(balance, ead * rng.uniform(WORKOUT.recoveryShareMin, WORKOUT.recoveryShareMax));
        balance -= recoveredAmount;
      }
      if (monthsSinceDefault >= WORKOUT.chargeOffAfterMonths || balance < 0.5) {
        removalPrincipal = balance;
        zeroBalanceCode = 'CHARGED_OFF';
        recoveryStage = 'WRITE_OFF';
        balance = 0;
      }
    }
    rows.push({
      loanId: o.loanId,
      period,
      loanAge,
      currentPrincipal: round2(balance),
      scheduledPayment: 0,
      amountPaid: round2(recoveredAmount),
      daysPastDue: 90 + 30 * monthsSinceDefault,
      dpdBucket: 3,
      arrearsBalance: round2(balance),
      accountStatus: 'DFLT',
      defaultReason,
      zeroBalanceCode,
      removalPrincipal: removalPrincipal === null ? null : round2(removalPrincipal),
      saleProceeds: saleProceeds === null ? null : round2(saleProceeds),
      recoveredAmount: round2(recoveredAmount),
      recoveryStage,
    });
    if (zeroBalanceCode) break;
  }
  return rows;
}

/** Seed for one origination month, so any month can be generated on its own. */
export function monthSeed(seed: number, monthIndex: number): number {
  return (seed ^ Math.imul(monthIndex + 1, 0x9e3779b1)) >>> 0;
}

/**
 * Generate the loans booked in one origination month. Each month has its own
 * random stream and its own block of sequence numbers, so the seed job can
 * build the book a quarter at a time, in any order, and get the same loans.
 */
export function* generateOriginationMonth(
  config: GeneratorConfig,
  originationPeriod: Period,
): Generator<GeneratedLoan> {
  const monthIndex = monthsBetween(config.firstOriginationPeriod, originationPeriod);
  if (monthIndex < 0 || comparePeriods(originationPeriod, config.lastOriginationPeriod) > 0) {
    throw new Error(`${originationPeriod} is outside the configured origination window`);
  }
  if (comparePeriods(originationPeriod, config.asOfPeriod) >= 0) return;
  const rng = new Rng(monthSeed(config.seed, monthIndex));
  for (let i = 0; i < config.loansPerMonth; i++) {
    const seq = monthIndex * config.loansPerMonth + i + 1;
    const origination = originateLoan(rng, originationPeriod, seq);
    const months = simulateLoan(rng, origination, config.asOfPeriod);
    const events = deriveEvents(origination, months);
    const summary = summarizeLoan(origination, months);
    yield { origination, months, events, summary };
  }
}

/**
 * Generate the whole synthetic book, one loan at a time, so callers can stream
 * rows into storage without holding the portfolio in memory.
 */
export function* generatePortfolio(config: GeneratorConfig = DEFAULT_CONFIG): Generator<GeneratedLoan> {
  for (const originationPeriod of periodRange(config.firstOriginationPeriod, config.lastOriginationPeriod)) {
    yield* generateOriginationMonth(config, originationPeriod);
  }
}

/** Origination months of one cohort quarter (for example `2024Q2`) inside the configured window. */
export function cohortMonths(config: GeneratorConfig, cohort: string): Period[] {
  return periodRange(config.firstOriginationPeriod, config.lastOriginationPeriod).filter(
    (p) => cohortOf(p) === cohort && comparePeriods(p, config.asOfPeriod) < 0,
  );
}

/** Every cohort quarter the configured window books loans in, oldest first. */
export function cohortsOf(config: GeneratorConfig): string[] {
  const out: string[] = [];
  for (const p of periodRange(config.firstOriginationPeriod, config.lastOriginationPeriod)) {
    if (comparePeriods(p, config.asOfPeriod) >= 0) break;
    const c = cohortOf(p);
    if (out[out.length - 1] !== c) out.push(c);
  }
  return out;
}
