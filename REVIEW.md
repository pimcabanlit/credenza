# REVIEW.md: instructions for the AI reviewer

Credenza is a Forge app (an add-on that runs inside Atlassian's Jira and Confluence) for
Codegeist 2026. When a loan cohort defaults faster than the last one, it finds which loans drive
the change with a deterministic risk engine (`@credenza/core`), pulls the Confluence policy pages
and Jira tickets that explain it, and proposes follow-up work that a person approves before
anything is created in Jira. Read `CLAUDE.md` (decisions already made), `docs/architecture.md`,
`docs/data-model.md` and `docs/data-sources.md` first. Review the diff against them. Be short and
specific.

Judges install Credenza from a sharing link onto an **empty** Atlassian site and score it down
for shallow wrappers and hard-coded demo paths. Many rules below exist for that reason.

## Report as Important

These are the failures that matter here. Any instance is **Important**, never a nit.

1. **Secrets.** An Atlassian API token, `FORGE_EMAIL` / `FORGE_API_TOKEN`, anything from
   `.forge/`, an OAuth secret or any other key in code, config, tests, sample data, docs,
   screenshots or workflow files; `.gitignore` loosened for `.env*` or `.forge/`; a secret or a
   full Forge `context` object written to `console.log` (Forge keeps those logs).
2. **The LLM invents numbers.** A default rate, CDR, PD, NPL ratio, EAD, recovery rate, LGD, roll
   rate, segment share, rate or mix effect, z-score or loan count that comes from the Rovo agent
   or any LLM instead of `@credenza/core` or a SQL query; a finding or proposed action that quotes
   a figure no action returned; a model call inside `@credenza/core`; a metric definition changed
   away from `docs/data-model.md`; the drill-down's thresholds (share of change 0.25, z-score 2,
   lift 1.25) loosened without saying why; a metric, drill-down or planted-story test deleted or
   its expected result loosened.
3. **Changes to Jira or Confluence without human approval.** A Rovo action, resolver, trigger or
   scheduled job that creates, edits, transitions or deletes an issue, comment or page without a
   person confirming it first; a `finding_action` that becomes a Jira issue without being
   APPROVED by a person, or an issue whose content differs from the action that was approved.
4. **Forge SQL integrity.** Forge SQL has no foreign keys and no transactions, so:
   - a row written whose logical parent is never checked in code (a `finding_action` for a
     `risk_finding` that doesn't exist, a `loan_outcome` row for a loan that doesn't);
   - a sequence of statements that leaves half-written state if one fails, and isn't safe to run
     again (each statement must be idempotent, or the sequence must be resumable; a seed chunk
     that runs twice must not double the book);
   - a re-seed that duplicates rows or fails on `loan_id` or an aggregate's primary key;
   - an origination row updated (it is written at booking, never updated), or an outcome or
     aggregate row written by hand instead of built from the generated monthly rows
     (`packages/core/src/sql/rows.ts`);
   - `cohort_default_agg`, `portfolio_month_agg` or `roll_rate_agg` left out of step with the
     loan tables after a load;
   - a finding stored without the inputs that produced it (cohorts, segment, metric, baseline,
     current);
   - a schema change outside the migrations in `packages/core/src/sql/schema.ts`, an edited
     migration that has shipped, or a destructive migration (drop, narrowing type, rename)
     without a stated way back;
   - SQL built from strings: template literals, `+` or concatenation in a query. Bound parameters
     only (`sql.prepare(...).bindParams(...)`).
5. **Hard-coded demo paths.** A site URL, cloud ID, project key, issue key, page or space ID,
   account ID or loan ID, or a value from the demo story (UL-v3, band C, the web channel, the
   2023 and 2024 cohorts, a CDR figure) written into logic instead of read from data or
   configuration; code that branches on the planted story; a feature that works only on Pim's
   dev site or only with the seeded book. The generator's configuration itself is fine, inside
   `packages/core/src/generator/config.ts`.
6. **A fresh install breaks.** Anything that fails on a new, empty site: assuming a Jira project,
   issue type, Confluence space, policy page or SQL rows already exist; a view that crashes
   instead of showing an empty state (no book loaded yet, no policy page found); schema creation
   or the seed that doesn't run on install or upgrade; a setup step a judge would need that the
   setup instructions don't mention.
7. **Permissions and data access.** A new scope (a permission the app asks for at install) or
   egress domain (an outside host the app may call; Credenza has none) without a reason in the
   PR; `asApp()` used for a user's request without a product permission check (prefer
   `asUser()`); a resolver trusting an account ID, site or role sent from the front end instead
   of reading `context`; a front-end call that exposes data the user couldn't see in Jira or
   Confluence.
8. **Untrusted text steers the agent.** Jira issue text, Confluence policy pages, comments and
   exception tickets are written by other people. Report a path where that text becomes
   instructions to the agent, where an action's inputs (a cohort, a segment filter, a metric)
   come from model output without server-side validation, or where they reach SQL or the engine
   unchecked.
9. **Non-deterministic or wrong numbers.** Engine output that can change between runs on the same
   inputs: randomness other than the seeded `Rng`, `Date.now()` or the current time inside a
   calculation, results that depend on SQL row order without `ORDER BY`. Also `DECIMAL` money
   turned into JavaScript floats and rounded wrong, a censored CDR that counts loans not yet
   observed for *m* months, a rate with a zero denominator that isn't handled, and periods not in
   `YYYYMM`.
10. **Forge limits and cost.** Long engine runs or the seed inside a UI resolver instead of a
    background job (async event or queue); a SELECT that can pass Forge SQL's 5-second limit,
    such as curves read from the loan tables instead of `cohort_default_agg`; product API calls,
    SQL queries or Rovo or LLM calls in an unbounded loop; a retry without a cap; a query on a
    growing table with no `LIMIT` or index. Usage past Forge's free allowance is billed to Pim.
11. **UI that won't render.** UI Kit accepts only components from `@forge/react`. Report an import
    from `react`'s component set or any third-party React component library, HTML elements such
    as `<div>`, a `Table` (it's `DynamicTable`), or anything from the deprecated `@forge/ui`.
12. **Deploys and the judging install.** A workflow that deploys on pull requests, a deploy to the
    `production` environment that Pim didn't ask for, or a manifest change that would break the
    installed app or force reinstalls before judging ends (Feb 3, 2027) without saying so.
13. **Docs that lie.** `CLAUDE.md`, `README.md` or a doc in `docs/` stating commands, modules,
    tables, fields, metric definitions, decisions or setup steps that the diff makes untrue; a
    schema change without the matching `docs/data-model.md` change.
14. **Dependencies, licence and data.** Changes to `package.json` or a lockfile not asked for in
    the PR; a new framework, external service, model provider or paid plan not flagged; the Forge
    runtime in `apps/credenza/manifest.yml` changed; `LICENSE` changed or another licence added
    (the repo is all rights reserved); code copied in from elsewhere. Also any row, value,
    statistic or fitted parameter from Freddie Mac, Fannie Mae or a real lender; Bondora used
    without its attribution; and a protected attribute (age, sex, religion, ethnicity and the
    like) added to the data model or used as a drill-down dimension.
15. **Swallowed errors.** A `catch` or `.catch()` that drops an error without showing it to the
    user or logging it. For a risk tool, a silent failure is a finding computed from part of the
    book. A deliberate ignore needs a comment saying why.

## How to report

- Every finding gives `file:line` evidence and one sentence on the input or sequence that makes
  it fail. Don't infer a bug from a name.
- At most **3 nits** per review. Skip formatting and style the code already does consistently.
- Never repeat a finding already posted on this PR. A mistake made in several places is **one**
  finding listing every location.
- A bug that exists on the base branch and is not made worse by the diff is labelled
  **Pre-existing**. Report it, but it does not block the PR.
- Rovo agent behaviour and anything that needs a deployed app can't be fully tested in CI. If the
  diff changes `apps/credenza/manifest.yml`, a module, a scope, an agent prompt or an action,
  check the PR says it was deployed to the development environment and tried on the dev site,
  and whether a fresh install was tried. If not, that is Important.
- Don't restate what the diff does; the author knows.

## Skip

Lock and generated files (`package-lock.json`, `node_modules/`, `.forge/`, `dist/`, `build/`,
`coverage/`, `packages/core/out/`). Read the generator's configuration and any seed data only to
check it for secrets (rule 1), for real data (rule 14) and for values that logic depends on
(rule 5).

## Risk tiers

The tier is set by what the change touches, not by who wrote it. The **highest tier touched
wins**. When unsure, go **one tier up**. Every PR states its tier and the file that set it. Some
paths below don't exist yet; the tier follows what the code does, wherever it lands.

| Tier | What the change touches | Pim before merging |
|---|---|---|
| **High** | `apps/credenza/manifest.yml` (modules, scopes, egress, runtime); any `package.json` and lockfiles; the Forge SQL schema and migrations; `@credenza/core`'s metrics, analysis and generator, and their tests; the Rovo agent's prompt, actions and skills; code that writes to Jira or Confluence, or deletes or updates SQL data; the seed job; install and upgrade handlers; `.github/workflows/`; `.gitignore`, `.env.example`, `LICENSE` | Read the whole diff and the pasted evidence, and run `/security-review`. A manifest, agent or action change also needs a deploy to the development environment and a try on the dev site. |
| **Medium** | `CLAUDE.md`, `REVIEW.md`, `README.md`, `docs/` (including the data model), other `apps/credenza/src/` code (UI Kit views, read-only resolvers, figures shown to users), tests | Read the summary, the evidence and the review findings. UI changes need a screenshot from the dev site. |
| **Low** | Wording-only doc fixes (typos, links), comments, new tests that touch no code under test | Merge on green CI. |

`CLAUDE.md` and `REVIEW.md` are never below Medium. Deleting a metric, drill-down or
planted-story test, or loosening its expected result, is High.

## Summary

Start the summary with the risk tier, the file that set it and the count, for example
`High (apps/credenza/manifest.yml) · 2 Important, 1 nit`, then the findings. If there are none,
write exactly `No issues found.` after the tier.
If the PR states a lower tier than the table gives, say so first, with the file that sets it.
