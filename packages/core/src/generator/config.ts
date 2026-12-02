import type { Channel, IncomeVerification, Period, Product, RiskBand } from '../types';

/**
 * Generator parameters.
 *
 * The numbers are placeholders chosen to give plausible unsecured consumer-loan
 * curves. Calibrate them against the Bondora public dataset (CC BY 4.0, see
 * docs/data-sources.md). Do not calibrate to Freddie Mac or Fannie Mae data:
 * their terms restrict sharing anything derived from it.
 */
export interface GeneratorConfig {
  seed: number;
  /** First origination month. */
  firstOriginationPeriod: Period;
  /** Last origination month. */
  lastOriginationPeriod: Period;
  /** Data cut-off: the last reporting month. */
  asOfPeriod: Period;
  loansPerMonth: number;
  currency: string;
}

export const DEFAULT_CONFIG: GeneratorConfig = {
  seed: 20261222,
  firstOriginationPeriod: '202201',
  lastOriginationPeriod: '202509',
  asOfPeriod: '202510',
  loansPerMonth: 1500,
  currency: 'PHP',
};

export interface BandParams {
  /** Share of originations. */
  weight: number;
  /** Scorecard 12-month PD shown at booking. */
  pdAtOrigination: number;
  /** Monthly probability that a current loan misses a payment. */
  missRate: number;
  /** From 30-59 DPD: probability of rolling to 60-89 in a month. */
  roll1to2: number;
  /** From 60-89 DPD: probability of rolling to 90+ (default) in a month. */
  roll2to3: number;
  cureFrom1: number;
  cureFrom2: number;
  /** Monthly voluntary prepayment probability while current. */
  prepayRate: number;
  annualRate: number;
  creditScoreMean: number;
  dtiMean: number;
}

export const BAND_PARAMS: Record<RiskBand, BandParams> = {
  A: { weight: 0.15, pdAtOrigination: 0.02, missRate: 0.004, roll1to2: 0.25, roll2to3: 0.45, cureFrom1: 0.45, cureFrom2: 0.25, prepayRate: 0.012, annualRate: 0.14, creditScoreMean: 760, dtiMean: 0.26 },
  B: { weight: 0.25, pdAtOrigination: 0.04, missRate: 0.008, roll1to2: 0.3, roll2to3: 0.5, cureFrom1: 0.4, cureFrom2: 0.22, prepayRate: 0.01, annualRate: 0.18, creditScoreMean: 710, dtiMean: 0.29 },
  C: { weight: 0.3, pdAtOrigination: 0.07, missRate: 0.014, roll1to2: 0.35, roll2to3: 0.55, cureFrom1: 0.35, cureFrom2: 0.2, prepayRate: 0.008, annualRate: 0.24, creditScoreMean: 660, dtiMean: 0.33 },
  D: { weight: 0.2, pdAtOrigination: 0.11, missRate: 0.022, roll1to2: 0.4, roll2to3: 0.6, cureFrom1: 0.3, cureFrom2: 0.18, prepayRate: 0.006, annualRate: 0.3, creditScoreMean: 610, dtiMean: 0.33 },
  E: { weight: 0.1, pdAtOrigination: 0.16, missRate: 0.032, roll1to2: 0.45, roll2to3: 0.65, cureFrom1: 0.25, cureFrom2: 0.15, prepayRate: 0.005, annualRate: 0.36, creditScoreMean: 560, dtiMean: 0.31 },
};

export interface ProductParams {
  weight: number;
  terms: readonly number[];
  medianPrincipal: number;
  /** Log-space spread of loan sizes around the median. */
  principalSigma: number;
}

export const PRODUCT_PARAMS: Record<Product, ProductParams> = {
  PERSONAL: { weight: 0.55, terms: [12, 18, 24, 36], medianPrincipal: 60_000, principalSigma: 0.4 },
  SALARY: { weight: 0.25, terms: [6, 12, 18, 24], medianPrincipal: 30_000, principalSigma: 0.35 },
  SME: { weight: 0.12, terms: [12, 24, 36], medianPrincipal: 150_000, principalSigma: 0.4 },
  BNPL: { weight: 0.08, terms: [3, 6, 12], medianPrincipal: 8_000, principalSigma: 0.3 },
};

export const CHANNEL_WEIGHTS: Record<Channel, number> = { WEBI: 0.45, BRCH: 0.3, ADLR: 0.15, TLSL: 0.1 };

export const REGION_WEIGHTS: Record<string, number> = {
  NCR: 0.38,
  CALABARZON: 0.17,
  'Central Luzon': 0.12,
  'Central Visayas': 0.1,
  'Davao Region': 0.08,
  'Western Visayas': 0.07,
  'Northern Mindanao': 0.04,
  Other: 0.04,
};

export const INCOME_VERIFICATION_DEFAULT: Record<IncomeVerification, number> = { VRFD: 0.88, NVRF: 0.07, SCRT: 0.05 };

/** Recovery workout after default. */
export const WORKOUT = {
  collectionMonths: 3,
  chargeOffAfterMonths: 12,
  monthlyRecoveryProbability: 0.35,
  recoveryShareMin: 0.02,
  recoveryShareMax: 0.08,
  debtSaleMonth: 6,
  debtSaleProbability: 0.25,
  debtSalePriceMin: 0.08,
  debtSalePriceMax: 0.15,
} as const;

/** Behaviour once a loan is past due, on top of the band parameters. */
export const BEHAVIOUR = {
  restructureProbability: 0.04,
  unlikelyToPayFrom1: 0.01,
  unlikelyToPayFrom2: 0.02,
  /** Hazard multiplier added per unit of DTI above 40% (10 points above adds 0.8). */
  dtiSlope: 8,
  dtiThreshold: 0.4,
  /** Hazard multiplier for loans booked without verified income. */
  unverifiedIncomeMultiplier: 2.5,
  exceptionRate: 0.06,
} as const;

/** Missed-payment seasoning: early-life delinquency rises, peaks, then settles. */
export function seasoning(loanAge: number): number {
  if (loanAge <= 2) return 0.6;
  if (loanAge <= 12) return 1.2;
  return 1.0;
}

/**
 * Underwriting policies. UL-v3 is the demo story: from April 2024 it raised the
 * band C debt-to-income cap for digital (WEBI) applications from 40% to 50% and
 * accepted stated income for them, and the relaxed rule drew more stretched
 * applicants through the app. Nothing else changes, so the extra defaults come
 * only from the hazard mechanism every loan follows, not from a hard-coded
 * outcome.
 */
export interface UnderwritingPolicy {
  version: string;
  effectiveFrom: Period;
  dtiCap: (band: RiskBand, channel: Channel) => number;
  incomeVerification: (band: RiskBand, channel: Channel) => Record<IncomeVerification, number>;
  /**
   * Shift in the mean DTI of approved applicants. A relaxed rule that is
   * marketed through the app draws more stretched borrowers.
   */
  applicantDtiShift: (band: RiskBand, channel: Channel) => number;
  /**
   * What the credit committee recorded when it approved this version, for the sample decision page
   * (sample-content.ts): the story's words, with no figure in them. The generator does not read it,
   * so it changes no loan.
   */
  decision?: PolicyDecision;
}

export interface PolicyDecision {
  reasons: readonly string[];
  conditions: readonly string[];
}

const BASE_DTI_CAPS: Record<RiskBand, number> = { A: 0.5, B: 0.45, C: 0.4, D: 0.35, E: 0.3 };

export const POLICIES: readonly UnderwritingPolicy[] = [
  {
    version: 'UL-v2',
    effectiveFrom: '202101',
    dtiCap: (band) => BASE_DTI_CAPS[band],
    incomeVerification: () => INCOME_VERIFICATION_DEFAULT,
    applicantDtiShift: () => 0,
    decision: {
      reasons: ['One set of debt-to-income caps by risk band for every channel, so a loan is underwritten the same way wherever it is applied for.'],
      conditions: ['The caps are reviewed once a year against each cohort\'s defaults.'],
    },
  },
  {
    version: 'UL-v3',
    effectiveFrom: '202404',
    dtiCap: (band, channel) => (band === 'C' && channel === 'WEBI' ? 0.5 : BASE_DTI_CAPS[band]),
    incomeVerification: (band, channel) =>
      band === 'C' && channel === 'WEBI' ? { VRFD: 0.5, NVRF: 0.45, SCRT: 0.05 } : INCOME_VERIFICATION_DEFAULT,
    applicantDtiShift: (band, channel) => (band === 'C' && channel === 'WEBI' ? 0.12 : 0),
    decision: {
      reasons: [
        'Digital applications were being declined at the cap more often than in the other channels, and the committee wanted to grow digital lending in this risk band.',
        'Asking for income documents was the step most digital applicants left the application at, so stated income is accepted for them.',
      ],
      conditions: [
        'Risk reviews the defaults of the loans booked under the new rule once the first cohort has been on book for twelve months.',
        'A loan above the new cap still needs an approved exception.',
      ],
    },
  },
];
