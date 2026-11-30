# Architecture

Credenza is one Forge app with two front doors, a Jira global page and a Rovo
agent, over the same backend functions. Everything runs on Atlassian (Forge
functions and Forge SQL); there is no external server and no egress.

```
          Jira global page (UI Kit)            Rovo agent (chat, Jira, Confluence)
                     |  resolver calls                  |  Rovo actions
                     +----------------+-----------------+
                                      v
   +-------------------+   +----------------------+   +----------------------------+
   | Risk engine       |   | Context service      |   | Action service             |
   | @credenza/core:   |   | Confluence search    |   | propose follow-ups         |
   | CDR, PD, NPL,     |   | (policy pages),      |   | person approves or rejects |
   | recovery, rolls,  |   | Jira search (past    |   | approved -> Jira issue     |
   | drill-down        |   | incidents, CRX-*),   |   | created as the user        |
   |                   |   | Teamwork Graph       |   |                            |
   +---------+---------+   +----------------------+   +-------------+--------------+
             |                                                      |
             v                                                      v
   +---------------------------------------------------------------------------+
   | Forge SQL: loan_origination, loan_performance_month, loan_event,          |
   | cohort_default_agg, risk_finding, finding_action                          |
   +---------------------------------------------------------------------------+
             ^
             |  async event queue, one chunk of origination months per event
   +---------+---------+
   | Seed job          |  generatePortfolio() -> batched INSERTs -> rebuild aggregates
   +-------------------+
```

## The investigation flow

1. **Notice.** The page shows CDR curves by cohort from `cohort_default_agg`;
   the 2024 cohort sits above 2023 from month 6.
2. **Locate.** `drillDown` splits the change into rate and mix effects by
   segment and walks down: web channel, band C, stated income. Each step shows
   how much of the change it explains and its z-score.
3. **Explain.** For the loans in the final segment, the context service reads
   which `policyVersion` they were booked under and how many carry an
   `exceptionRef`, then searches Confluence for that policy page (UL-v3, which
   raised the cap and allowed stated income) and Jira for related issues and
   the CRX exception tickets.
4. **Act.** The agent drafts follow-ups (for example, "Re-tighten the band C
   web DTI cap to 40%", "Require income verification for band C web"), each
   saved as a PROPOSED `finding_action`. Nothing is created until a person
   approves it; then the app creates the Jira issue as that user and stores
   the key.

The numbers come only from the risk engine. The agent's language model writes
the explanation and the drafts, but every figure it quotes is returned by an
action, and the finding stores the inputs that produced it.

## Why these pieces

- **Shared core package.** The same functions back the page, the agent's
  actions and the tests, so the page and the agent cannot disagree.
  `@credenza/core` has no Forge imports and is tested in plain Node.
- **Forge SQL, not key-value storage.** The investigation is relational
  (filter by segment, group by cohort). Forge SQL gives that within the
  tenant, with no egress.
- **Precomputed aggregates.** SELECTs are limited to a few seconds, so curves
  come from `cohort_default_agg`. The drill-down needs loan-level data, but
  only `LoanSummary`-sized rows for two cohorts (about 33,000 loans), which is
  well within a function's memory.
- **Seed as async events.** Generating and inserting about 920,000 monthly rows
  does not fit in one invocation, so the seed job is a queue of chunks, each
  well under the async event time limit, and the last one rebuilds the
  aggregates. `loansPerMonth` can be lowered if storage or time is tight.
- **Human approval before writes.** Creating Jira issues is the only write
  outside the app's own tables, and it always goes through an approved
  `finding_action`.

## Open questions

- Teamwork Graph API access is in Preview and limited to curated queries; the
  context service should work from plain Jira and Confluence search first and
  use the graph when it is available.
- Free developer sites do not show Rovo chat, so the demo needs a site with
  Rovo enabled.
- A Teamwork Graph connector (`graph:connector`) could publish findings to the
  graph. It is optional and must not carry loan-level financial data.
