import type { LoanOrigination, LoanPerformanceMonth, LoanSummary } from '../src/types';

export function origination(overrides: Partial<LoanOrigination> = {}): LoanOrigination {
  return {
    loanId: 'C2310000001',
    cohort: '2023Q1',
    originationDate: '2023-01-15',
    firstPaymentPeriod: '202302',
    maturityPeriod: '202401',
    product: 'PERSONAL',
    originalPrincipal: 100_000,
    interestRate: 0.24,
    termMonths: 12,
    riskBand: 'C',
    pdAtOrigination: 0.07,
    creditScore: 660,
    dti: 0.33,
    monthlyIncome: 40_000,
    incomeVerified: 'VRFD',
    employmentStatus: 'EMPLOYED',
    channel: 'WEBI',
    region: 'NCR',
    customerType: 'NEW',
    policyVersion: 'UL-v2',
    exceptionRef: null,
    ...overrides,
  };
}

export function summary(overrides: Partial<LoanSummary> & { o?: Partial<LoanOrigination> } = {}): LoanSummary {
  const { o, ...rest } = overrides;
  return {
    origination: origination(o),
    lastObservedPeriod: '202312',
    defaultPeriod: null,
    defaultLoanAge: null,
    ead: 0,
    recoveriesByMonth: [],
    terminalCode: null,
    terminalPeriod: null,
    ...rest,
  };
}

export function month(overrides: Partial<LoanPerformanceMonth> = {}): LoanPerformanceMonth {
  return {
    loanId: 'C2310000001',
    period: '202302',
    loanAge: 1,
    currentPrincipal: 92_000,
    scheduledPayment: 9_456,
    amountPaid: 9_456,
    daysPastDue: 0,
    dpdBucket: 0,
    arrearsBalance: 0,
    accountStatus: 'PERF',
    defaultReason: null,
    zeroBalanceCode: null,
    removalPrincipal: null,
    saleProceeds: null,
    recoveredAmount: 0,
    recoveryStage: null,
    ...overrides,
  };
}
