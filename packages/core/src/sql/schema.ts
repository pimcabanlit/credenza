/**
 * Forge SQL schema, as ordered migrations.
 *
 * Forge SQL is MySQL-compatible (TiDB) and has no foreign keys, so the
 * relationships below are enforced in code. JSON is stored as TEXT and parsed
 * in code, because Forge warns that the JSON type may not be supported later.
 * Each migration runs once; add new ones at the end and never edit one that has
 * shipped. A later column is added by an `ALTER TABLE ... ADD COLUMN IF NOT
 * EXISTS` migration of its own. In the Forge app these are enqueued with
 * `migrationRunner.enqueue(name, sql)` from `@forge/sql`.
 *
 * The app stores what the investigation reads, not the monthly tape: one
 * origination row and one outcome row per loan, CDR by cohort and segment,
 * and portfolio totals and roll-rate flows by cohort and month. The tape
 * layout is in docs/data-model.md, for lenders who bring their own data.
 */
export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    name: 'v001_create_loan_origination',
    sql: `CREATE TABLE IF NOT EXISTS loan_origination (
  loan_id VARCHAR(16) NOT NULL PRIMARY KEY,
  cohort VARCHAR(6) NOT NULL,
  origination_date DATE NOT NULL,
  first_payment_period CHAR(6) NOT NULL,
  maturity_period CHAR(6) NOT NULL,
  product VARCHAR(12) NOT NULL,
  original_principal DECIMAL(14,2) NOT NULL,
  interest_rate DECIMAL(6,4) NOT NULL,
  term_months SMALLINT NOT NULL,
  risk_band CHAR(1) NOT NULL,
  pd_at_origination DECIMAL(6,4) NOT NULL,
  credit_score SMALLINT NOT NULL,
  dti DECIMAL(5,2) NOT NULL,
  dti_band VARCHAR(8) NOT NULL,
  monthly_income DECIMAL(12,2) NOT NULL,
  income_verified CHAR(4) NOT NULL,
  employment_status VARCHAR(16) NOT NULL,
  channel CHAR(4) NOT NULL,
  region VARCHAR(32) NOT NULL,
  customer_type VARCHAR(10) NOT NULL,
  policy_version VARCHAR(16) NOT NULL,
  exception_ref VARCHAR(32) NULL,
  KEY idx_origination_cohort (cohort)
)`,
  },
  {
    name: 'v002_create_loan_outcome',
    sql: `CREATE TABLE IF NOT EXISTS loan_outcome (
  loan_id VARCHAR(16) NOT NULL PRIMARY KEY,
  cohort VARCHAR(6) NOT NULL,
  observed_months SMALLINT NOT NULL,
  last_observed_period CHAR(6) NOT NULL,
  default_period CHAR(6) NULL,
  default_loan_age SMALLINT NULL,
  ead DECIMAL(14,2) NOT NULL,
  recovered_12m DECIMAL(14,2) NOT NULL,
  recovery_window_complete TINYINT NOT NULL,
  terminal_code VARCHAR(12) NULL,
  terminal_period CHAR(6) NULL,
  KEY idx_outcome_cohort (cohort, observed_months)
)`,
  },
  {
    name: 'v003_create_cohort_default_agg',
    sql: `CREATE TABLE IF NOT EXISTS cohort_default_agg (
  cohort VARCHAR(6) NOT NULL,
  dimension VARCHAR(16) NOT NULL,
  segment VARCHAR(32) NOT NULL,
  months_on_book SMALLINT NOT NULL,
  loans INT NOT NULL,
  exposure DECIMAL(16,2) NOT NULL,
  defaults INT NOT NULL,
  defaulted_exposure DECIMAL(16,2) NOT NULL,
  cdr DECIMAL(8,6) NOT NULL,
  PRIMARY KEY (cohort, dimension, segment, months_on_book)
)`,
  },
  {
    name: 'v004_create_portfolio_month_agg',
    sql: `CREATE TABLE IF NOT EXISTS portfolio_month_agg (
  cohort VARCHAR(6) NOT NULL,
  period CHAR(6) NOT NULL,
  loans_outstanding INT NOT NULL,
  outstanding_principal DECIMAL(16,2) NOT NULL,
  dpd30_principal DECIMAL(16,2) NOT NULL,
  dpd60_principal DECIMAL(16,2) NOT NULL,
  non_performing_principal DECIMAL(16,2) NOT NULL,
  new_defaults INT NOT NULL,
  new_default_ead DECIMAL(16,2) NOT NULL,
  recovered DECIMAL(16,2) NOT NULL,
  PRIMARY KEY (cohort, period)
)`,
  },
  {
    name: 'v005_create_roll_rate_agg',
    sql: `CREATE TABLE IF NOT EXISTS roll_rate_agg (
  cohort VARCHAR(6) NOT NULL,
  period CHAR(6) NOT NULL,
  from_bucket TINYINT NOT NULL,
  exposure DECIMAL(16,2) NOT NULL,
  to_current DECIMAL(16,2) NOT NULL,
  to_dpd30 DECIMAL(16,2) NOT NULL,
  to_dpd60 DECIMAL(16,2) NOT NULL,
  to_default DECIMAL(16,2) NOT NULL,
  to_paid_off DECIMAL(16,2) NOT NULL,
  PRIMARY KEY (cohort, period, from_bucket)
)`,
  },
  {
    name: 'v006_create_risk_finding',
    sql: `CREATE TABLE IF NOT EXISTS risk_finding (
  finding_id VARCHAR(36) NOT NULL PRIMARY KEY,
  target_cohorts TEXT NOT NULL,
  baseline_cohorts TEXT NOT NULL,
  as_of_period CHAR(6) NOT NULL,
  segment_json TEXT NOT NULL,
  metric VARCHAR(16) NOT NULL,
  months_on_book SMALLINT NULL,
  baseline DECIMAL(10,6) NOT NULL,
  current_value DECIMAL(10,6) NOT NULL,
  delta DECIMAL(10,6) NOT NULL,
  created_at DATETIME NOT NULL,
  confluence_page_ids TEXT NOT NULL,
  jira_issue_keys TEXT NOT NULL,
  KEY idx_finding_created (created_at)
)`,
  },
  {
    name: 'v007_create_finding_action',
    sql: `CREATE TABLE IF NOT EXISTS finding_action (
  action_id VARCHAR(36) NOT NULL PRIMARY KEY,
  finding_id VARCHAR(36) NOT NULL,
  description TEXT NOT NULL,
  owner_account_id VARCHAR(128) NULL,
  status VARCHAR(10) NOT NULL,
  jira_key VARCHAR(32) NULL,
  approved_by VARCHAR(128) NULL,
  approved_at DATETIME NULL,
  KEY idx_action_finding (finding_id)
)`,
  },
  {
    name: 'v008_create_seed_run',
    sql: `CREATE TABLE IF NOT EXISTS seed_run (
  run_id VARCHAR(36) NOT NULL PRIMARY KEY,
  seed INT UNSIGNED NOT NULL,
  first_origination_period CHAR(6) NOT NULL,
  last_origination_period CHAR(6) NOT NULL,
  as_of_period CHAR(6) NOT NULL,
  loans_per_month INT NOT NULL,
  chunks_total SMALLINT NOT NULL,
  status VARCHAR(10) NOT NULL,
  started_at DATETIME NOT NULL,
  finished_at DATETIME NULL,
  KEY idx_seed_run_started (started_at)
)`,
  },
  {
    name: 'v009_create_seed_chunk',
    sql: `CREATE TABLE IF NOT EXISTS seed_chunk (
  run_id VARCHAR(36) NOT NULL,
  cohort VARCHAR(6) NOT NULL,
  status VARCHAR(10) NOT NULL,
  loans INT NOT NULL,
  error VARCHAR(512) NULL,
  finished_at DATETIME NOT NULL,
  PRIMARY KEY (run_id, cohort)
)`,
  },
  {
    // Phase 3, task 7: an issue needs a summary as well as a description, a draft proposed twice must
    // stay one row (its id comes from the finding and the draft), and the card says who proposed it
    // and when. `IF NOT EXISTS` makes a rerun after a partial failure safe.
    name: 'v010_finding_action_drafts',
    sql: `ALTER TABLE finding_action
  ADD COLUMN IF NOT EXISTS title VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS draft VARCHAR(24) NULL,
  ADD COLUMN IF NOT EXISTS proposed_by VARCHAR(128) NULL,
  ADD COLUMN IF NOT EXISTS proposed_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS create_started_at DATETIME NULL`,
  },
  {
    // Phase 4, task 3: one row per call of a Credenza agent action, with the figures and numbers it
    // returned, so the finding page can check the agent's saved explanation against them.
    name: 'v011_create_agent_step',
    sql: `CREATE TABLE IF NOT EXISTS agent_step (
  step_id VARCHAR(36) NOT NULL PRIMARY KEY,
  account_id VARCHAR(128) NOT NULL,
  action_key VARCHAR(32) NOT NULL,
  finding_id VARCHAR(36) NULL,
  outcome VARCHAR(32) NOT NULL,
  figures_json MEDIUMTEXT NOT NULL,
  numbers_json MEDIUMTEXT NOT NULL,
  explanation TEXT NULL,
  created_at DATETIME NOT NULL,
  KEY idx_step_finding (finding_id, created_at),
  KEY idx_step_account (account_id, created_at)
)`,
  },
  {
    // Phase 5, task 1: a finding is an investigation with a status, an owner and who opened it.
    // Findings saved before read as OPEN from the default. `event_seq` counts its status and owner
    // changes: the number of its next event in decision_event.
    name: 'v012_investigation_status',
    sql: `ALTER TABLE risk_finding
  ADD COLUMN IF NOT EXISTS status VARCHAR(10) NOT NULL DEFAULT 'OPEN',
  ADD COLUMN IF NOT EXISTS owner_account_id VARCHAR(128) NULL,
  ADD COLUMN IF NOT EXISTS status_changed_by VARCHAR(128) NULL,
  ADD COLUMN IF NOT EXISTS status_changed_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS created_by VARCHAR(128) NULL,
  ADD COLUMN IF NOT EXISTS event_seq INT NOT NULL DEFAULT 0`,
  },
  {
    // Phase 5, task 1: a follow-up's due date, for Phase 6's remediation. Forge SQL takes one statement
    // per migration, so each table's change is a migration of its own.
    name: 'v013_finding_action_due_date',
    sql: `ALTER TABLE finding_action
  ADD COLUMN IF NOT EXISTS due_date DATE NULL`,
  },
  {
    // Phase 5, task 1: the audit log, one row per change to an investigation or one of its follow-ups.
    // Append-only: the code has one INSERT for it and no UPDATE or DELETE (test/decisions.test.ts).
    name: 'v014_create_decision_event',
    sql: `CREATE TABLE IF NOT EXISTS decision_event (
  event_id VARCHAR(36) NOT NULL PRIMARY KEY,
  finding_id VARCHAR(36) NOT NULL,
  action_id VARCHAR(36) NULL,
  kind VARCHAR(16) NOT NULL,
  seq INT NULL,
  from_value VARCHAR(128) NULL,
  to_value VARCHAR(128) NULL,
  actor_account_id VARCHAR(128) NOT NULL,
  reason TEXT NULL,
  evidence_json TEXT NOT NULL,
  created_at DATETIME NOT NULL,
  KEY idx_event_finding (finding_id, created_at),
  KEY idx_event_created (created_at)
)`,
  },
  {
    // Phase 7, task 8: one cohort's month by one segment of risk band, product or channel, for the portfolio
    // overview's exposure by segment and the emerging risk signals. A book table: the seed writes it with the rest.
    name: 'v015_create_portfolio_segment_month_agg',
    sql: `CREATE TABLE IF NOT EXISTS portfolio_segment_month_agg (
  cohort VARCHAR(6) NOT NULL,
  period CHAR(6) NOT NULL,
  dimension VARCHAR(16) NOT NULL,
  segment VARCHAR(32) NOT NULL,
  loans_outstanding INT NOT NULL,
  outstanding_principal DECIMAL(16,2) NOT NULL,
  dpd30_plus_principal DECIMAL(16,2) NOT NULL,
  non_performing_principal DECIMAL(16,2) NOT NULL,
  new_defaults INT NOT NULL,
  new_default_ead DECIMAL(16,2) NOT NULL,
  PRIMARY KEY (cohort, period, dimension, segment),
  KEY idx_segment_month_period (period, dimension)
)`,
  },
];

/** Tables a reseed empties: the book and everything built from it. Findings and actions are kept. */
export const DATA_TABLES = [
  'loan_origination',
  'loan_outcome',
  'cohort_default_agg',
  'portfolio_month_agg',
  'roll_rate_agg',
  'portfolio_segment_month_agg',
] as const;

/** Every table the migrations create. The seed run log, the agent's steps and the decision log are kept across reseeds, like the findings. */
export const TABLES = [...DATA_TABLES, 'risk_finding', 'finding_action', 'seed_run', 'seed_chunk', 'agent_step', 'decision_event'] as const;
