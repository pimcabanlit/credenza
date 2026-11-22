/**
 * Forge SQL schema, as ordered migrations.
 *
 * Forge SQL is MySQL-compatible (TiDB) and has no foreign keys, so the
 * relationships below are enforced in code. Each migration runs once; add new
 * ones at the end and never edit one that has shipped. In the Forge app these
 * are enqueued with `migrationRunner.enqueue(name, sql)` from `@forge/sql`.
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
  monthly_income DECIMAL(12,2) NOT NULL,
  income_verified CHAR(4) NOT NULL,
  employment_status VARCHAR(16) NOT NULL,
  channel CHAR(4) NOT NULL,
  region VARCHAR(32) NOT NULL,
  customer_type VARCHAR(10) NOT NULL,
  policy_version VARCHAR(16) NOT NULL,
  exception_ref VARCHAR(32) NULL,
  KEY idx_origination_cohort (cohort),
  KEY idx_origination_segment (risk_band, channel, policy_version)
)`,
  },
  {
    name: 'v002_create_loan_performance_month',
    sql: `CREATE TABLE IF NOT EXISTS loan_performance_month (
  loan_id VARCHAR(16) NOT NULL,
  period CHAR(6) NOT NULL,
  loan_age SMALLINT NOT NULL,
  current_principal DECIMAL(14,2) NOT NULL,
  scheduled_payment DECIMAL(14,2) NOT NULL,
  amount_paid DECIMAL(14,2) NOT NULL,
  days_past_due SMALLINT NOT NULL,
  dpd_bucket TINYINT NOT NULL,
  arrears_balance DECIMAL(14,2) NOT NULL,
  account_status CHAR(4) NOT NULL,
  default_reason CHAR(4) NULL,
  zero_balance_code VARCHAR(12) NULL,
  removal_principal DECIMAL(14,2) NULL,
  sale_proceeds DECIMAL(14,2) NULL,
  recovered_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  recovery_stage VARCHAR(12) NULL,
  PRIMARY KEY (loan_id, period),
  KEY idx_performance_period (period, account_status)
)`,
  },
  {
    name: 'v003_create_loan_event',
    sql: `CREATE TABLE IF NOT EXISTS loan_event (
  loan_id VARCHAR(16) NOT NULL,
  period CHAR(6) NOT NULL,
  event_type VARCHAR(20) NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  default_reason CHAR(4) NULL,
  PRIMARY KEY (loan_id, period, event_type),
  KEY idx_event_type_period (event_type, period)
)`,
  },
  {
    name: 'v004_create_cohort_default_agg',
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
    name: 'v005_create_risk_finding',
    sql: `CREATE TABLE IF NOT EXISTS risk_finding (
  finding_id VARCHAR(36) NOT NULL PRIMARY KEY,
  cohort VARCHAR(6) NOT NULL,
  segment_json JSON NOT NULL,
  metric VARCHAR(16) NOT NULL,
  months_on_book SMALLINT NULL,
  baseline DECIMAL(10,6) NOT NULL,
  current_value DECIMAL(10,6) NOT NULL,
  delta DECIMAL(10,6) NOT NULL,
  created_at DATETIME NOT NULL,
  confluence_page_ids JSON NOT NULL,
  jira_issue_keys JSON NOT NULL,
  KEY idx_finding_cohort (cohort, created_at)
)`,
  },
  {
    name: 'v006_create_finding_action',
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
];

/** Table names, in the order a reset should truncate them. */
export const TABLES = [
  'finding_action',
  'risk_finding',
  'cohort_default_agg',
  'loan_event',
  'loan_performance_month',
  'loan_origination',
] as const;
