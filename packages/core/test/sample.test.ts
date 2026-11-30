import { describe, expect, it } from 'vitest';
import { POLICIES, type UnderwritingPolicy } from '../src/generator/config';
import {
  exceptionTicket,
  monthWords,
  newestPolicy,
  policyChanges,
  policyPages,
  policyPageTitle,
  SAMPLE_LABEL,
  type ExceptionLoan,
} from '../src/generator/sample-content';
import { exceptionLoansQuery, MAX_SAMPLE_EXCEPTIONS, OldExceptionRefError, parseExceptionLoans, type ExceptionLoanRow } from '../src/sql/sample';

const [v2, v3] = POLICIES as [UnderwritingPolicy, UnderwritingPolicy];

const loan: ExceptionLoan = {
  loanId: 'C24Q20000153',
  originationDate: '2024-05-12',
  riskBand: 'C',
  channel: 'WEBI',
  dti: 0.53,
  incomeVerified: 'NVRF',
  originalPrincipal: 125_000,
  policyVersion: 'UL-v3',
  exceptionRef: 'CRX-24Q2-0000153',
};

const row = (overrides: Partial<ExceptionLoanRow> = {}): ExceptionLoanRow => ({
  loan_id: 'C24Q20000153',
  origination_date: '2024-05-12',
  risk_band: 'C',
  channel: 'WEBI',
  dti: '0.53',
  income_verified: 'NVRF',
  original_principal: '125000.00',
  policy_version: 'UL-v3',
  exception_ref: 'CRX-24Q2-0000153',
  ...overrides,
});

describe('the sample policy pages', () => {
  it('writes one page per policy, oldest first, titled with its version', () => {
    const pages = policyPages();
    expect(pages.map((p) => p.title)).toEqual(['Underwriting policy UL-v2', 'Underwriting policy UL-v3']);
    expect(newestPolicy().version).toBe('UL-v3');
    expect(policyPages([v3, v2]).map((p) => p.version)).toEqual(['UL-v2', 'UL-v3']);
    expect(monthWords('202404')).toBe('April 2024');
    expect(() => monthWords('202413')).toThrow('Not a period');
  });

  it("says what UL-v3 changed, from the policies' own rules", () => {
    expect(policyChanges(v2, v3)).toEqual([
      'Risk band C, Web: debt-to-income cap raised from 40% to 50%.',
      'Risk band C, Web: income verification expected as Verified 50%, Not verified 45%, Self-certified 5%, where it was Verified 88%, Not verified 7%, Self-certified 5%.',
    ]);
    const body = policyPages()[1]?.body ?? '';
    expect(body).toContain('<h2>Changes from UL-v2</h2>');
    expect(body).toContain('In force from April 2024. It replaces Underwriting policy UL-v2.');
    expect(body).toContain('<li>Risk band C, Web: debt-to-income cap raised from 40% to 50%.</li>');
    expect(body).toContain('<li>Except Risk band C, Web: Verified 50%, Not verified 45%, Self-certified 5%.</li>');
    // The cap table: band C's row, Web first.
    expect(body).toContain('<tr><td>C</td><td>50%</td><td>40%</td><td>40%</td><td>40%</td></tr>');
    expect(policyPages()[0]?.body).toContain('It was replaced by Underwriting policy UL-v3 from April 2024.');
    expect(policyPages()[0]?.body).not.toContain('Changes from');
  });

  it('escapes every value it writes into the storage format', () => {
    const odd: UnderwritingPolicy = { ...v3, version: 'UL-<v4>&"', effectiveFrom: '202501' };
    const body = policyPages([v3, odd])[0]?.body ?? '';
    expect(body).toContain('It was replaced by Underwriting policy UL-&lt;v4&gt;&amp;&quot; from January 2025.');
    expect(body).not.toContain('<v4>');
  });
});

describe('the sample exception tickets', () => {
  it("describes the exception from the loan and its policy's cap, labelled with its number", () => {
    const ticket = exceptionTicket(loan);
    expect(ticket.summary).toBe('CRX-24Q2-0000153: debt-to-income exception for loan C24Q20000153');
    expect(ticket.labels).toEqual(['CRX-24Q2-0000153', SAMPLE_LABEL]);
    expect(ticket.description.split('\n\n')).toEqual([
      'Approved underwriting exception CRX-24Q2-0000153 for loan C24Q20000153, booked on 2024-05-12 under UL-v3.',
      'Debt-to-income 53% against UL-v3’s cap of 50% for risk band C through Web. Income: Not verified. Original principal: 125,000.00.',
      `Sample content written by Credenza from its synthetic book. The policy is on the Confluence page "${policyPageTitle('UL-v3')}".`,
    ]);
  });

  it('leaves the cap out for a version it has no rules for', () => {
    expect(exceptionTicket({ ...loan, policyVersion: 'UL-v9' }).description).toContain('Debt-to-income 53% for risk band C through Web.');
  });
});

describe('the exceptions read', () => {
  it('binds the version and asks for one row past its cap', () => {
    const s = exceptionLoansQuery('UL-v3');
    expect(s.params).toEqual(['UL-v3']);
    expect(s.query).toContain('WHERE policy_version = ? AND exception_ref IS NOT NULL');
    expect(s.query).toContain('ORDER BY exception_ref');
    expect(s.query).toContain(`LIMIT ${MAX_SAMPLE_EXCEPTIONS + 1}`);
    expect(() => exceptionLoansQuery("UL-v3' OR 1=1")).toThrow('Not a policy version');
  });

  it('parses the rows, and refuses one it cannot trust or a result past the cap', () => {
    expect(parseExceptionLoans([row()])).toEqual([loan]);
    expect(() => parseExceptionLoans([row({ exception_ref: null })])).toThrow('exception_ref is not valid');
    expect(() => parseExceptionLoans([row({ exception_ref: 'CRX-1045' })])).toThrow(OldExceptionRefError);
    expect(() => parseExceptionLoans([row({ channel: 'MAIL' })])).toThrow('channel is not one of');
    expect(() => parseExceptionLoans([row({ dti: '' })])).toThrow('dti is not a number');
    expect(() => parseExceptionLoans(Array.from({ length: MAX_SAMPLE_EXCEPTIONS + 1 }, () => row()))).toThrow('More than 1000 exceptions');
  });
});
