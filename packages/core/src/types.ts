/**
 * Credenza loan data model.
 *
 * The shape follows the public loan-level datasets: a static origination record
 * (Freddie Mac origination file, Bondora, LendingClub) plus one performance row
 * per loan per month (Freddie Mac monthly performance file), with lifecycle
 * events derived from changes between months. Status and reason codes follow the
 * EU securitisation template for consumer loans (Reg. 2020/1225, Annex VI).
 * See docs/data-model.md for the field-by-field source mapping.
 */

/** Reporting month as `YYYYMM`, as in Freddie Mac's `Period` field. */
export type Period = string;

/** Origination quarter, for example `2024Q2`. */
export type Cohort = string;

export const RISK_BANDS = ['A', 'B', 'C', 'D', 'E'] as const;
export type RiskBand = (typeof RISK_BANDS)[number];

/** Origination channel, EU template CMRL24 codes. */
export const CHANNELS = ['WEBI', 'BRCH', 'ADLR', 'TLSL'] as const;
export type Channel = (typeof CHANNELS)[number];

export const PRODUCTS = ['PERSONAL', 'SALARY', 'SME', 'BNPL'] as const;
export type Product = (typeof PRODUCTS)[number];

/** Income verification, EU template CMRL18 codes (verified, not verified, self-certified). */
export const INCOME_VERIFICATIONS = ['VRFD', 'NVRF', 'SCRT'] as const;
export type IncomeVerification = (typeof INCOME_VERIFICATIONS)[number];

export const EMPLOYMENT_STATUSES = ['EMPLOYED', 'SELF_EMPLOYED', 'OTHER'] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export const CUSTOMER_TYPES = ['NEW', 'EXISTING'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

/**
 * Account status, a subset of EU template CMRL55:
 * PERF performing, ARRE in arrears, RNAR restructured with no arrears,
 * RARR restructured in arrears, DFLT defaulted, RDMD redeemed (paid off).
 */
export const ACCOUNT_STATUSES = ['PERF', 'ARRE', 'RNAR', 'RARR', 'DFLT', 'RDMD'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/** Reason for default, EU template CMRL56: past due 90+ days, unlikely to pay, or both. */
export const DEFAULT_REASONS = ['PDXX', 'UPXX', 'UPPD'] as const;
export type DefaultReason = (typeof DEFAULT_REASONS)[number];

/** How the loan left the book, after Freddie Mac's Zero Balance Code. */
export const ZERO_BALANCE_CODES = ['PREPAID', 'MATURED', 'CHARGED_OFF', 'SOLD'] as const;
export type ZeroBalanceCode = (typeof ZERO_BALANCE_CODES)[number];

/** Workout stage after default, after Bondora's `recovery_stage`. */
export const RECOVERY_STAGES = ['COLLECTION', 'RECOVERY', 'WRITE_OFF'] as const;
export type RecoveryStage = (typeof RECOVERY_STAGES)[number];

/** Delinquency bucket in 30-day steps: 0 current, 1 = 30-59, 2 = 60-89, 3 = 90+. */
export type DpdBucket = 0 | 1 | 2 | 3;

/** One row per loan, written at booking and never updated. */
export interface LoanOrigination {
  loanId: string;
  cohort: Cohort;
  /** ISO date `YYYY-MM-DD`. */
  originationDate: string;
  firstPaymentPeriod: Period;
  maturityPeriod: Period;
  product: Product;
  originalPrincipal: number;
  /** Annual rate as a decimal, for example 0.24. */
  interestRate: number;
  termMonths: number;
  riskBand: RiskBand;
  /** Scorecard 12-month PD at booking. */
  pdAtOrigination: number;
  creditScore: number;
  /** Debt-to-income ratio as a decimal. */
  dti: number;
  monthlyIncome: number;
  incomeVerified: IncomeVerification;
  employmentStatus: EmploymentStatus;
  channel: Channel;
  region: string;
  customerType: CustomerType;
  /** Underwriting policy version in force at booking; links to a Confluence page. */
  policyVersion: string;
  /** Approved underwriting exception, if any; links to a Jira issue. */
  exceptionRef: string | null;
}

/** One row per loan per month, keyed by (loanId, period). */
export interface LoanPerformanceMonth {
  loanId: string;
  period: Period;
  /** Months on book; 1 in the first payment month. */
  loanAge: number;
  /** Outstanding principal at month end. */
  currentPrincipal: number;
  scheduledPayment: number;
  amountPaid: number;
  daysPastDue: number;
  dpdBucket: DpdBucket;
  arrearsBalance: number;
  accountStatus: AccountStatus;
  /** Set on DFLT rows. */
  defaultReason: DefaultReason | null;
  /** Set on the final row only. */
  zeroBalanceCode: ZeroBalanceCode | null;
  /** Principal removed from the book on the final row (Freddie Mac "Zero Balance Removal UPB"). */
  removalPrincipal: number | null;
  /** Debt sale proceeds on a SOLD row (Freddie Mac "Net Sales Proceeds"). */
  saleProceeds: number | null;
  /** Cash recovered this month after default (Bondora principal and interest recovery). */
  recoveredAmount: number;
  recoveryStage: RecoveryStage | null;
}

export const LOAN_EVENT_TYPES = [
  'ORIGINATED',
  'BECAME_DELINQUENT',
  'ROLLED',
  'CURED',
  'RESTRUCTURED',
  'DEFAULTED',
  'PREPAID',
  'MATURED',
  'CHARGED_OFF',
  'RECOVERY_RECEIVED',
  'DEBT_SOLD',
] as const;
export type LoanEventType = (typeof LOAN_EVENT_TYPES)[number];

/** A change between two monthly rows. Derived, never entered by hand. */
export interface LoanEvent {
  loanId: string;
  period: Period;
  eventType: LoanEventType;
  amount: number;
  defaultReason: DefaultReason | null;
}

/** Per-loan facts the metrics need, folded from the monthly rows. */
export interface LoanSummary {
  origination: LoanOrigination;
  /** Last month with a row. */
  lastObservedPeriod: Period;
  defaultPeriod: Period | null;
  defaultLoanAge: number | null;
  /** Exposure at default: principal outstanding in the default month. */
  ead: number;
  /** Cash recovered by months since default (index 0 = the month after default). */
  recoveriesByMonth: number[];
  terminalCode: ZeroBalanceCode | null;
  terminalPeriod: Period | null;
}

/** A quantitative finding the investigation produced; shared by the Jira page, the agent and the connector. */
export interface RiskFinding {
  findingId: string;
  /** The cohort quarters compared: for example the four of 2024 against the four of 2023. */
  targetCohorts: Cohort[];
  baselineCohorts: Cohort[];
  /** The data cut-off the figures were computed at. */
  asOfPeriod: Period;
  segment: Partial<Record<SegmentDimension, string>>;
  metric: 'CDR' | 'PD12' | 'NPL' | 'RECOVERY_RATE' | 'ROLL_RATE';
  monthsOnBook: number | null;
  baseline: number;
  current: number;
  delta: number;
  createdAt: string;
  confluencePageIds: string[];
  jiraIssueKeys: string[];
}

export type FindingActionStatus = 'PROPOSED' | 'APPROVED' | 'REJECTED' | 'CREATED';

/** A recommended follow-up. Only an approved action creates a Jira issue. */
export interface FindingAction {
  actionId: string;
  findingId: string;
  /** The issue's summary and description, as drafted, then as approved. */
  title: string;
  description: string;
  /** The code draft it came from (`DRAFT_KINDS`), or null. */
  draft: string | null;
  ownerAccountId: string | null;
  status: FindingActionStatus;
  jiraKey: string | null;
  proposedBy: string | null;
  /** UTC, `YYYY-MM-DD HH:MM:SS`. */
  proposedAt: string | null;
  /** Who approved or rejected it, and when (UTC). */
  approvedBy: string | null;
  approvedAt: string | null;
  /** When the work is due, `YYYY-MM-DD`; null until someone sets it (Phase 6). */
  dueDate: string | null;
}

/** Where an investigation (a saved finding) stands. Only a person changes it, with a written reason. */
export type InvestigationStatus = 'OPEN' | 'CONFIRMED' | 'DISMISSED' | 'CLOSED';

/** Dimensions the drill-down can split a cohort by. Protected attributes are deliberately absent. */
export const SEGMENT_DIMENSIONS = [
  'riskBand',
  'channel',
  'product',
  'policyVersion',
  'incomeVerified',
  'dtiBand',
  'region',
  'customerType',
] as const;
export type SegmentDimension = (typeof SEGMENT_DIMENSIONS)[number];
