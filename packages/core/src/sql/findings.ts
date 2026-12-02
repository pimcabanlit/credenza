/**
 * Findings (`risk_finding`): a quantitative finding with every input that produced it, saved from the
 * investigation and read back as saved. A stored finding's figures are never recomputed; the reads
 * here only check whether the book loaded now still has the finding's segment.
 *
 * No database import, as in `queries.ts`: these are statements with bound parameters. The finding's id
 * is made by the caller (the app hashes `findingKey` with SHA-256), because core has no crypto.
 */
import type { SegmentFilter } from '../analysis/segments';
import { SEGMENT_DIMENSIONS, type InvestigationStatus, type Period, type SegmentDimension } from '../types';
import { DIMENSION_COLUMNS, limitClause, sqlNumber, validCohorts, type Statement } from './queries';
import type { SqlValue } from './rows';

/** The metrics a finding may hold (docs/data-model.md, `risk_finding.metric`). */
export const FINDING_METRICS = ['CDR', 'PD12', 'NPL', 'RECOVERY_RATE', 'ROLL_RATE'] as const;
export type FindingMetric = (typeof FINDING_METRICS)[number];

/** `risk_finding`'s figures are DECIMAL(10,6). */
const SCALE = 1e6;
const round6 = (x: number): number => Math.round(x * SCALE) / SCALE;

/** The figures and inputs of a finding, before it is saved. */
export interface FindingInput {
  targetCohorts: string[];
  baselineCohorts: string[];
  asOfPeriod: Period;
  /**
   * The segment, dimension to value, in the order the drill-down narrowed it (JSON keeps an object's
   * key order); `{}` for the whole group.
   */
  segment: SegmentFilter;
  metric: FindingMetric;
  /** *m* for a CDR; null for a metric without one. */
  monthsOnBook: number | null;
  /** The metric for the baseline group and for the target group, as decimals. */
  baseline: number;
  current: number;
}

/** A finding as stored. */
export interface Finding extends FindingInput {
  findingId: string;
  /** `current - baseline`, as stored. */
  delta: number;
  /** When it was saved, UTC, `YYYY-MM-DD HH:MM:SS`. */
  createdAt: string;
  confluencePageIds: string[];
  jiraIssueKeys: string[];
  /** Where the investigation stands; a finding saved before v012 is OPEN. */
  status: InvestigationStatus;
  /** The risk manager who owns it; null until someone takes it. */
  ownerAccountId: string | null;
  /** Who last changed the status, and when (UTC); null while it has never changed. */
  statusChangedBy: string | null;
  statusChangedAt: string | null;
  /** Who opened it; null for a finding saved before v012. */
  createdBy: string | null;
  /** How many status and owner changes it has had: the number of its next event (`decisions.ts`). */
  eventSeq: number;
}

/** The statuses an investigation may have (docs/data-model.md, `risk_finding.status`). */
export const INVESTIGATION_STATUSES: readonly InvestigationStatus[] = ['OPEN', 'CONFIRMED', 'DISMISSED', 'CLOSED'];

const PERIOD = /^\d{4}(0[1-9]|1[0-2])$/;
const FINDING_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A finding id as the app makes them: a UUID, lower case. */
export const isFindingId = (value: unknown): value is string => typeof value === 'string' && FINDING_ID.test(value);

function checkSegment(segment: SegmentFilter): SegmentFilter {
  for (const [dimension, value] of Object.entries(segment)) {
    if (!(SEGMENT_DIMENSIONS as readonly string[]).includes(dimension)) throw new Error(`Unknown dimension "${dimension}"`);
    if (typeof value !== 'string' || value === '' || value.length > 32) throw new Error(`Invalid segment value for ${dimension}`);
  }
  return segment;
}

/** The input checked, with its figures rounded as the table stores them. */
export function checkFinding(input: FindingInput): FindingInput {
  if (!PERIOD.test(input.asOfPeriod)) throw new Error(`Invalid period "${input.asOfPeriod}"`);
  if (!(FINDING_METRICS as readonly string[]).includes(input.metric)) throw new Error(`Unknown metric "${input.metric}"`);
  if (input.monthsOnBook !== null && (!Number.isInteger(input.monthsOnBook) || input.monthsOnBook < 1)) {
    throw new Error('monthsOnBook must be a positive integer or null');
  }
  for (const x of [input.baseline, input.current]) if (!Number.isFinite(x)) throw new Error('A finding needs finite figures');
  return {
    targetCohorts: validCohorts(input.targetCohorts),
    baselineCohorts: validCohorts(input.baselineCohorts),
    asOfPeriod: input.asOfPeriod,
    segment: checkSegment(input.segment),
    metric: input.metric,
    monthsOnBook: input.monthsOnBook,
    baseline: round6(input.baseline),
    current: round6(input.current),
  };
}

/**
 * Everything that makes a finding what it is, as one string: the same inputs and figures give the
 * same key, so the app's id made from it is the same, and saving twice stores one row. A book loaded
 * with other settings gives other figures, and so a new finding.
 */
export function findingKey(input: FindingInput): string {
  const f = checkFinding(input);
  return JSON.stringify([
    f.targetCohorts,
    f.baselineCohorts,
    f.asOfPeriod,
    Object.entries(f.segment),
    f.metric,
    f.monthsOnBook,
    f.baseline.toFixed(6),
    f.current.toFixed(6),
  ]);
}

/** The columns a save writes; the rest take their defaults (OPEN, no owner, no change yet). */
const INSERT_COLUMNS = [
  'finding_id',
  'target_cohorts',
  'baseline_cohorts',
  'as_of_period',
  'segment_json',
  'metric',
  'months_on_book',
  'baseline',
  'current_value',
  'delta',
  'created_at',
  'confluence_page_ids',
  'jira_issue_keys',
  'created_by',
] as const;

const COLUMNS = [...INSERT_COLUMNS, 'status', 'owner_account_id', 'status_changed_by', 'status_changed_at', 'event_seq'] as const;

const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;

/**
 * Saves a finding once. A second save of the same finding (the same id) changes nothing: `ON DUPLICATE
 * KEY UPDATE` of the key to itself, which, unlike `INSERT IGNORE`, still fails on anything but a
 * duplicate key. Drivers report the found row differently (mysql2 counts it, MySQL's default doesn't),
 * so whether this save made the row is read from the row's `created_at`, not from the count. The
 * links start empty; the Explain step fills them. `createdBy` is who opened it, from the platform's
 * context; a finding saved again keeps who saved it first.
 */
export function insertFindingStatement(findingId: string, input: FindingInput, createdAt: string, createdBy: string | null = null): Statement {
  if (!isFindingId(findingId)) throw new Error('Invalid finding id');
  if (createdBy !== null && !ACCOUNT_ID.test(createdBy)) throw new Error('Invalid account id');
  const f = checkFinding(input);
  const params: SqlValue[] = [
    findingId,
    JSON.stringify(f.targetCohorts),
    JSON.stringify(f.baselineCohorts),
    f.asOfPeriod,
    JSON.stringify(f.segment),
    f.metric,
    f.monthsOnBook,
    f.baseline.toFixed(6),
    f.current.toFixed(6),
    (f.current - f.baseline).toFixed(6),
    createdAt,
    '[]',
    '[]',
    createdBy,
  ];
  return {
    query: `INSERT INTO risk_finding (${INSERT_COLUMNS.join(', ')}) VALUES (${INSERT_COLUMNS.map(() => '?').join(', ')})
ON DUPLICATE KEY UPDATE finding_id = finding_id`,
    params,
  };
}

/** One finding by its id. */
export function findingQuery(findingId: string): Statement {
  if (!isFindingId(findingId)) throw new Error('Invalid finding id');
  return { query: `SELECT ${COLUMNS.join(', ')} FROM risk_finding WHERE finding_id = ? ${limitClause(1)}`, params: [findingId] };
}

/** The most findings read by id at once: Remediation's follow-ups, at most 100, name at most 100. */
export const MAX_FINDINGS_BY_ID = 100;

/** The findings with these ids (each checked, duplicates dropped), in no set order. */
export function findingsByIdQuery(findingIds: readonly string[]): Statement {
  const ids = [...new Set(findingIds)];
  if (ids.length === 0 || ids.length > MAX_FINDINGS_BY_ID || !ids.every(isFindingId)) throw new Error('Invalid list of finding ids');
  return { query: `SELECT ${COLUMNS.join(', ')} FROM risk_finding WHERE finding_id IN (${ids.map(() => '?').join(', ')}) LIMIT ${ids.length}`, params: ids };
}

/** The most findings the Findings section lists; it says when there are more. */
export const MAX_FINDINGS_LISTED = 100;

/** The newest findings first, one row past the cap so the caller can tell there are more. */
export function listFindingsQuery(): Statement {
  return {
    query: `SELECT ${COLUMNS.join(', ')} FROM risk_finding ORDER BY created_at DESC, finding_id ${limitClause(MAX_FINDINGS_LISTED)}`,
    params: [],
  };
}

/** A row of `risk_finding`, as Forge SQL returns it (DECIMAL and DATETIME as text). */
export interface FindingRow {
  finding_id: string;
  target_cohorts: string;
  baseline_cohorts: string;
  as_of_period: string;
  segment_json: string;
  metric: string;
  months_on_book: number | string | null;
  baseline: number | string;
  current_value: number | string;
  delta: number | string;
  created_at: string;
  confluence_page_ids: string;
  jira_issue_keys: string;
  created_by?: string | null;
  status?: string;
  owner_account_id?: string | null;
  status_changed_by?: string | null;
  status_changed_at?: string | null;
  event_seq?: number | string;
}

function jsonList(text: string, column: string): string[] {
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) throw new Error(`${column} is not a list of text`);
  return value as string[];
}

function jsonSegment(text: string): SegmentFilter {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('segment_json is not an object');
  return checkSegment(value as SegmentFilter);
}

/** A stored row, checked. A row that doesn't hold what the table promises is refused, not guessed at. */
export function parseFinding(row: FindingRow): Finding {
  const metric = String(row.metric);
  if (!(FINDING_METRICS as readonly string[]).includes(metric)) throw new Error(`Unknown metric "${metric}"`);
  const status = String(row.status ?? 'OPEN') as InvestigationStatus;
  if (!INVESTIGATION_STATUSES.includes(status)) throw new Error(`Unknown status "${String(row.status)}"`);
  const orNull = (v: unknown) => (v === null || v === undefined ? null : String(v));
  const eventSeq = sqlNumber(row.event_seq ?? 0, 'event_seq');
  if (!Number.isInteger(eventSeq) || eventSeq < 0) throw new Error('event_seq is not a count');
  return {
    findingId: String(row.finding_id),
    targetCohorts: validCohorts(jsonList(row.target_cohorts, 'target_cohorts')),
    baselineCohorts: validCohorts(jsonList(row.baseline_cohorts, 'baseline_cohorts')),
    asOfPeriod: String(row.as_of_period),
    segment: jsonSegment(row.segment_json),
    metric: metric as FindingMetric,
    monthsOnBook: row.months_on_book === null ? null : sqlNumber(row.months_on_book, 'months_on_book'),
    baseline: sqlNumber(row.baseline, 'baseline'),
    current: sqlNumber(row.current_value, 'current_value'),
    delta: sqlNumber(row.delta, 'delta'),
    createdAt: String(row.created_at).replace('T', ' ').slice(0, 19),
    confluencePageIds: jsonList(row.confluence_page_ids, 'confluence_page_ids'),
    jiraIssueKeys: jsonList(row.jira_issue_keys, 'jira_issue_keys'),
    status,
    ownerAccountId: orNull(row.owner_account_id),
    statusChangedBy: orNull(row.status_changed_by),
    statusChangedAt: orNull(row.status_changed_at)?.replace('T', ' ').slice(0, 19) ?? null,
    createdBy: orNull(row.created_by),
    eventSeq,
  };
}

/** `listFindingsQuery`'s rows: at most the cap, and whether there were more. */
export function parseFindingList(rows: readonly FindingRow[]): { findings: Finding[]; more: boolean } {
  return { findings: rows.slice(0, MAX_FINDINGS_LISTED).map(parseFinding), more: rows.length > MAX_FINDINGS_LISTED };
}

/**
 * How many loans of `cohorts` fall in the segment and were observed for at least `monthsOnBook`
 * months: the loans a CDR at that month counts. A finding whose segment has none in the book loaded
 * now says so. One row.
 */
export function segmentLoansQuery(cohorts: readonly string[], segment: SegmentFilter, monthsOnBook: number): Statement {
  if (!Number.isInteger(monthsOnBook) || monthsOnBook < 1) throw new Error('monthsOnBook must be a positive integer');
  const cs = validCohorts(cohorts);
  // checkSegment refuses any dimension outside the whitelist, so only DIMENSION_COLUMNS' names reach the text.
  const entries = Object.entries(checkSegment(segment)) as [SegmentDimension, string][];
  const where = [`o.cohort IN (${cs.map(() => '?').join(', ')})`, 'r.observed_months >= ?', ...entries.map(([d]) => `o.${DIMENSION_COLUMNS[d]} = ?`)];
  return {
    query: `SELECT COUNT(*) AS loans
FROM loan_origination o JOIN loan_outcome r ON r.loan_id = o.loan_id
WHERE ${where.join(' AND ')}`,
    params: [...cs, monthsOnBook, ...entries.map(([, v]) => v)],
  };
}

export const parseSegmentLoans = (rows: readonly { loans: number | string }[]): number => {
  if (rows.length !== 1) throw new Error(`Expected one row of loans, got ${rows.length}`);
  return sqlNumber(rows[0]!.loans, 'loans');
};

const PAGE_ID = /^\d{1,20}$/;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,30}-\d{1,10}$/;

/** The most policy pages and Jira issues a finding keeps links to. */
export const MAX_FINDING_PAGES = 25;
export const MAX_FINDING_ISSUES = 50;

/** A finding's links: the Confluence page ids and Jira issue keys the Explain step found. */
export interface FindingLinks {
  confluencePageIds: string[];
  jiraIssueKeys: string[];
}

const ordered = (values: Iterable<string>, cap: number) => [...new Set(values)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).slice(0, cap);

/**
 * The links to store after an Explain: what is stored, plus what this viewer found, in order and
 * capped, or null when nothing changes. Links are only added, never dropped, because each viewer
 * searches as themself: someone who can't see a page must not take it off the finding for everyone.
 * Ids and keys that aren't Confluence's or Jira's shape are refused.
 */
export function mergedLinks(stored: FindingLinks, found: FindingLinks): FindingLinks | null {
  for (const id of found.confluencePageIds) if (!PAGE_ID.test(id)) throw new Error(`Not a page id: "${id}"`);
  for (const key of found.jiraIssueKeys) if (!ISSUE_KEY.test(key)) throw new Error(`Not an issue key: "${key}"`);
  const next = {
    confluencePageIds: ordered([...stored.confluencePageIds, ...found.confluencePageIds], MAX_FINDING_PAGES),
    jiraIssueKeys: ordered([...stored.jiraIssueKeys, ...found.jiraIssueKeys], MAX_FINDING_ISSUES),
  };
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
  return same(next.confluencePageIds, ordered(stored.confluencePageIds, MAX_FINDING_PAGES)) && same(next.jiraIssueKeys, ordered(stored.jiraIssueKeys, MAX_FINDING_ISSUES))
    ? null
    : next;
}

/** Writes a finding's links. Its figures are never touched, and running it twice gives the same row. */
export function updateFindingLinksStatement(findingId: string, links: FindingLinks): Statement {
  if (!isFindingId(findingId)) throw new Error('Invalid finding id');
  if (links.confluencePageIds.some((id) => !PAGE_ID.test(id)) || links.confluencePageIds.length > MAX_FINDING_PAGES) throw new Error('Invalid page ids');
  if (links.jiraIssueKeys.some((k) => !ISSUE_KEY.test(k)) || links.jiraIssueKeys.length > MAX_FINDING_ISSUES) throw new Error('Invalid issue keys');
  return {
    query: 'UPDATE risk_finding SET confluence_page_ids = ?, jira_issue_keys = ? WHERE finding_id = ?',
    params: [JSON.stringify(links.confluencePageIds), JSON.stringify(links.jiraIssueKeys), findingId],
  };
}
