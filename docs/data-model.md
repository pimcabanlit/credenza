# Data model

Credenza stores a loan book the way the public loan-level datasets do: a
static **origination** record per loan, a **monthly performance** row per loan
per month, and **events** derived from the change between one month and the
next. Types are in [`packages/core/src/types.ts`](../packages/core/src/types.ts)
and the Forge SQL tables in
[`packages/core/src/sql/schema.ts`](../packages/core/src/sql/schema.ts).

## Origination (`loan_origination`)

Written at booking, never updated.

| Field | Meaning | Modelled on |
|---|---|---|
| `loanId` | `C` + 2-digit year + quarter + 7-digit sequence | Freddie Mac loan sequence number layout |
| `cohort` | Origination quarter, `2024Q2` | |
| `originationDate`, `firstPaymentPeriod`, `maturityPeriod` | Dates; periods are `YYYYMM` | Freddie Mac |
| `product` | PERSONAL, SALARY, SME, BNPL | |
| `originalPrincipal`, `interestRate`, `termMonths` | Contract terms | Freddie Mac, Bondora |
| `riskBand`, `pdAtOrigination`, `creditScore` | Scorecard output at booking | Bondora `Rating`, `ProbabilityOfDefault` |
| `dti`, `monthlyIncome` | Affordability | Freddie Mac DTI, Bondora income fields |
| `incomeVerified` | VRFD, NVRF, SCRT | EU template CMRL18 |
| `employmentStatus` | EMPLOYED, SELF_EMPLOYED, OTHER | Bondora |
| `channel` | WEBI, BRCH, ADLR, TLSL | EU template CMRL24 |
| `region`, `customerType` | Philippine region; NEW or EXISTING | |
| `policyVersion` | Underwriting policy in force; links to a Confluence page | Credenza |
| `exceptionRef` | Approved exception above the DTI cap; links to a Jira issue | Credenza |

## Monthly performance (`loan_performance_month`)

One row per loan per month, keyed by `(loanId, period)`, from the first payment
month until the loan leaves the book or the data ends.

| Field | Meaning | Modelled on |
|---|---|---|
| `loanAge` | Months on book, 1 in the first payment month | Freddie Mac Loan Age |
| `currentPrincipal`, `scheduledPayment`, `amountPaid` | Month-end balance and cash | Freddie Mac Current Actual UPB |
| `daysPastDue`, `dpdBucket`, `arrearsBalance` | Delinquency; bucket 0 current, 1 = 30-59, 2 = 60-89, 3 = 90+ | Freddie Mac Current Loan Delinquency Status |
| `accountStatus` | PERF, ARRE, RNAR, RARR, DFLT, RDMD | EU template CMRL55 |
| `defaultReason` | PDXX past due, UPXX unlikely to pay, UPPD both | EU template CMRL56 |
| `zeroBalanceCode` | PREPAID, MATURED, CHARGED_OFF, SOLD, on the last row only | Freddie Mac Zero Balance Code |
| `removalPrincipal`, `saleProceeds` | Principal removed; debt sale price | Freddie Mac Zero Balance Removal UPB, Net Sales Proceeds |
| `recoveredAmount`, `recoveryStage` | Post-default cash; COLLECTION, RECOVERY, WRITE_OFF | Bondora recoveries, `recovery_stage` |

## Events (`loan_event`)

Derived, never entered by hand
([`generator/events.ts`](../packages/core/src/generator/events.ts)):
ORIGINATED, BECAME_DELINQUENT, ROLLED, CURED, RESTRUCTURED, DEFAULTED,
PREPAID, MATURED, CHARGED_OFF, RECOVERY_RECEIVED, DEBT_SOLD. A real lender
would derive them the same way from its monthly tape.

## Investigation tables

- `cohort_default_agg`: CDR by cohort, dimension, segment and months on book
  (3, 6, 9, 12, 18, 24), precomputed after each load so the Jira page reads
  curves without scanning a million rows (Forge SQL limits SELECTs to 5 s).
- `risk_finding`: a quantitative finding (cohort, segment, metric, baseline,
  current) with the Confluence pages and Jira issues that explain it.
- `finding_action`: a proposed follow-up. Status goes PROPOSED, then APPROVED
  or REJECTED by a person; only an APPROVED action becomes a Jira issue
  (CREATED, with its key).

Forge SQL has no foreign keys, so `finding_action.finding_id` and the loan keys
are enforced in code.

## Metrics

All in [`packages/core/src/metrics`](../packages/core/src/metrics).

- **Default**: 90+ days past due or unlikely to pay (EBA definition, simplified).
- **CDR at month *m*** (`cdrAt`): original principal of loans that defaulted at
  or before loan age *m*, over original principal of loans observed for at
  least *m* months. Loans too young are left out, not counted as survivors.
  Count weighting is available.
- **Observed PD12** (`observedPd12`): loans performing at the start of a month
  that default in the next 12 months, over loans performing then, by risk band.
  Compare with `pdAtOrigination` to see whether the scorecard still holds.
- **NPL ratio** (`nplRatio`): principal 90+ DPD or defaulted over principal
  outstanding, for one month.
- **EAD** (`exposureAtDefault`): principal outstanding in the default month.
- **Recovery rate and LGD** (`recoveryRate`): cash recovered (collections plus
  debt-sale proceeds) in a fixed window after default, over EAD; LGD is 1 minus
  that. Only defaults with the whole window observed count.
- **Roll rates** (`rollRates`): balance-weighted share of each delinquency
  bucket that moved to each state the next month.
- **Change decomposition** (`cdrChangeBySegment`): for segment *s* with weights
  *w* (share of exposure) and rates *r*, target *T* and baseline *B*:
  rate effect = *wB(s)* × (*rT(s)* − *rB(s)*), mix effect =
  (*wT(s)* − *wB(s)*) × (*rT(s)* − overall *rT*). They sum exactly to the change
  in overall CDR. Subtracting the overall rate means growing a riskier-than-
  average segment adds to the change and growing a safer one reduces it.
