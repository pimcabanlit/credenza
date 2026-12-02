// What the decision log's tests share: ids made as the app makes them, and an investigation's row.

import { createHash } from 'node:crypto';
import type { EventRow } from '../../src/sql/decisions';
import { insertFindingStatement, type FindingInput, type FindingRow } from '../../src/sql/findings';
import type { Statement } from '../../src/sql/queries';

/** SHA-256 written as a version 8 UUID, as the app's `uuidFor`. */
export function idFor(text: string): string {
  const h = createHash('sha256').update(text).digest('hex');
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export const FINDING_ID = 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1';

export const INPUT: FindingInput = {
  targetCohorts: ['2024Q1', '2024Q2', '2024Q3', '2024Q4'],
  baselineCohorts: ['2023Q1', '2023Q2', '2023Q3', '2023Q4'],
  asOfPeriod: '202510',
  segment: { channel: 'WEBI', riskBand: 'C', incomeVerified: 'NVRF' },
  metric: 'CDR',
  monthsOnBook: 12,
  baseline: 0.1817,
  current: 0.2775,
};

export const saveFinding = (findingId = FINDING_ID, createdBy: string | null = 'acc-1') => insertFindingStatement(findingId, INPUT, '2026-12-01 02:00:00', createdBy);

/** The row an insert of `risk_finding` makes, with v012's columns at their defaults. */
export function findingRowOf(s: Statement): FindingRow {
  const [finding_id, target_cohorts, baseline_cohorts, as_of_period, segment_json, metric, months_on_book, baseline, current_value, delta, created_at, confluence_page_ids, jira_issue_keys, created_by] = s.params as unknown as [
    string, string, string, string, string, string, number | null, string, string, string, string, string, string, string | null,
  ];
  return { finding_id, target_cohorts, baseline_cohorts, as_of_period, segment_json, metric, months_on_book, baseline, current_value, delta, created_at, confluence_page_ids, jira_issue_keys, created_by, status: 'OPEN', owner_account_id: null, status_changed_by: null, status_changed_at: null, event_seq: 0 };
}

/** The row an insert of `decision_event` makes. */
export function eventRowOf(s: Statement): EventRow {
  const [event_id, finding_id, action_id, kind, seq, from_value, to_value, actor_account_id, reason, evidence_json, created_at] = s.params as unknown as [
    string, string, string | null, string, number | null, string | null, string | null, string, string | null, string, string,
  ];
  return { event_id, finding_id, action_id, kind, seq, from_value, to_value, actor_account_id, reason, evidence_json, created_at };
}
