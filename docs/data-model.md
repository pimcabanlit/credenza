# Data model

Credenza works from a loan book laid out the way the public loan-level datasets
are: a static **origination** record per loan, a **monthly performance** row per
loan per month, and **events** derived from the change between one month and
the next. That layout is the data contract: the generator produces it, and a
lender's own data would follow it. Types are in
[`packages/core/src/types.ts`](../packages/core/src/types.ts).

Forge SQL does not store the monthly rows or the events. The full book has
about 920,000 monthly rows, which with the events measured 134.5 MiB on TiDB, over a
development install's 128 MiB (see [forge-setup.md](forge-setup.md)). Instead
the seed folds each loan's months into **one outcome row**, and the book's
months into **totals by cohort and month**. Those are all the investigation
reads. The tables are in
[`packages/core/src/sql/schema.ts`](../packages/core/src/sql/schema.ts) and
their rows are built in [`packages/core/src/sql/rows.ts`](../packages/core/src/sql/rows.ts).

## The loan book (the data contract)

### Origination (`loan_origination`, stored)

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
| `channel` | WEBI (web), BRCH (branch), ADLR (dealer), TLSL (telesales) | EU template CMRL24 |
| `region`, `customerType` | Philippine region; NEW or EXISTING | |
| `policyVersion` | Underwriting policy in force; links to a Confluence page | Credenza |
| `exceptionRef` | Approved exception above the DTI cap, `CRX-` then the loan's quarter and sequence (`CRX-24Q2-0000153` for loan `C24Q20000153`), so no two loans share one; links to the Jira issue labelled with it | Credenza |

The stored row adds `dti_band` (`<30%`, `30-40%`, `40-50%`, `50%+`), worked
out from `dti` at booking, so SQL can group by it as the drill-down does.

### Monthly performance (not stored)

One row per loan per month, keyed by `(loanId, period)`, from the first payment
month until the loan leaves the book or the data ends. The seed folds these
into `loan_outcome`, `portfolio_month_agg` and `roll_rate_agg`.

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

### Events (not stored)

Derived, never entered by hand
([`generator/events.ts`](../packages/core/src/generator/events.ts)):
ORIGINATED, BECAME_DELINQUENT, ROLLED, CURED, RESTRUCTURED, DEFAULTED,
PREPAID, MATURED, CHARGED_OFF, RECOVERY_RECEIVED, DEBT_SOLD. A real lender
would derive them the same way from its monthly tape. The stored tables keep
what the metrics need from them: the default month and exposure, the exit and
its month (`loan_outcome`), defaults and recoveries by month
(`portfolio_month_agg`), and delinquency moves (`roll_rate_agg`).

## Stored tables

These are exactly the tables and columns the migrations create;
`packages/core/test/schema.test.ts` reads this section and fails if the two
differ. Types are as written in the migrations; "null" means the column may be
empty.

Forge SQL has no foreign keys. Every book table keys its rows to a loan or a
cohort, and the seed writes them from the same generated loans, so they stay in
step; `finding_action.finding_id`, `agent_step.finding_id`, `decision_event.finding_id`,
`decision_event.action_id` and `seed_chunk.run_id`
are checked in code before a row is written. JSON is stored as `TEXT` and parsed in code, because
Forge warns that the `JSON` type may not be supported later.

The seed writes the six book tables (`DATA_TABLES`) one cohort quarter at a
time (`writeChunk` in `packages/core/src/sql/seed.ts`). A chunk first deletes
its cohort's rows and any cohort outside the book being loaded, then inserts
its own in batches of at most 400 rows with bound parameters. So a chunk run
twice, or again after it stopped between its deletes and its inserts, leaves
the same rows, and a reseed with other settings replaces the book quarter by
quarter. A reseed keeps the findings, actions, the seed log, the agent's steps and the decision log.

### `loan_origination`

One row per loan, as booked (the fields above). Primary key `loan_id`; index on
`cohort`.

| Column | Type | Meaning |
|---|---|---|
| `loan_id` | VARCHAR(16) | `loanId` |
| `cohort` | VARCHAR(6) | `cohort` |
| `origination_date` | DATE | `originationDate` |
| `first_payment_period` | CHAR(6) | `firstPaymentPeriod` |
| `maturity_period` | CHAR(6) | `maturityPeriod` |
| `product` | VARCHAR(12) | `product` |
| `original_principal` | DECIMAL(14,2) | `originalPrincipal` |
| `interest_rate` | DECIMAL(6,4) | `interestRate` |
| `term_months` | SMALLINT | `termMonths` |
| `risk_band` | CHAR(1) | `riskBand` |
| `pd_at_origination` | DECIMAL(6,4) | `pdAtOrigination` |
| `credit_score` | SMALLINT | `creditScore` |
| `dti` | DECIMAL(5,2) | `dti` |
| `dti_band` | VARCHAR(8) | DTI band of `dti`: `<30%`, `30-40%`, `40-50%`, `50%+` |
| `monthly_income` | DECIMAL(12,2) | `monthlyIncome` |
| `income_verified` | CHAR(4) | `incomeVerified` |
| `employment_status` | VARCHAR(16) | `employmentStatus` |
| `channel` | CHAR(4) | `channel` |
| `region` | VARCHAR(32) | `region` |
| `customer_type` | VARCHAR(10) | `customerType` |
| `policy_version` | VARCHAR(16) | `policyVersion` |
| `exception_ref` | VARCHAR(32), null | `exceptionRef` |

### `loan_outcome`

One row per loan: what had happened to it by the data cut-off. Primary key
`loan_id`; index on `(cohort, observed_months)`.

| Column | Type | Meaning |
|---|---|---|
| `loan_id` | VARCHAR(16) | The loan (`loan_origination.loan_id`) |
| `cohort` | VARCHAR(6) | Origination quarter, as in `loan_origination` |
| `observed_months` | SMALLINT | Months from the first payment month to the cut-off, inclusive: how long the loan can be followed, the CDR's censoring rule |
| `last_observed_period` | CHAR(6) | Last month with a performance row |
| `default_period` | CHAR(6), null | Month the loan first went to DFLT; null if it never did |
| `default_loan_age` | SMALLINT, null | Loan age in that month |
| `ead` | DECIMAL(14,2) | Exposure at default: principal outstanding in the default month; 0 if no default |
| `recovered_12m` | DECIMAL(14,2) | Cash recovered (collections plus debt-sale proceeds) in the 12 months after default |
| `recovery_window_complete` | TINYINT | 1 when the cut-off is at least 12 months after the default, so `recovered_12m` is final |
| `terminal_code` | VARCHAR(12), null | How the loan left the book: PREPAID, MATURED, CHARGED_OFF, SOLD |
| `terminal_period` | CHAR(6), null | The month it left |

### `cohort_default_agg`

CDR by cohort, dimension, segment and months on book (3, 6, 9, 12, 18, 24),
built after each load so the Jira page reads curves without scanning the loan
tables (Forge SQL limits a SELECT to 5 s). Dimension `all`, segment `all` is the
whole cohort. Primary key `(cohort, dimension, segment, months_on_book)`.

| Column | Type | Meaning |
|---|---|---|
| `cohort` | VARCHAR(6) | Origination quarter |
| `dimension` | VARCHAR(16) | `all`, or one of riskBand, channel, product, policyVersion, incomeVerified, dtiBand |
| `segment` | VARCHAR(32) | The segment's value, or `all` |
| `months_on_book` | SMALLINT | *m* |
| `loans` | INT | Loans observed for at least *m* months |
| `exposure` | DECIMAL(16,2) | Their original principal |
| `defaults` | INT | Those that defaulted at or before loan age *m* |
| `defaulted_exposure` | DECIMAL(16,2) | Their original principal |
| `cdr` | DECIMAL(8,6) | `defaulted_exposure / exposure` |

### `portfolio_month_agg`

Totals for one cohort in one reporting month; sum over cohorts for the whole
book. Primary key `(cohort, period)`.

| Column | Type | Meaning |
|---|---|---|
| `cohort` | VARCHAR(6) | Origination quarter |
| `period` | CHAR(6) | Reporting month |
| `loans_outstanding` | INT | Loans with principal still on the book at month end |
| `outstanding_principal` | DECIMAL(16,2) | Their principal |
| `dpd30_principal` | DECIMAL(16,2) | Principal 30 to 59 days past due (bucket 1) |
| `dpd60_principal` | DECIMAL(16,2) | Principal 60 to 89 days past due (bucket 2) |
| `non_performing_principal` | DECIMAL(16,2) | Principal 90+ days past due or defaulted |
| `new_defaults` | INT | Loans that defaulted this month |
| `new_default_ead` | DECIMAL(16,2) | Their exposure at default |
| `recovered` | DECIMAL(16,2) | Cash recovered after default this month (collections plus debt-sale proceeds) |

### `roll_rate_agg`

Delinquency flows into one month for one cohort: for each bucket a loan was in
last month, the principal that moved to each state this month. Loans already
defaulted, paid off or 90+ days past due last month are left out, as in
`rollRates`. A starting bucket with no principal has no row. Primary key
`(cohort, period, from_bucket)`.

| Column | Type | Meaning |
|---|---|---|
| `cohort` | VARCHAR(6) | Origination quarter |
| `period` | CHAR(6) | The month the loans moved into |
| `from_bucket` | TINYINT | Last month's bucket: 0 current, 1 = 30-59, 2 = 60-89 days past due |
| `exposure` | DECIMAL(16,2) | Last month's principal in that bucket |
| `to_current` | DECIMAL(16,2) | Of it, principal current this month |
| `to_dpd30` | DECIMAL(16,2) | 30 to 59 days past due this month |
| `to_dpd60` | DECIMAL(16,2) | 60 to 89 days past due this month |
| `to_default` | DECIMAL(16,2) | Defaulted this month |
| `to_paid_off` | DECIMAL(16,2) | Prepaid or matured this month |

### `portfolio_segment_month_agg`

One cohort's month split by one segment of risk band, product or channel, for the portfolio overview's
exposure by segment and its risk signals (Phase 7). Built by the same rules as `portfolio_month_agg`
(`portfolioSegmentMonths`), so each dimension's segments add up to that table's row for the cohort and
month. A book table: the seed writes it with the rest, and a reseed replaces it. Primary key
`(cohort, period, dimension, segment)`; index on `(period, dimension)`, for the overview's read of one
month by one dimension.

| Column | Type | Meaning |
|---|---|---|
| `cohort` | VARCHAR(6) | Origination quarter |
| `period` | CHAR(6) | Reporting month |
| `dimension` | VARCHAR(16) | `riskBand`, `product` or `channel`, as in `cohort_default_agg` |
| `segment` | VARCHAR(32) | The segment's value |
| `loans_outstanding` | INT | Loans with principal still on the book at month end |
| `outstanding_principal` | DECIMAL(16,2) | Their principal |
| `dpd30_plus_principal` | DECIMAL(16,2) | Principal 30 or more days past due, or defaulted |
| `non_performing_principal` | DECIMAL(16,2) | Principal 90+ days past due or defaulted |
| `new_defaults` | INT | Loans that defaulted this month |
| `new_default_ead` | DECIMAL(16,2) | Their exposure at default |

### `risk_finding`

A quantitative finding with every input that produced it, and the Confluence
pages and Jira issues that explain it. "Start investigation" sends only the picks;
the server runs the drill-down again on the book loaded now and stores the
segment it ends on, with every figure from the engine. A finding's figures are
written once and never recomputed; the links start as `[]` and the Explain step
adds the Confluence page ids and Jira issue keys it finds as the viewer (at most
25 and 50, in order), with one UPDATE only when they change, never dropping one. Saving the same finding again stores nothing new: its id is the
SHA-256 of everything that makes it (the cohorts sorted, the cut-off, the
segment in order, the metric, *m* and the figures at the table's scale)
written as a version 8 UUID, and the insert keeps the row already there
(`ON DUPLICATE KEY UPDATE finding_id = finding_id`), with its first
`created_at`. Primary key `finding_id`; index on `created_at`.

A finding is also an investigation (Phase 5): the last six columns, added by
`v012_investigation_status`, hold where it stands. Its status is OPEN (the
default, so a finding saved before v012 reads as OPEN), then CONFIRMED or
DISMISSED by a risk manager; a CONFIRMED one can be CLOSED, and a CONFIRMED,
DISMISSED or CLOSED one reopened (OPEN). Every status or owner change is first
written to `decision_event` as the investigation's event number `event_seq`,
and the row then follows that event with one conditional `UPDATE ... WHERE
finding_id = ? AND event_seq = ?`, which also moves `event_seq` on by one: two
changes at once change it once, and a status never changes without its reason
on record (see `decision_event`).

| Column | Type | Meaning |
|---|---|---|
| `finding_id` | VARCHAR(36) | A UUID made by the app from the finding (above), lower case |
| `target_cohorts` | TEXT | JSON list of the cohort quarters examined, such as the four of 2024 |
| `baseline_cohorts` | TEXT | JSON list of the cohort quarters compared against |
| `as_of_period` | CHAR(6) | The data cut-off the figures were computed at |
| `segment_json` | TEXT | JSON object of the segment filter, dimension to value, in the order the drill-down narrowed it (JSON keeps an object's key order); `{}` for the whole group |
| `metric` | VARCHAR(16) | CDR, PD12, NPL, RECOVERY_RATE or ROLL_RATE |
| `months_on_book` | SMALLINT, null | *m* for a CDR; empty for metrics without one |
| `baseline` | DECIMAL(10,6) | The metric for the baseline group, as a decimal |
| `current_value` | DECIMAL(10,6) | The metric for the target group |
| `delta` | DECIMAL(10,6) | `current_value − baseline` |
| `created_at` | DATETIME | When it was saved, UTC |
| `confluence_page_ids` | TEXT | JSON list of the policy pages linked to it |
| `jira_issue_keys` | TEXT | JSON list of the related Jira issues |
| `status` | VARCHAR(10) | OPEN, CONFIRMED, DISMISSED or CLOSED; OPEN by default |
| `owner_account_id` | VARCHAR(128), null | Atlassian account of the risk manager who owns it; empty until someone takes it |
| `status_changed_by` | VARCHAR(128), null | Account that last changed the status; empty while it has never changed |
| `status_changed_at` | DATETIME, null | When, UTC |
| `created_by` | VARCHAR(128), null | Account that opened it, from the platform's context; empty for a finding saved before v012 |
| `event_seq` | INT | How many status and owner changes it has had: the `seq` of its next event in `decision_event`; 0 by default |

### `finding_action`

A proposed follow-up. Status goes PROPOSED, then APPROVED or REJECTED by a
person; only an APPROVED action becomes a Jira issue (CREATED, with its key).
Primary key `action_id`; index on `finding_id`.

Each status changes only from the one before it, with a conditional `UPDATE ...
WHERE action_id = ? AND status = ?`, so two clicks at once change it once:
PROPOSED to APPROVED (with the approved title and text, assignee and due date) or to REJECTED, and
APPROVED to CREATED (with the key). Before the issue is searched for and
created, `create_started_at` is claimed the same way, `WHERE status =
'APPROVED' AND (create_started_at IS NULL OR create_started_at < ?)`, a minute
back: one of two creates at once goes ahead, and a retry waits until Jira's
search has caught up with an issue whose answer was lost. The `action_id` is
the SHA-256 of the finding id and the draft, written as a version 8 UUID, so a
draft proposed again keeps its first row. `title` to `create_started_at` were added by
`v010_finding_action_drafts`, and `due_date` by `v013_finding_action_due_date`.
After each of these changes the app adds one row to `decision_event`.

| Column | Type | Meaning |
|---|---|---|
| `action_id` | VARCHAR(36) | A UUID made by the app from the finding and the draft |
| `finding_id` | VARCHAR(36) | The finding (`risk_finding.finding_id`), checked in code |
| `description` | TEXT | The follow-up as drafted, then as approved: the issue's description (at most 5,000 characters) |
| `owner_account_id` | VARCHAR(128), null | Atlassian account the work is assigned to, picked when it is approved (Phase 6); the issue's assignee where Jira's create screen takes it |
| `status` | VARCHAR(10) | PROPOSED, APPROVED, REJECTED or CREATED |
| `jira_key` | VARCHAR(32), null | The issue created, once CREATED |
| `approved_by` | VARCHAR(128), null | Account that approved or rejected it |
| `approved_at` | DATETIME, null | When, UTC |
| `title` | VARCHAR(255) | The follow-up's title as drafted, then as approved: the issue's summary |
| `draft` | VARCHAR(24), null | The code draft it came from: POLICY_LIMIT, INCOME_CHECKS, EXCEPTIONS or POLICY_REVIEW |
| `proposed_by` | VARCHAR(128), null | Account that proposed it |
| `proposed_at` | DATETIME, null | When, UTC |
| `create_started_at` | DATETIME, null | When the issue was last searched for and created, UTC: claimed by one create at a time |
| `due_date` | DATE, null | When the follow-up is due, picked when it is approved (Phase 6); the issue's due date where the create screen takes it. Overdue in Remediation once past and not Done in Jira |

### `seed_run`

One row per load of the synthetic book, with the generator settings it used,
so the same book can be told apart from another and a failed load stays
visible. The current run is the one started last. Primary key `run_id`; index
on `started_at`.

| Column | Type | Meaning |
|---|---|---|
| `run_id` | VARCHAR(36) | A UUID made by the app |
| `seed` | INT UNSIGNED | The generator's seed |
| `first_origination_period` | CHAR(6) | First origination month |
| `last_origination_period` | CHAR(6) | Last origination month |
| `as_of_period` | CHAR(6) | The data cut-off |
| `loans_per_month` | INT | Loans booked a month |
| `chunks_total` | SMALLINT | Chunks the run needs: one per cohort quarter, 15 for the default book |
| `status` | VARCHAR(10) | RUNNING, DONE or FAILED |
| `started_at` | DATETIME | When the load was asked for, UTC |
| `finished_at` | DATETIME, null | When the last chunk finished; empty until then |

### `seed_chunk`

One row per chunk of a run, written when the chunk finishes or fails; a chunk
that runs again replaces its row, so a retry never adds one. Primary key
`(run_id, cohort)`.

| Column | Type | Meaning |
|---|---|---|
| `run_id` | VARCHAR(36) | The run (`seed_run.run_id`), checked in code |
| `cohort` | VARCHAR(6) | The cohort quarter the chunk loads |
| `status` | VARCHAR(10) | DONE or FAILED |
| `loans` | INT | Loans written |
| `error` | VARCHAR(512), null | What went wrong, for a FAILED chunk |
| `finished_at` | DATETIME | When it finished or failed, UTC |

### `agent_step`

One row per call of a Credenza agent action in Rovo (Phase 4, task 3), written by
the action's handler after it answers: who asked, which action, the finding it
was about, its outcome, the figures it returned and every number in its answer.
A `save-explanation` row also holds the agent's explanation. Each call is a new
row, so nothing is overwritten; the finding page shows a finding's newest
explanation. Primary key `step_id`; index on `(finding_id, created_at)`; index on
`(account_id, created_at)`.

The finding page checks each number in the explanation against the numbers of
the steps it may draw on (docs/architecture.md, "The checked explanation"):
every step about the finding, by anyone, and the same person's
`get-cohort-curves` and `get-portfolio-overview` steps in the 2 hours before the save. A `save-explanation`
row is never one of them. Text quoted from Jira or Confluence is not kept: a
person wrote it, so a number in it is not a figure. A failure to write a row is
logged and never changes the action's answer.

| Column | Type | Meaning |
|---|---|---|
| `step_id` | VARCHAR(36) | A random UUID made by the app |
| `account_id` | VARCHAR(128) | Atlassian account that asked, from the action's context |
| `action_key` | VARCHAR(32) | The action, such as `explain-cdr-change` or `save-explanation` |
| `finding_id` | VARCHAR(36), null | The finding it was about (`risk_finding.finding_id`), checked in code; empty for the curves |
| `outcome` | VARCHAR(32) | The answer's outcome: READY, REFUSED, PROPOSED, SAVED, ERROR and so on |
| `figures_json` | MEDIUMTEXT | The figures as returned, each with its name, value, what it is about and where it came from (at most 1,000) |
| `numbers_json` | MEDIUMTEXT | Each number in the figures, the summary and the details, written canonically (`1234`, `9.58`), with where it was and the unit it was written in when it had one (`%`, `pp`, `bps`, `x`; at most 5,000). Fields of ids or keys (`pageIds`, `findingId`) are left out |
| `explanation` | TEXT, null | The agent's explanation, on a `save-explanation` row only (at most 4,000 characters) |
| `created_at` | DATETIME | When the action answered, UTC |

### `decision_event`

The decision log (Phase 5, task 1): one row for every change to an
investigation (its status, its owner) or to one of its follow-ups (proposed,
approved, rejected, created), with who, when, from what to what, the reason and
what the investigation held at that moment. Primary key `event_id`; index on
`(finding_id, created_at)`; index on `created_at`.

The table is append-only. The code has one statement that writes it, an INSERT
(`insertEventStatement` in `packages/core/src/sql/decisions.ts`), and none that
updates or deletes a row; `packages/core/test/decisions.test.ts` reads every
source file of core and the app and fails if one appears. A reseed keeps it.

Forge SQL has no transactions, so each event's id is made from what it records,
and the same change written twice is one row (`ON DUPLICATE KEY UPDATE event_id
= event_id`):

- A status or owner change (`kind` STATUS or OWNER) has the id SHA-256 of the
  finding id and `seq`, the investigation's `event_seq` when the change was
  asked for, written as a version 8 UUID. The event is written first, then
  `risk_finding` follows it (`WHERE event_seq = ?`). Of two changes at once,
  one event is stored; the other caller reads back an event that is not theirs
  and is told someone else changed the investigation first. If the app stops
  between the event and the row, the next read or change of the investigation
  finishes the row from the event (`settle`).
- A follow-up's event (`kind` FOLLOW_UP) is written right after the conditional
  UPDATE of `finding_action` changed a row (or the insert made one), and is
  built from that row. Its id is the SHA-256 of the action id and the status
  reached, so a second click or a retry adds nothing. A failure to write it is
  logged and never undoes the follow-up's change; the Activity list then reads
  that change from `finding_action`'s own columns, as it does for follow-ups
  decided before this table existed (`activityOf`). A CREATED event names who
  ran the step that stored the issue's key, and when: usually the approver, or
  whoever used "Create the issue" after a failure.

The Activity list reads an investigation's newest 200 events and shows status
and owner changes in the order of their `seq`, whatever second each was
stamped with.

| Column | Type | Meaning |
|---|---|---|
| `event_id` | VARCHAR(36) | A UUID made by the app from what the event records (above), lower case |
| `finding_id` | VARCHAR(36) | The investigation (`risk_finding.finding_id`), checked in code |
| `action_id` | VARCHAR(36), null | The follow-up (`finding_action.action_id`) for a FOLLOW_UP event, checked in code; empty otherwise |
| `kind` | VARCHAR(16) | STATUS, OWNER or FOLLOW_UP |
| `seq` | INT, null | The number of a STATUS or OWNER event among its investigation's, from 0; empty for a FOLLOW_UP event |
| `from_value` | VARCHAR(128), null | What it was before: a status, an owner's account, a follow-up's status; empty when there was none |
| `to_value` | VARCHAR(128), null | What it became; empty when an owner was removed |
| `actor_account_id` | VARCHAR(128) | Atlassian account that made the change, from the platform's context |
| `reason` | TEXT, null | The reason the person wrote, for a STATUS event (required, at most 2,000 characters); empty otherwise |
| `evidence_json` | TEXT | JSON object of what the event rests on, read by the server, never sent by the page: `pages` (Confluence page ids), `issues` (Jira issue keys), `followUps` (each with its action id, status and issue key) and `explanationStepId` (the newest saved explanation's `agent_step.step_id`). A STATUS event holds all four as the investigation had them then; a FOLLOW_UP event holds the finding's pages and issues and that one follow-up; an OWNER event holds none |
| `created_at` | DATETIME | When the change was made, UTC |

## Metrics

All in [`packages/core/src/metrics`](../packages/core/src/metrics), worked out
in memory from the loan book. The last part of each item says where the stored
tables give the same figure; the tests check that both agree
(`test/rows.test.ts`, and `test/integration/drilldown.test.ts` on the full book
in TiDB).

- **Default**: 90+ days past due or unlikely to pay (EBA definition, simplified).
- **CDR at month *m*** (`cdrAt`): original principal of loans that defaulted at
  or before loan age *m*, over original principal of loans observed for at
  least *m* months. Loans too young are left out, not counted as survivors.
  Count weighting is available. Stored: `cohort_default_agg` for the precomputed
  months; any *m* from `loan_origination` joined to `loan_outcome`
  (`observed_months`, `default_loan_age`).
- **Observed PD12** (`observedPd12`): loans performing at the start of a month
  that default in the next 12 months, over loans performing then, by risk band.
  Compare with `pdAtOrigination` to see whether the scorecard still holds.
  Stored: `loan_origination.first_payment_period` with `loan_outcome`'s
  `default_period` and `terminal_period`.
- **NPL ratio** (`nplRatio`): principal 90+ DPD or defaulted over principal
  outstanding, for one month. Stored: `portfolio_month_agg`,
  `non_performing_principal / outstanding_principal` summed over cohorts.
- **30+ DPD rate** (`delinquencyRate`): principal 30 or more days past due, or
  defaulted, over principal outstanding, for one month. Stored: `portfolio_month_agg`,
  `(dpd30_principal + dpd60_principal + non_performing_principal) / outstanding_principal`
  summed over cohorts; by segment, `portfolio_segment_month_agg`, `dpd30_plus_principal /
  outstanding_principal`.
- **EAD** (`exposureAtDefault`): principal outstanding in the default month.
  Stored: `loan_outcome.ead` by `default_period`, or `portfolio_month_agg.new_default_ead`.
- **Recovery rate and LGD** (`recoveryRate`): cash recovered (collections plus
  debt-sale proceeds) in a fixed window after default, over EAD; LGD is 1 minus
  that. Only defaults with the whole window observed count. Stored: the 12-month
  window only, `loan_outcome.recovered_12m / ead` where
  `recovery_window_complete = 1`; other windows need the monthly rows.
- **Roll rates** (`rollRates`): balance-weighted share of each delinquency
  bucket that moved to each state the next month. Stored: `roll_rate_agg`, each
  `to_*` over `exposure`, summed over the cohorts wanted.
- **Change decomposition** (`cdrChangeBySegment`, or `decomposeChange` from
  grouped counts): for segment *s* with weights *w* (share of exposure) and
  rates *r*, target *T* and baseline *B*: rate effect = *wB(s)* × (*rT(s)* −
  *rB(s)*), mix effect = (*wT(s)* − *wB(s)*) × (*rT(s)* − overall *rT*). They sum
  exactly to the change in overall CDR. Subtracting the overall rate means
  growing a riskier-than-average segment adds to the change and growing a safer
  one reduces it. Stored: the drill-down's counts come from `bucketQuery`
  (`packages/core/src/sql/queries.ts`), a GROUP BY over `loan_origination`
  joined to `loan_outcome`, and give the same path and figures as in memory.

### Emerging risk signals

Three rules in [`packages/core/src/analysis/signals.ts`](../packages/core/src/analysis/signals.ts)
(Phase 7, task 10), pure, over the stored aggregates; every threshold is in `SIGNAL_RULES`. Each signal
is an observed change with its figures, never a cause. Every check is returned, raised or not.

- **Cohort CDR** (`cohortCdrChecks`, `COHORT_CDR`): each year of cohorts against the year before at
  12 months on book (`HEADLINE_MOB`), or, when the newer year hasn't reached 12, at the furthest of
  `AGGREGATE_MOBS` both years have. Raised when its CDR is higher and the two-proportion z-score on
  loan counts (`twoProportionZ`, the drill-down's) is at least 2. Stored: `cohort_default_agg`, the
  curves' rows summed by year (`curveFor`, `pointAt`). On the default book 2024 against 2023 is
  raised (7.88% against 6.21%, z 4.62); 2023 against 2022 is not (z -0.39); 2025 against 2024 at 9
  months is not (z 0.31). At 18 months only 6,000 of 2024's loans are observed, which hides the rise
  (z 0.87), so the rule compares at the headline month rather than the deepest both reached.
- **Segment 30+ DPD** (`segmentDpdChecks`, `SEGMENT_DPD`): each risk band, product and channel
  holding at least 5% of its dimension's principal in the latest month. Raised when its 30+ DPD rate
  rose in each of the last 3 months and by at least 0.50 points in all. The tables keep principal, not
  a count of loans past due, so the run of rises and its size stand in for a z-score. Stored:
  `portfolio_segment_month_agg`, `dpd30_plus_principal / outstanding_principal` summed over cohorts,
  the latest month and the three before (`segmentTrendQuery`, at most 600 rows). On the default book,
  Channel: Web is raised (12.87%, 13.07%, 13.27%, 13.52% from Jul to Oct 2025).
- **Roll rate** (`rollRateCheck`, `ROLL_RATE`): the whole book's share of last month's current
  principal that is 30 to 59 days past due this month, in the latest month, against the mean of the 12
  months before. Raised when it is at least 2 sample standard deviations above that mean. Stored:
  `roll_rate_agg` where `from_bucket = 0`, `to_dpd30 / exposure` summed over cohorts
  (`rollTrendQuery`, 13 months, at most 50 rows). Not raised on the default book (2.06% against
  1.99% ± 0.18 points, z 0.39). `roll_rate_agg` has no segment, so there is no roll rate by segment.

Raised signals are ordered cohort signals first (strongest z first), then segments (largest rise
first), then the roll rate. `signalsFromBook` builds the same inputs from the generated book;
`test/signals.test.ts` and `test/integration/reads.test.ts` hold the reads to it.
