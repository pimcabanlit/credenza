// An in-memory stand-in for Forge SQL that answers the investigation's reads for a generated book:
// the latest seed run, the curves (the whole-cohort rows of cohort_default_agg) and the drill-down's
// grouped counts, worked out with core's bucketLoans from the statement's own columns and bound
// values, and the findings: risk_finding's insert (a duplicate key keeps the first row, as
// ON DUPLICATE KEY UPDATE does), its reads, a segment's loan count, its policy mix and exception
// numbers, and the update of its links; finding_action's insert (the first row kept), its reads and
// its conditional status updates (a row changes only from the status the statement names), and the one
// created as an issue, by its key; and the
// exceptions under a policy version, for the sample tickets; and agent_step's insert, a finding's newest
// explanation and the steps it may draw on; and decision_event's one insert (the first row kept), its reads,
// and risk_finding following an event (changed only while it is at the event's number). Core's integration tests hold
// the real queries on TiDB to the same in-memory figures, so this tests the app's side without a
// database. `reload` swaps the book under it, as loading it again does. Anything else throws.

import {
  buildCohortAggregates,
  bucketLoans,
  DIMENSION_COLUMNS,
  matchesFilter,
  observedMonths,
  type BucketRow,
  type CurveRow,
  type ExceptionLoanRow,
  type ActionRow,
  type EventRow,
  type FindingRow,
  type GeneratorConfig,
  type LoanSummary,
  type PolicyMixRow,
  type SegmentDimension,
  type SegmentFilter,
  type SeedRunRow,
  type SqlRunner,
  type Statement,
} from '@credenza/core';

const DIMENSION_OF = new Map(Object.entries(DIMENSION_COLUMNS).map(([d, c]) => [c, d as SegmentDimension]));

export interface FakeBookDb {
  runner: SqlRunner;
  /** Every read, in order. */
  reads: Statement[];
  /** Every write, in order. */
  writes: Statement[];
  /** risk_finding's rows, by id. */
  findings: Map<string, FindingRow>;
  /** finding_action's rows, by id. */
  actions: Map<string, ActionRow>;
  /** decision_event's rows, by id. */
  events: Map<string, EventRow>;
  /** agent_step's rows, in the order written. */
  steps: AgentStepRow[];
  /** Loads another book (or the same one) after the findings were saved: a new run, finished at `finishedAt`. */
  reload: (book: { config: GeneratorConfig; loans: readonly LoanSummary[] }, finishedAt: string, status?: string) => void;
}

export function fakeBookDb(firstConfig: GeneratorConfig, firstLoans: readonly LoanSummary[], status = 'DONE'): FakeBookDb {
  let config = firstConfig;
  let loans = firstLoans;
  let run: SeedRunRow = {
    run_id: 'run-1',
    seed: config.seed,
    first_origination_period: config.firstOriginationPeriod,
    last_origination_period: config.lastOriginationPeriod,
    as_of_period: config.asOfPeriod,
    loans_per_month: config.loansPerMonth,
    chunks_total: 15,
    status,
    started_at: '2026-11-30 05:00:00',
    finished_at: status === 'RUNNING' ? null : '2026-11-30 05:05:18',
  };
  const curvesOf = (book: readonly LoanSummary[], asOf: string): CurveRow[] =>
    buildCohortAggregates(book, asOf)
      .filter((r) => r.dimension === 'all')
      .map((r) => ({
        cohort: r.cohort,
        months_on_book: r.monthsOnBook,
        loans: String(r.loans),
        exposure: r.exposure.toFixed(2),
        defaults: String(r.defaults),
        defaulted_exposure: r.defaultedExposure.toFixed(2),
      }));
  let curveRows = curvesOf(loans, config.asOfPeriod);

  /** The statement's `o.cohort IN (...)` values and its filter, dimension to value, in the query's order. */
  function scope(s: Statement, cohortsAt: number, filterAt: number): { cohorts: Set<string>; filter: SegmentFilter } {
    const cohortCount = (/o\.cohort IN \(([?, ]+)\)/.exec(s.query)?.[1] ?? '').split('?').length - 1;
    const filterColumns = [...s.query.matchAll(/AND o\.(\w+) = \?/g)].map((m) => DIMENSION_OF.get(m[1]!));
    if (cohortCount === 0 || filterColumns.some((d) => d === undefined)) throw new Error(`Unexpected query: ${s.query}`);
    const cohorts = new Set(s.params.slice(cohortsAt, cohortsAt + cohortCount) as string[]);
    const values = s.params.slice(filterAt + cohortCount) as string[];
    return { cohorts, filter: Object.fromEntries(filterColumns.map((d, i) => [d!, values[i]!])) };
  }

  /** segmentLoansQuery: the loans in the cohorts and segment observed for at least m months. */
  function segmentLoans(s: Statement): { loans: string }[] {
    const { cohorts, filter } = scope(s, 0, 1);
    const cohortCount = cohorts.size;
    const mob = s.params[cohortCount] as number;
    const n = loans.filter((l) => cohorts.has(l.origination.cohort) && matchesFilter(l.origination, filter) && observedMonths(l, config.asOfPeriod) >= mob).length;
    return [{ loans: String(n) }];
  }

  /** The loans policyMixQuery and exceptionRefsQuery read: in the cohorts and segment, observed for m months. */
  function segmentOf(s: Statement): LoanSummary[] {
    const { cohorts, filter } = scope(s, 0, 1);
    const mob = s.params[cohorts.size] as number;
    return loans.filter((l) => cohorts.has(l.origination.cohort) && matchesFilter(l.origination, filter) && observedMonths(l, config.asOfPeriod) >= mob);
  }

  function policyMix(s: Statement): PolicyMixRow[] {
    const by = new Map<string, { loans: number; exposure: number; exceptions: number }>();
    for (const l of segmentOf(s)) {
      const o = l.origination;
      const p = by.get(o.policyVersion) ?? { loans: 0, exposure: 0, exceptions: 0 };
      p.loans += 1;
      p.exposure += o.originalPrincipal;
      if (o.exceptionRef !== null) p.exceptions += 1;
      by.set(o.policyVersion, p);
    }
    return [...by.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([v, p]) => ({ policy_version: v, loans: String(p.loans), exposure: p.exposure.toFixed(2), exceptions: String(p.exceptions) }));
  }

  /** exceptionRefsQuery: distinct, ordered, one past its cap as the LIMIT asks. */
  function exceptionRefs(s: Statement): { exception_ref: string }[] {
    const limit = Number(/LIMIT (\d+)$/.exec(s.query)?.[1]);
    const refs = [...new Set(segmentOf(s).flatMap((l) => (l.origination.exceptionRef === null ? [] : [l.origination.exceptionRef])))].sort();
    return refs.slice(0, limit).map((r) => ({ exception_ref: r }));
  }

  const findings = new Map<string, FindingRow>();
  const FINDING_COLUMNS = [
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
  function insertFinding(s: Statement): number {
    if (s.params.length !== FINDING_COLUMNS.length) throw new Error(`Unexpected finding insert: ${s.params.length} values`);
    const row = Object.fromEntries(FINDING_COLUMNS.map((c, i) => [c, s.params[i]])) as unknown as FindingRow;
    if (findings.has(row.finding_id)) return 1;
    // The columns the insert leaves to their defaults (v012).
    findings.set(row.finding_id, { ...row, status: 'OPEN', owner_account_id: null, status_changed_by: null, status_changed_at: null, event_seq: 0 });
    return 1;
  }

  /** decision_event's rows, by id: only ever added to. */
  const events = new Map<string, EventRow>();
  function insertEvent(s: Statement): number {
    const [event_id, finding_id, action_id, kind, seq, from_value, to_value, actor_account_id, reason, evidence_json, created_at] = s.params as [string, string, string | null, string, number | null, string | null, string | null, string, string | null, string, string];
    if (events.has(event_id)) return 1;
    events.set(event_id, { event_id, finding_id, action_id, kind, seq, from_value, to_value, actor_account_id, reason, evidence_json, created_at });
    return 1;
  }
  /** The row follows its event: changed only while it is at the event's number. */
  function followEvent(id: string, seq: number, change: Partial<FindingRow>): number {
    const row = findings.get(id);
    if (!row || Number(row.event_seq ?? 0) !== seq) return 0;
    findings.set(id, { ...row, ...change });
    return 1;
  }
  const newestFirst = (a: FindingRow, b: FindingRow) => (a.created_at === b.created_at ? (a.finding_id < b.finding_id ? -1 : 1) : a.created_at < b.created_at ? 1 : -1);

  function buckets(s: Statement): BucketRow[] {
    const segmentColumn = /SELECT o\.(\w+) AS segment/.exec(s.query)?.[1];
    const dimension = segmentColumn ? DIMENSION_OF.get(segmentColumn) : undefined;
    const cohortCount = (/o\.cohort IN \(([?, ]+)\)/.exec(s.query)?.[1] ?? '').split('?').length - 1;
    const filterColumns = [...s.query.matchAll(/AND o\.(\w+) = \?/g)].map((m) => DIMENSION_OF.get(m[1]!));
    if (!dimension || cohortCount === 0 || filterColumns.some((d) => d === undefined)) throw new Error(`Unexpected bucket query: ${s.query}`);
    const [mob] = s.params as number[];
    const cohorts = new Set(s.params.slice(2, 2 + cohortCount) as string[]);
    const values = s.params.slice(3 + cohortCount) as string[];
    const filter: SegmentFilter = Object.fromEntries(filterColumns.map((d, i) => [d!, values[i]!]));
    const inScope = loans.filter((l) => cohorts.has(l.origination.cohort) && matchesFilter(l.origination, filter));
    return [...bucketLoans(inScope, dimension, mob!, config.asOfPeriod)]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([segment, c]) => ({ segment, loans: String(c.loans), exposure: c.exposure.toFixed(2), defaults: String(c.defaults), defaulted: c.defaulted.toFixed(2) }));
  }

  /** exceptionLoansQuery: the loans under a version with an exception, by exception number. */
  const exceptions = (version: string): ExceptionLoanRow[] =>
    loans
      .map((l) => l.origination)
      .filter((o) => o.policyVersion === version && o.exceptionRef !== null)
      .sort((a, b) => (String(a.exceptionRef) < String(b.exceptionRef) ? -1 : 1))
      .map((o) => ({
        loan_id: o.loanId,
        origination_date: o.originationDate,
        risk_band: o.riskBand,
        channel: o.channel,
        dti: o.dti.toFixed(2),
        income_verified: o.incomeVerified,
        original_principal: o.originalPrincipal.toFixed(2),
        policy_version: o.policyVersion,
        exception_ref: o.exceptionRef,
      }));

  const actions = new Map<string, ActionRow>();
  const steps: AgentStepRow[] = [];
  const agentSteps = agentStepStatements(steps);
  function insertAction(s: Statement): number {
    const [action_id, finding_id, title, description, draft, proposed_by, proposed_at] = s.params as string[];
    if (actions.has(action_id!)) return 1;
    actions.set(action_id!, {
      action_id: action_id!,
      finding_id: finding_id!,
      title: title!,
      description: description!,
      draft: draft!,
      owner_account_id: null,
      status: 'PROPOSED',
      jira_key: null,
      proposed_by: proposed_by!,
      proposed_at: proposed_at!,
      approved_by: null,
      approved_at: null,
      due_date: null,
    });
    return 1;
  }
  /** `create_started_at` by action id: not among the columns read back. */
  const createStarted = new Map<string, string>();
  /** One conditional UPDATE: the row changes only when it is in the status the statement names. */
  function updateAction(id: string, from: string, change: Partial<ActionRow>): number {
    const row = actions.get(id);
    if (!row || row.status !== from) return 0;
    actions.set(id, { ...row, ...change });
    return 1;
  }

  let runs = 1;
  const reads: Statement[] = [];
  const writes: Statement[] = [];
  return {
    reads,
    writes,
    findings,
    actions,
    events,
    steps,
    reload: (book, finishedAt, nextStatus = 'DONE') => {
      config = book.config;
      loans = book.loans;
      curveRows = curvesOf(loans, config.asOfPeriod);
      run = { ...run, run_id: `run-${(runs += 1)}`, seed: config.seed, as_of_period: config.asOfPeriod, status: nextStatus, finished_at: nextStatus === 'RUNNING' ? null : finishedAt };
    },
    runner: {
      write: async (s: Statement) => {
        writes.push(s);
        const step = agentSteps.write(s);
        if (step !== null) return step;
        if (/^INSERT INTO risk_finding /.test(s.query)) return insertFinding(s);
        if (/^UPDATE risk_finding SET confluence_page_ids = \?, jira_issue_keys = \? WHERE finding_id = \?$/.test(s.query)) {
          const row = findings.get(s.params[2] as string);
          if (!row) return 0;
          findings.set(row.finding_id, { ...row, confluence_page_ids: s.params[0] as string, jira_issue_keys: s.params[1] as string });
          return 1;
        }
        if (/^INSERT INTO decision_event \(.*\) VALUES \((\?, ){10}\?\)\nON DUPLICATE KEY UPDATE event_id = event_id$/.test(s.query)) return insertEvent(s);
        if (/^UPDATE risk_finding SET status = \?, status_changed_by = \?, status_changed_at = \?, event_seq = \? WHERE finding_id = \? AND event_seq = \?$/.test(s.query)) {
          const [status, by, at, next, id, seq] = s.params as [string, string, string, number, string, number];
          return followEvent(id, seq, { status, status_changed_by: by, status_changed_at: at, event_seq: next });
        }
        if (/^UPDATE risk_finding SET owner_account_id = \?, event_seq = \? WHERE finding_id = \? AND event_seq = \?$/.test(s.query)) {
          const [owner, next, id, seq] = s.params as [string | null, number, string, number];
          return followEvent(id, seq, { owner_account_id: owner, event_seq: next });
        }
        if (/^INSERT INTO finding_action /.test(s.query)) return insertAction(s);
        if (/^UPDATE finding_action SET status = 'APPROVED', title = \?, description = \?, approved_by = \?, approved_at = \?, owner_account_id = \?, due_date = \? WHERE action_id = \? AND status = 'PROPOSED'$/.test(s.query)) {
          const [title, description, approved_by, approved_at, owner, due, id] = s.params as Array<string | null>;
          return updateAction(id!, 'PROPOSED', { status: 'APPROVED', title: title!, description: description!, approved_by: approved_by!, approved_at: approved_at!, owner_account_id: owner ?? null, due_date: due ?? null });
        }
        if (/^UPDATE finding_action SET status = 'REJECTED', approved_by = \?, approved_at = \? WHERE action_id = \? AND status = 'PROPOSED'$/.test(s.query)) {
          const [approved_by, approved_at, id] = s.params as string[];
          return updateAction(id!, 'PROPOSED', { status: 'REJECTED', approved_by: approved_by!, approved_at: approved_at! });
        }
        if (/^UPDATE finding_action SET create_started_at = \? WHERE action_id = \? AND status = 'APPROVED' AND \(create_started_at IS NULL OR create_started_at < \?\)$/.test(s.query)) {
          const [at, id, staleBefore] = s.params as string[];
          const started = createStarted.get(id!);
          if (actions.get(id!)?.status !== 'APPROVED' || (started !== undefined && started >= staleBefore!)) return 0;
          createStarted.set(id!, at!);
          return 1;
        }
        if (/^UPDATE finding_action SET status = 'CREATED', jira_key = \? WHERE action_id = \? AND status = 'APPROVED'$/.test(s.query)) {
          const [jira_key, id] = s.params as string[];
          return updateAction(id!, 'APPROVED', { status: 'CREATED', jira_key: jira_key! });
        }
        throw new Error(`Unexpected write: ${s.query}`);
      },
      read: async <T>(s: Statement) => {
        reads.push(s);
        const stepRows = agentSteps.read(s);
        if (stepRows !== null) return stepRows as T[];
        if (/FROM seed_run/.test(s.query)) return [run] as T[];
        if (/FROM seed_chunk/.test(s.query)) return [] as T[];
        if (/FROM loan_origination\s+WHERE policy_version = \? AND exception_ref IS NOT NULL/.test(s.query)) return exceptions(s.params[0] as string) as T[];
        if (/FROM cohort_default_agg/.test(s.query)) return curveRows as T[];
        if (/FROM loan_origination o JOIN loan_outcome r/.test(s.query) && /AS segment/.test(s.query)) return buckets(s) as T[];
        if (/^SELECT COUNT\(\*\) AS loans\s+FROM loan_origination o JOIN loan_outcome r/.test(s.query)) return segmentLoans(s) as T[];
        if (/^SELECT o\.policy_version AS policy_version/.test(s.query)) return policyMix(s) as T[];
        if (/^SELECT DISTINCT o\.exception_ref AS exception_ref/.test(s.query)) return exceptionRefs(s) as T[];
        if (/FROM risk_finding WHERE finding_id IN \(/.test(s.query)) return (s.params as string[]).flatMap((id) => (findings.has(id) ? [{ ...findings.get(id)! }] : [])) as T[];
        if (/FROM risk_finding WHERE finding_id = \?/.test(s.query)) {
          const row = findings.get(s.params[0] as string);
          return (row ? [row] : []) as T[];
        }
        if (/FROM risk_finding ORDER BY created_at DESC/.test(s.query)) return [...findings.values()].sort(newestFirst) as T[];
        if (/FROM decision_event WHERE event_id = \? LIMIT 2$/.test(s.query)) {
          const row = events.get(s.params[0] as string);
          return (row ? [{ ...row }] : []) as T[];
        }
        if (/FROM decision_event WHERE finding_id = \? ORDER BY created_at DESC, event_id LIMIT 201$/.test(s.query)) {
          const order = (a: EventRow, b: EventRow) => (a.created_at === b.created_at ? (a.event_id < b.event_id ? -1 : 1) : a.created_at < b.created_at ? 1 : -1);
          return [...events.values()].filter((e) => e.finding_id === s.params[0]).sort(order).slice(0, 201).map((e) => ({ ...e })) as T[];
        }
        if (/FROM decision_event USE INDEX \(idx_event_created\) ORDER BY created_at DESC LIMIT 301$/.test(s.query)) {
          const order = (a: EventRow, b: EventRow) => (a.created_at === b.created_at ? (a.event_id < b.event_id ? -1 : 1) : a.created_at < b.created_at ? 1 : -1);
          return [...events.values()].sort(order).slice(0, 301).map((e) => ({ ...e })) as T[];
        }
        if (/FROM finding_action WHERE finding_id IN \((\?, )*\?\) ORDER BY finding_id, proposed_at, action_id LIMIT \d+$/.test(s.query)) {
          const ids = new Set(s.params as string[]);
          return [...actions.values()].filter((a) => ids.has(String(a.finding_id))).map((a) => ({ ...a })) as T[];
        }
        if (/FROM finding_action WHERE jira_key = \? AND status = 'CREATED' LIMIT 2$/.test(s.query)) {
          return [...actions.values()].filter((a) => a.jira_key === s.params[0] && a.status === 'CREATED').slice(0, 2).map((a) => ({ ...a })) as T[];
        }
        if (/FROM finding_action WHERE action_id = \?/.test(s.query)) {
          const row = actions.get(s.params[0] as string);
          return (row ? [{ ...row }] : []) as T[];
        }
        if (/FROM finding_action WHERE finding_id = \? ORDER BY proposed_at, action_id/.test(s.query)) {
          const order = (a: ActionRow, b: ActionRow) => (a.proposed_at === b.proposed_at ? (a.action_id < b.action_id ? -1 : 1) : String(a.proposed_at) < String(b.proposed_at) ? -1 : 1);
          return [...actions.values()].filter((a) => a.finding_id === s.params[0]).sort(order).map((a) => ({ ...a })) as T[];
        }
        if (/FROM finding_action ORDER BY proposed_at DESC, action_id LIMIT 101$/.test(s.query)) {
          const order = (a: ActionRow, b: ActionRow) => (a.proposed_at === b.proposed_at ? (a.action_id < b.action_id ? -1 : 1) : String(a.proposed_at) < String(b.proposed_at) ? 1 : -1);
          return [...actions.values()].sort(order).slice(0, 101).map((a) => ({ ...a })) as T[];
        }
        throw new Error(`Unexpected read: ${s.query}`);
      },
    },
  };
}

/** An agent_step row as stored, every column. */
export interface AgentStepRow {
  step_id: string;
  account_id: string;
  action_key: string;
  finding_id: string | null;
  outcome: string;
  figures_json: string;
  numbers_json: string;
  explanation: string | null;
  created_at: string;
}

const STEPS_CAP = 101;
const stepOrder = (a: AgentStepRow, b: AgentStepRow) => (a.created_at === b.created_at ? (a.step_id < b.step_id ? -1 : 1) : a.created_at > b.created_at ? -1 : 1);

/** agent_step's statements: the insert (a step id used twice is refused, as the primary key does) and the three reads. */
export function agentStepStatements(steps: AgentStepRow[]) {
  return {
    write(s: Statement): number | null {
      if (!/^INSERT INTO agent_step /.test(s.query)) return null;
      const [step_id, account_id, action_key, finding_id, outcome, figures_json, numbers_json, explanation, created_at] = s.params as (string | null)[];
      if (steps.some((r) => r.step_id === step_id)) throw new Error(`Duplicate entry '${step_id}' for key 'agent_step.PRIMARY'`);
      steps.push({ step_id: step_id!, account_id: account_id!, action_key: action_key!, finding_id: finding_id ?? null, outcome: outcome!, figures_json: figures_json!, numbers_json: numbers_json!, explanation: explanation ?? null, created_at: created_at! });
      return 1;
    },
    read(s: Statement): AgentStepRow[] | null {
      if (/FROM agent_step\nWHERE finding_id = \? AND action_key = \? AND explanation IS NOT NULL\nORDER BY created_at DESC, step_id LIMIT 2$/.test(s.query)) {
        const [findingId, key] = s.params;
        return steps.filter((r) => r.finding_id === findingId && r.action_key === key && r.explanation !== null).sort(stepOrder).slice(0, 2).map((r) => ({ ...r }));
      }
      if (/^SELECT .* FROM agent_step WHERE finding_id = \? AND created_at <= \? AND action_key <> \?\nUNION ALL\nSELECT .* FROM agent_step WHERE account_id = \? AND created_at >= \? AND created_at <= \? AND finding_id IS NULL AND action_key IN \(\?, \?\)\nORDER BY created_at DESC, step_id LIMIT 101$/.test(s.query)) {
        const [findingId, savedAt, save, account, from, to, ...own] = s.params as string[];
        return steps
          .filter((r) => (r.finding_id === findingId && r.created_at <= savedAt! && r.action_key !== save) || (r.account_id === account && r.created_at >= from! && r.created_at <= to! && r.finding_id === null && own.includes(r.action_key)))
          .sort(stepOrder)
          .slice(0, STEPS_CAP)
          .map((r) => ({ ...r }));
      }
      if (/^SELECT .* FROM agent_step WHERE account_id = \? AND created_at >= \? AND created_at < \? ORDER BY created_at, step_id LIMIT 51$/.test(s.query)) {
        const [account, from, to] = s.params as string[];
        return steps
          .filter((r) => r.account_id === account && r.created_at >= from! && r.created_at < to!)
          .sort((a, b) => -stepOrder(a, b))
          .slice(0, 51)
          .map((r) => ({ ...r }));
      }
      return null;
    },
  };
}
