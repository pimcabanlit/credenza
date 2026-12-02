// Findings' statements and rows (src/sql/findings.ts): what is stored, how a row is read back and
// checked, the key that makes a second save the same finding, and the segment's loan count. The same
// statements run on TiDB in test/integration/findings.test.ts.

import { describe, expect, it } from 'vitest';
import {
  checkFinding,
  findingKey,
  findingQuery,
  insertFindingStatement,
  isFindingId,
  listFindingsQuery,
  MAX_FINDING_ISSUES,
  MAX_FINDINGS_LISTED,
  mergedLinks,
  parseFinding,
  parseFindingList,
  parseSegmentLoans,
  segmentLoansQuery,
  updateFindingLinksStatement,
  type FindingInput,
  type FindingRow,
  findingsByIdQuery,
} from '../src/sql/findings';

const ID = '0f3c2a1b-9d8e-4c7b-a6f5-e4d3c2b1a090';
const input: FindingInput = {
  targetCohorts: ['2024Q4', '2024Q1', '2024Q2', '2024Q3'],
  baselineCohorts: ['2023Q1', '2023Q2', '2023Q3', '2023Q4'],
  asOfPeriod: '202510',
  segment: { channel: 'WEBI', riskBand: 'C', incomeVerified: 'NVRF' },
  metric: 'CDR',
  monthsOnBook: 12,
  baseline: 0.18170123456,
  current: 0.27751,
};

const row = (over: Partial<FindingRow> = {}): FindingRow => ({
  finding_id: ID,
  target_cohorts: '["2024Q1","2024Q2","2024Q3","2024Q4"]',
  baseline_cohorts: '["2023Q1","2023Q2","2023Q3","2023Q4"]',
  as_of_period: '202510',
  segment_json: '{"channel":"WEBI","riskBand":"C","incomeVerified":"NVRF"}',
  metric: 'CDR',
  months_on_book: 12,
  baseline: '0.181701',
  current_value: '0.277510',
  delta: '0.095809',
  created_at: '2026-11-30 07:50:12',
  confluence_page_ids: '[]',
  jira_issue_keys: '[]',
  ...over,
});

describe('a finding as stored', () => {
  it('is inserted once with every input, the figures at the table scale, the cohorts sorted and no links yet', () => {
    const s = insertFindingStatement(ID, input, '2026-11-30 07:50:12');
    expect(s.query).toMatch(/^INSERT INTO risk_finding \(finding_id, .*created_by\) VALUES \((\?, ){13}\?\)/);
    expect(s.query).toContain('ON DUPLICATE KEY UPDATE finding_id = finding_id');
    expect(s.query).not.toMatch(/IGNORE/);
    expect(s.params).toEqual([
      ID,
      '["2024Q1","2024Q2","2024Q3","2024Q4"]',
      '["2023Q1","2023Q2","2023Q3","2023Q4"]',
      '202510',
      '{"channel":"WEBI","riskBand":"C","incomeVerified":"NVRF"}',
      'CDR',
      12,
      '0.181701',
      '0.277510',
      '0.095809',
      '2026-11-30 07:50:12',
      '[]',
      '[]',
      null,
    ]);
    // Who opened it is the last column; the status, owner and event number take their defaults.
    expect(insertFindingStatement(ID, input, '2026-11-30 07:50:12', 'acc-1').params.at(-1)).toBe('acc-1');
    expect(s.query).not.toMatch(/status|owner_account_id|event_seq/);
    expect(() => insertFindingStatement(ID, input, '2026-11-30 07:50:12', 'not an account')).toThrow(/account/);
  });

  it('is read back as it was saved, the segment in the order the drill-down narrowed it', () => {
    const f = parseFinding(row());
    expect(f).toEqual({
      findingId: ID,
      targetCohorts: ['2024Q1', '2024Q2', '2024Q3', '2024Q4'],
      baselineCohorts: ['2023Q1', '2023Q2', '2023Q3', '2023Q4'],
      asOfPeriod: '202510',
      segment: { channel: 'WEBI', riskBand: 'C', incomeVerified: 'NVRF' },
      metric: 'CDR',
      monthsOnBook: 12,
      baseline: 0.181701,
      current: 0.27751,
      delta: 0.095809,
      createdAt: '2026-11-30 07:50:12',
      confluencePageIds: [],
      jiraIssueKeys: [],
      // A row read before v012 has none of its columns: OPEN, no owner, no change yet.
      status: 'OPEN',
      ownerAccountId: null,
      statusChangedBy: null,
      statusChangedAt: null,
      createdBy: null,
      eventSeq: 0,
    });
    expect(parseFinding(row({ status: 'CONFIRMED', owner_account_id: 'acc-2', status_changed_by: 'acc-2', status_changed_at: '2026-12-03T02:00:00.000Z', created_by: 'acc-1', event_seq: '2' }))).toMatchObject({
      status: 'CONFIRMED',
      ownerAccountId: 'acc-2',
      statusChangedBy: 'acc-2',
      statusChangedAt: '2026-12-03 02:00:00',
      createdBy: 'acc-1',
      eventSeq: 2,
    });
    expect(Object.keys(f.segment)).toEqual(['channel', 'riskBand', 'incomeVerified']);
    expect(parseFinding(row({ created_at: '2026-11-30T07:50:12.000Z', months_on_book: null })).createdAt).toBe('2026-11-30 07:50:12');
  });

  it('refuses a row that does not hold what the table promises', () => {
    expect(() => parseFinding(row({ metric: 'MAGIC' }))).toThrow(/metric/);
    expect(() => parseFinding(row({ segment_json: '{"age":"40"}' }))).toThrow(/dimension/);
    expect(() => parseFinding(row({ segment_json: '[]' }))).toThrow(/object/);
    expect(() => parseFinding(row({ target_cohorts: '["2024"]' }))).toThrow(/cohort/);
    expect(() => parseFinding(row({ baseline: '' }))).toThrow(/baseline/);
    expect(() => parseFinding(row({ jira_issue_keys: '[1]' }))).toThrow(/jira_issue_keys/);
    expect(() => parseFinding(row({ status: 'DONE' }))).toThrow(/status/);
    expect(() => parseFinding(row({ event_seq: -1 }))).toThrow(/event_seq/);
  });

  it('refuses inputs the table should never hold', () => {
    expect(() => insertFindingStatement('not-an-id', input, '2026-11-30 07:50:12')).toThrow(/id/);
    expect(() => checkFinding({ ...input, asOfPeriod: '2025-10' })).toThrow(/period/);
    expect(() => checkFinding({ ...input, metric: 'LTV' as never })).toThrow(/metric/);
    expect(() => checkFinding({ ...input, monthsOnBook: 0 })).toThrow(/monthsOnBook/);
    expect(() => checkFinding({ ...input, current: Number.NaN })).toThrow(/finite/);
    expect(() => checkFinding({ ...input, segment: { age: '40' } as never })).toThrow(/dimension/);
    expect(() => checkFinding({ ...input, baselineCohorts: [] })).toThrow(/cohort/);
  });
});

describe("a finding's key", () => {
  it('is the same for the same inputs, whatever order the cohorts come in and past the stored scale', () => {
    const again = { ...input, targetCohorts: [...input.targetCohorts].reverse(), baseline: 0.1817012 };
    expect(findingKey(again)).toBe(findingKey(input));
  });

  it('differs when anything that makes the finding differs', () => {
    const key = findingKey(input);
    expect(findingKey({ ...input, current: 0.2776 })).not.toBe(key);
    expect(findingKey({ ...input, asOfPeriod: '202511' })).not.toBe(key);
    expect(findingKey({ ...input, monthsOnBook: 18 })).not.toBe(key);
    expect(findingKey({ ...input, segment: { riskBand: 'C', channel: 'WEBI', incomeVerified: 'NVRF' } })).not.toBe(key);
  });
});

describe('the reads', () => {
  it('read one finding by a checked id, and list the newest first with one row past the cap', () => {
    expect(findingQuery(ID)).toEqual({ query: expect.stringMatching(/WHERE finding_id = \? LIMIT 2$/), params: [ID] });
    expect(() => findingQuery("x' OR 1=1")).toThrow(/id/);
    expect(listFindingsQuery().query).toMatch(new RegExp(`ORDER BY created_at DESC, finding_id LIMIT ${MAX_FINDINGS_LISTED + 1}$`));
    const rows = Array.from({ length: MAX_FINDINGS_LISTED + 1 }, () => row());
    expect(parseFindingList(rows).findings).toHaveLength(MAX_FINDINGS_LISTED);
    expect(parseFindingList(rows).more).toBe(true);
    expect(parseFindingList([row()]).more).toBe(false);
  });

  it("count the segment's loans observed for the month on book, with every value bound", () => {
    const s = segmentLoansQuery(input.targetCohorts, input.segment, 12);
    expect(s.query).toContain('o.cohort IN (?, ?, ?, ?) AND r.observed_months >= ? AND o.channel = ? AND o.risk_band = ? AND o.income_verified = ?');
    expect(s.params).toEqual(['2024Q1', '2024Q2', '2024Q3', '2024Q4', 12, 'WEBI', 'C', 'NVRF']);
    expect(segmentLoansQuery(['2023Q1'], {}, 6).params).toEqual(['2023Q1', 6]);
    expect(() => segmentLoansQuery(['2023Q1'], { "risk_band = 'C' OR 1": 'x' } as never, 12)).toThrow(/dimension/);
    expect(parseSegmentLoans([{ loans: '858' }])).toBe(858);
    expect(() => parseSegmentLoans([])).toThrow(/one row/);
  });

  it('knows a finding id when it sees one', () => {
    expect(isFindingId(ID)).toBe(true);
    expect(isFindingId(ID.toUpperCase())).toBe(false);
    expect(isFindingId(42)).toBe(false);
  });

  it("merges a viewer's links into the stored ones, adding and never dropping, or says nothing changed", () => {
    const stored = { confluencePageIds: ['7110683'], jiraIssueKeys: ['LEO-57', 'LEO-9'] };
    expect(mergedLinks(stored, { confluencePageIds: ['7110683'], jiraIssueKeys: ['LEO-9'] })).toBeNull();
    expect(mergedLinks(stored, { confluencePageIds: [], jiraIssueKeys: [] })).toBeNull();
    expect(mergedLinks(stored, { confluencePageIds: ['7307286'], jiraIssueKeys: ['LEO-100'] })).toEqual({
      confluencePageIds: ['7110683', '7307286'],
      jiraIssueKeys: ['LEO-9', 'LEO-57', 'LEO-100'],
    });
    const many = Array.from({ length: MAX_FINDING_ISSUES + 5 }, (_, i) => `LEO-${i + 1}`);
    expect(mergedLinks({ confluencePageIds: [], jiraIssueKeys: [] }, { confluencePageIds: [], jiraIssueKeys: many })?.jiraIssueKeys).toHaveLength(MAX_FINDING_ISSUES);
    expect(() => mergedLinks(stored, { confluencePageIds: ['1; DROP'], jiraIssueKeys: [] })).toThrow('Not a page id');
    expect(() => mergedLinks(stored, { confluencePageIds: [], jiraIssueKeys: ['leo-1'] })).toThrow('Not an issue key');
  });

  it('writes the links with every value bound, and refuses a bad id', () => {
    const s = updateFindingLinksStatement(ID, { confluencePageIds: ['7110683'], jiraIssueKeys: ['LEO-56'] });
    expect(s.query).toBe('UPDATE risk_finding SET confluence_page_ids = ?, jira_issue_keys = ? WHERE finding_id = ?');
    expect(s.params).toEqual(['["7110683"]', '["LEO-56"]', ID]);
    expect(() => updateFindingLinksStatement('nope', { confluencePageIds: [], jiraIssueKeys: [] })).toThrow('Invalid finding id');
    expect(() => updateFindingLinksStatement(ID, { confluencePageIds: ['x'], jiraIssueKeys: [] })).toThrow('Invalid page ids');
  });

  it('reads findings by id, each checked, duplicates dropped, at most 100', () => {
    const other = '00000000-0000-8000-8000-000000000001';
    expect(findingsByIdQuery([ID, other, ID])).toEqual({ query: expect.stringMatching(/FROM risk_finding WHERE finding_id IN \(\?, \?\) LIMIT 2$/), params: [ID, other] });
    expect(() => findingsByIdQuery([])).toThrow('Invalid list of finding ids');
    expect(() => findingsByIdQuery([ID, "x' OR 1=1"])).toThrow('Invalid list of finding ids');
    expect(() => findingsByIdQuery(Array.from({ length: 101 }, (_, i) => `00000000-0000-8000-8000-${String(i).padStart(12, '0')}`))).toThrow('Invalid list of finding ids');
  });
});
