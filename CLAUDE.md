# Credenza: notes for Claude

Credenza is a Forge app for Atlassian Codegeist 2026 (deadline Dec 22, 2026,
12:00 PM Pacific; judging ends Feb 3, 2027). When a loan cohort defaults faster
than the last one, it finds the loans driving it, pulls the policy pages and
past tickets that explain it, and proposes follow-up work in Jira that a person
approves. See README.md and docs/.

## Working with Pim

- Plan first. Show Pim the plan, and the exact files or diff, before changing anything. Make the
  change only after Pim agrees, and only what was agreed.
- When Pim has to do something, give one step at a time.
- Pushing, opening or merging a pull request, deploying, installing, and accepting Forge terms
  each need Pim's explicit go-ahead.

## Key documents (read before changing behaviour)

The docs in `docs/` are the source of truth, and code follows them. If code and a doc disagree,
raise it, and update the doc in the same change once agreed.

- `docs/build-plan.md`: decisions already made and still to make, phases with a "Done when" test for
  each task, stretch goals, risks, video storyboard, submission checklist, open questions.
- `docs/architecture.md`: the components, the investigation flow (notice, locate, explain, act),
  why each piece is there, open questions.
- `docs/data-model.md`: the data contract. Every field of the origination, monthly performance and
  event records, the tables Forge SQL stores (the monthly rows and events are folded into one
  outcome row per loan and totals by cohort and month, not stored), and the metric definitions,
  with where each one comes from in the stored tables. A schema change updates it in the same PR.
- `docs/data-sources.md`: the public datasets the schema follows, what each one's terms allow, and
  what is never used.
- `docs/forge-setup.md`: the Atlassian and Forge setup as it is, how to set it up again (including the
  Windows on ARM workarounds), what was verified, lessons learned, follow-ups. No secrets.
- `docs/requirements-map.md`: every Codegeist rule, judging criterion and bonus prize against what is
  built. Update a row when its status changes.
- `docs/design-preferences.md`: Pim's interface and design rules, learned on Qorren. Read it before
  any UI, diagram or video work, and follow it.
- `docs/forge/manifest.draft.yml`: a draft of the modules Credenza needs. Not validated; check each
  block against the current manifest reference before it goes into `apps/credenza/manifest.yml`.

## Decisions already made

- The product name is **Credenza**.
- All data is synthetic. The structure follows Freddie Mac, Fannie Mae, Bondora and the EU
  consumer-loan template, but no row from any of them is in the repo. No Freddie Mac or Fannie
  Mae value, statistic or fitted parameter is ever used. Calibration, if done, uses Bondora only
  (CC BY 4.0, with the attribution in `docs/data-sources.md`).
- No protected attribute (age, sex, religion, ethnicity and the like) is in the data model, and
  none may become a drill-down dimension. Policy version is not a drill dimension either
  (`DRILL_DIMENSIONS`); the agent reads which policies the flagged loans were booked under.
- Every figure comes from the risk engine (`@credenza/core`) or a SQL query, never from the LLM.
  The agent writes the explanation and the drafts; every number it quotes is returned by an
  action, and a finding stores the inputs that produced it.
- `@credenza/core` has no Forge imports and runs in plain Node, so the page, the agent's actions
  and the tests share the same functions.
- Forge SQL is the data store. It has no foreign keys and no transactions: enforce logical
  foreign keys (such as `finding_action.finding_id`) in application code, and write each
  statement to be safe on its own. Migrations in `packages/core/src/sql/schema.ts` are
  append-only; never edit one that has shipped.
- Curves come from the precomputed `cohort_default_agg`, because Forge SQL limits a SELECT to
  5 seconds. The seed job loads the book as a queue of async events, one chunk per event.
- A follow-up Jira issue always goes through a `finding_action` that a person approved (PROPOSED,
  then APPROVED or REJECTED; only APPROVED becomes an issue, created as that user). The only other
  write outside the app's own tables is the sample content (D2): the policy pages, the committee decision pages and exception
  tickets a Jira admin confirms on the admin page, created as that admin.
- A finding is an investigation with a status (OPEN, CONFIRMED, DISMISSED, CLOSED) and an owner. Every
  change to it or to one of its follow-ups is one row of `decision_event`, which is append-only: one
  INSERT in `packages/core/src/sql/decisions.ts`, and no statement anywhere updates or deletes a row
  (`packages/core/test/decisions.test.ts` reads the sources and fails if one does). A status changes
  only with a written reason, by someone who can create issues in the follow-up project.
- Everything runs on Atlassian (Forge functions and Forge SQL): no external server, no egress.
- The repo is all rights reserved (see `LICENSE`).

## Forge AI development toolkit (use it, don't work from memory)

This repo enables Atlassian's official Forge AI plugin
(`forge-skills@atlassian-forge-skills`, see `.claude/settings.json`). It brings
the Forge skills plus two MCP servers. Use them throughout development:

| Need | Use |
| --- | --- |
| Any Forge platform fact: modules, manifest syntax, scopes, limits, runtimes, CLI flags, Forge SQL, Rovo, Teamwork Graph APIs | **Forge MCP server** (`forge`) first. Fall back to developer.atlassian.com only if MCP lacks coverage |
| UI components, design tokens, icons | **Atlassian Design System MCP** (`ads-mcp`) |
| Building or changing the app (modules, UI, resolvers, storage, permissions) | `forge-app-builder` skill |
| Errors, failed deploys, blank UI, logs | `forge-debugger` skill |
| Before a deploy or a PR that changes the manifest or permissions | `forge-app-review` and `forge-security-review` skills |
| Teamwork Graph connector | `forge-connector` skill |
| Invocation and storage costs | `forge-cost-optimizer` skill |

Rules:

- Check the exact current doc for any module, manifest property, scope or API
  before writing it, and run `forge lint` after every manifest change.
- If the plugin or its MCP servers are not loaded in a session, say so before
  writing Forge code instead of guessing. Reinstall with
  `/plugin install forge-skills@atlassian-forge-skills`.
- The plugin (v0.1.0) declares `ads-mcp` without `"type": "http"`, so Claude
  Code skips it. The root `.mcp.json` declares it again as an http server.
  Claude Code asks once per machine to approve project servers; check with `/mcp`.
- The Forge CLI signs in with `forge login` or the `FORGE_EMAIL` and
  `FORGE_API_TOKEN` environment variables. Never ask for or print credentials.
- The Atlassian Rovo MCP server (`https://mcp.atlassian.com/v2/mcp`) reaches the
  live dev site and needs a personal browser sign-in, so it is not committed
  here. Add it locally with
  `claude mcp add --transport http atlassian https://mcp.atlassian.com/v2/mcp`.

## Commands

Keep this list current.

```
# from the repository root (npm workspaces: packages/core and apps/credenza)
npm ci              # install exact versions from package-lock.json, for every workspace
npm run lint        # ESLint for every workspace: core's purity rules (no clock, no randomness but the seeded Rng,
                    #   no Forge, Node or database imports in src/); the app's UI Kit rules (no HTML elements,
                    #   no react-dom or @forge/ui) and React's rules of hooks
npm run typecheck   # tsc, strict, for every workspace
npm test            # Vitest for every workspace: core's schema (held to data-model.md's "Stored tables"), stored rows,
                    #   seed chunks and log, the page's reads, findings' statements, the sample pages and tickets' content and read,
                    #   follow-up drafts and their statements, the decision log's statements and rules (and that no source updates or deletes a
                    #   decision_event row), the number check and the agent's steps' statements, the agent test
                    #   set's cases (held to the engine) and scoring, metrics, events,
                    #   generator, drill-down and planted-story checks, the portfolio overview's reads, its by-segment table and the rows behind each figure, the emerging risk signals (each rule at its edges, the book's, the reads); the app's
                    #   resolvers, setup rules, migration job, install trigger, admin check, the book's load, the cohort curves, the drill-down,
                    #   saving and reading a finding (an investigation: its status and owner, its analysis run again on the book loaded now, the
                    #   workspace's words and evidence levels), explaining it (the loans by policy, its pages and tickets), the sample content
                    #   on a fake Jira and Confluence, the follow-up project, a finding's follow-ups proposed, approved (with an assignee
                    #   and a due date) and created, Remediation (Jira's status read as the viewer, Done and Overdue), the follow-up issue's Credenza panel (the investigation behind an issue Credenza created, read by the key from the context; any other key, no access or no setup refused before any read), access (D4: every global-page resolver and agent action refused without it), Decision history (the 2024 story read back as its
                    #   Activity, for it and across investigations, and the agent's get-decision-history), the Portfolio overview (its reads on the generated book, the emerging risk signals (the brief, each line, Start investigation's pick, the agent's get-portfolio-overview), the five figures against `npm run summary`, its words, and the rows behind each figure adding up to it), the investigation's status, owner, decision log and activity, the agent's actions (inputs, figures, the finding saved once, its policies and tickets, links,
                    #   the account from the context, its follow-ups read and proposed with nothing created in Jira, each call recorded
                    #   as a step, its explanation saved and checked on the finding's Explanation tab), a finding's related
                    #   work from Teamwork Graph (on a fake graph), the agent test set (asked, then scored against the asker's
                    #   own recorded calls), the sidebar's routes and manifest (the agent and its actions within forge lint's limits), and
                    #   the layout: boxes side by side one height and a tile's lines in line
npm run check       # lint, typecheck and test
npm run summary     # generate the book and print the portfolio overview's figures (the five, each with the period before), the emerging risk signals and the investigation for 2024 vs 2023
CREDENZA_TIDB_URL=mysql://root@127.0.0.1:4000 npm test  # also core's integration tests (test/integration: the schema run
                    #   twice, the full book's drill-down and metrics from the database, the book loaded chunk by
                    #   chunk as the seed job will, the page's reads on two seeds (the portfolio overview's and the signals' among them), a finding saved twice and read back with
                    #   its links, the segment's exception numbers, the newest policy's exceptions for the sample tickets,
                    #   follow-ups: v010 run again, a draft proposed twice, two approvals and two creates at once,
                    #   one winner each, a created follow-up found by its issue's key (two refused), and the agent's steps: v011 run again, the newest explanation and the steps it
                    #   is checked against, and one person's steps from a question's ask until the next, and the
                    #   investigation's status and decision log: v012 to v014 run again, a finding from before read as OPEN, two
                    #   status changes at once changing it once, exactly one event for every change),
                    #   on a local TiDB:
                    #   docker run -d --name tidb -p 4000:4000 pingcap/tidb:v8.5.0

# from apps/credenza
forge lint          # after every manifest change; needs the signed-in CLI, so CI can't run it
```

CI (`.github/workflows/ci.yml`) has two jobs on the Node version in `.nvmrc`: lint, typecheck and
test at the root for every workspace, and core's integration tests against a TiDB v8.5.0 service
container. It uses no secrets and never deploys.

## Code layout

- `packages/core/`: `@credenza/core`, no Forge dependencies. `src/types.ts` (the loan data model),
  `src/generator/` (the seeded synthetic book: `config.ts` holds the parameters and the
  underwriting policies, including UL-v3, the demo story; `generator.ts` (each exception numbered
  after its loan, `exceptionRefFor`), `events.ts`, `summary.ts`, and `sample-content.ts`: the sample
  policy pages and the credit committee decision pages (`decisionPages`, with each policy's `decision` reasons and conditions from `config.ts`; `isDecisionTitle`) written from `POLICIES` in Confluence's storage format and the exception tickets, pure), `src/metrics/` (`cdr.ts`, `pd.ts`, `portfolio.ts`: CDR, observed PD12, NPL, EAD,
  recovery and LGD, roll rates), `src/analysis/` (`segments.ts`, `drilldown.ts`: rate and mix
  decomposition, driver ranking, the drill-down and its thresholds, `DRILL_DEFAULTS`; `aggregates.ts`: the cohort
  aggregates and `HEADLINE_MOB`, 12; `overview.ts`: the overview's figures in the shapes the page reads, from the generated book,
  `overviewFromBook`, which `npm run summary` prints; and the engine's side of the rows behind each figure: `monthByCohort`,
  `segmentMonthByCohort`, `cdrByCohort`, their totals, and `yearsObserved`; `signals.ts`: Phase 7, task 10's emerging risk signals,
  three pure rules with their thresholds in `SIGNAL_RULES` (a year's CDR against the year before at 12 months, z-score 2; a segment's
  30+ DPD up three months running; the roll from current to 30 days past due against its last 12 months), `emergingSignals`,
  `signalWindows`, and `signalsFromBook`, the same inputs from the generated book), `src/sql/schema.ts` (the Forge SQL migrations, JSON stored as TEXT, and the seed run log),
  `src/sql/rows.ts` (each table's columns and the rows
  built from the generated book: origination, outcome, cohort, portfolio and roll-rate rows),
  `src/sql/queries.ts` (read statements with bound parameters and a whitelist of dimension columns:
  the drill-down's grouped counts, `queryBucketSource`, and a segment's policy mix, `policyMixQuery`, and its exception numbers, `exceptionRefsQuery`, capped at 50; each asks for one
  row past its cap and is refused past it), `src/sql/curves.ts` (the cohort curves from `cohort_default_agg`: one
  query, a year's or quarter's curve added up in code, the years and quarters, and `defaultComparison`, the pair the
  page opens on, taken from the data), `src/sql/portfolio.ts` (Phase 7, task 8: the portfolio overview's reads, each a statement and a parser:
  `portfolioTrendQuery`, every month's totals over cohorts; `segmentFiguresQuery`, one month by risk band, product or channel from
  `portfolio_segment_month_agg`; `recoveryQuery`; `observedPd12Query`; `cdrGridQuery`, CDR by product and risk band; task 9: the rows behind a figure, `monthByCohortQuery`, one month's
  cohort quarters for the book or one risk band, and `cdrCellQuery`, a grid cell's quarters, each capped at 100; task 10: the signals'
  `segmentTrendQuery`, the segments' last four months, capped at 600, and `rollTrendQuery`, the roll from current's last thirteen, capped at 50), `src/sql/seed.ts` (the seed job's writes and log,
  behind a `SqlRunner` the app gives it: one cohort quarter's rows as deletes then batched inserts,
  `writeChunk`, and the `seed_run` and `seed_chunk` statements), `src/sql/findings.ts` (`risk_finding`: the input checked,
  `findingKey`, the insert that keeps a finding saved before, the reads by id and newest first, a segment's loan count,
  and its links: `mergedLinks`, only added, and `updateFindingLinksStatement`),
  `src/sql/sample.ts` (`exceptionLoansQuery`: the loans with an exception under one policy version, capped at 1,000),
  `src/actions/drafts.ts` (`followUpDrafts`: a finding's follow-ups written from its loans by policy and `POLICIES`, pure: the
  cap, the income checks, the exceptions with the tickets Explain found, or a general review),
  `src/sql/actions.ts` (`finding_action`: `actionKey`, `checkFollowUpText`, `checkDueDate` and `checkAssignee`, the insert that keeps a draft proposed before,
  the approval with its assignee and due date, `remediationQuery` (every investigation's follow-ups, newest first, capped at 100), `actionsForFindingsQuery` (many investigations' follow-ups),
  the reads, the three conditional status changes, each changing no row unless the status is the one before it, and
  `claimCreateStatement`, one search-and-create at a time; and for the follow-up issue's panel, `isIssueKey` (at most 32 characters,
  the column's width) and `actionByJiraKeyQuery`, the one follow-up CREATED as an issue, read by its key, with `parseActionByJiraKey`),
  `src/sql/decisions.ts` (the investigation's status and the append-only `decision_event` log: `STATUS_CHANGES`, `checkReason`,
  the evidence an event holds, `eventKey` and `followUpEventKey`, the one insert, `followEventStatement` (the row follows its
  event only while it is at the event's number), `settle`, `changeStatus` and `changeOwner` behind the app's `SqlRunner` (the
  event first, then the row), `followUpEvent`, built from a follow-up's row, and `activityOf`, the log merged with what the
  rows say for changes it has no event for; Phase 6, task 6: `recentEventsQuery`, the newest 300 across the log on `idx_event_created`,
  `historyCutoff` and `historyOf`, every investigation's activity merged newest first),
  `src/agent/numbers.ts` (the number check, after Qorren's: `numbersIn`, what counts as a figure and what is a name,
  `canonical`, and `checkNumbers`, each figure matched exactly or as a rounding to fewer decimals in the same unit), `src/sql/agent.ts`
  (`agent_step`: `stepNumbers`, every number in an action's answer; the insert; `checkExplanationText`; the newest
  explanation and the steps it may draw on, two selects on the two indexes; `checkExplanation`; and
  `accountStepsBetweenQuery`, one person's steps between two times, for the test set), `src/agent/test-set.ts` (the agent
  test set, after Qorren's: `TEST_CASES`, fourteen questions with the calls, figures and words each answer needs, `expectations`,
  `statesFigure` and `scoreCase`, pure; `test/test-set.test.ts` holds every figure to the engine),
  `src/rng.ts` (the seeded random
  generator; the only randomness allowed), `scripts/portfolio-summary.ts`, `test/` (unit tests;
  `schema.test.ts` reads `docs/data-model.md` and fails if its tables differ from the migrations),
  `test/integration/` (the schema, the full book's drill-down, NPL, recovery and roll rates from the
  database, the seed job's chunks, reruns and log, and `reads.test.ts`: the page's curves, drill-down and policy mix
  against the engine for two seeds, a finding saved twice and read back with its links, the segment's exception numbers,
  and the newest policy's exceptions, on a real TiDB; runs only with `CREDENZA_TIDB_URL` set, through
  `test/support/tidb.ts`), and `eslint.config.mjs` (the purity rules).
- `apps/credenza/`: `@credenza/app`, the Forge app. It started from `forge create`'s global full
  page UI Kit template and is now strict TypeScript. `manifest.yml` holds the real `app.id` and the
  `nodejs24.x` runtime; Forge compiles the TypeScript when it deploys (default packaging), and
  `@credenza/core` from `packages/core/src` through the workspace link. `src/index.ts` exports the
  five handlers the manifest names (`handler`, `adminHandler`, `issueContextHandler`, `lifecycleHandler`, `jobsHandler`).
  `src/resolvers/index.ts` (the global page, every resolver but `getAccess` behind the access check, `guardAll`)
  and `src/resolvers/admin.ts` (the admin page) define the resolver functions with `makeResolver`; who may open
  Credenza (D4, Phase 6, task 7): `src/access/access.ts` (`checkAccess`: Browse projects in the follow-up project or
  Administer Jira, one `mypermissions` call as the viewer; `requireAccess`, `NoAccessError` and the sentences) and
  `src/access/service.ts` (on Forge, and `getAccess`), shown first by `components/AccessGate.tsx`, and checked before
  every agent action in `runAction`; `src/shared/resolvers.ts`, `src/shared/setup.ts`,
  `src/shared/book.ts` and `src/shared/investigation.ts` are their contract with the pages (the pages call them through `makeInvoke`, so a mismatch fails
  the type check). Setup: `src/lifecycle.ts` (the install and upgrade trigger queues the migration),
  `src/jobs/queue.ts` and `src/jobs/consumer.ts` (the `credenza-jobs` queue and its consumer, one
  migration at a time), `src/setup/migrate.ts` (core's migrations through `migrationRunner`, with
  retries), `src/setup/record.ts` (the setup record in Forge KVS), `src/setup/status.ts` (the pure
  rules: READY, SETTING_UP or FAILED, when to queue again), `src/setup/service.ts` (what the
  resolvers call), `src/db/forge-sql.ts` (Forge SQL behind core's `SqlRunner`, and `SHOW TABLES`) and
  `src/atlassian/admin.ts` (the Administer Jira check, as the user). Jira and Confluence as the user:
  `src/atlassian/client.ts` (after Qorren's: the `Atlassian` seam, errors in plain words, `hasScopes`,
  whether Confluence is connected), `confluence.ts` (spaces, a page by exact title through CQL, page
  create, and `pagesForVersion`: a policy version's pages and decision records site-wide, two searches, kept apart by title) and `jira.ts` (projects with their standard issue
  types, `canCreateIssues`: Jira's Create issues permission in a project, the labels already there through JQL, bulk create, at most 50 a call, and `ticketsLabelled`: the tickets with any of a list of
  exception numbers; `createFollowUpIssue`: one issue with its `credenza-action` property, and `issueForAction`: the issue
  in the follow-up project, with Credenza's label, that carries an action's property, through JQL; `issuesByKey`: issue ids
  through bulk fetch, leaving out what the user can't see; `createFields`: whether the create screen takes an assignee and a due date;
  `issueStates`: issues' status category, assignee and due date through bulk fetch). Teamwork Graph as the user: `src/atlassian/graph.ts` (the
  `GraphRequest` seam over `requestTeamworkGraph`, operation `credenza_relatedWork`; `relatedWorkQuery`, one request of
  curated queries with each id a variable, and `parseRelated`, every field checked).
  The sample content (D2): `src/sample/run.ts` (what a run makes, and one step as the admin: the pages,
  then 25 tickets, nothing made twice), `src/sample/record.ts` (its record in Forge KVS, with the
  exception numbers made) and `src/sample/service.ts`, shown by `components/SampleContent.tsx` on the
  admin page (the pickers, the confirmation dialog, the steps and progress) with the words in
  `sample-text.ts`. The follow-up project (Phase 3, task 6): `src/follow-ups/settings.ts` (the projects an admin can
  pick, and the save, checked with Jira as the admin), `store.ts` (one Forge KVS entry, `credenza:follow-ups`) and
  `service.ts`, shown by `components/FollowUpProject.tsx` on the admin page with the words in `follow-up-text.ts`.
  The agent test set (Phase 4, task 5; docs/architecture.md, "The agent test set"): `src/test-set/runs.ts` (`readTestSet`,
  `askTestCase`, `scoreTestCase`: Administer Jira checked, a pasted answer scored with core's `scoreCase` against the asker's
  own `agent_step` rows from the ask until their next question), `store.ts` (one Forge KVS entry, `credenza:agent-test-set`)
  and `service.ts`, with its contract in `src/shared/test-set.ts`, shown by `components/AgentTestSet.tsx` on the admin page
  ("Ask in Rovo" records the time, then `rovo.open` with the question) with the words in `test-set-text.ts`.
  A finding's follow-ups (Phase 3, task 7): `src/investigation/follow-ups.ts` (`readFollowUps`, `runPropose`, `runApprove`,
  `runReject`, `runCreateIssue`: the drafts proposed as edited, the approver checked with Jira as them, the issue found by its
  `credenza-action` property in the follow-up project or created as them, each search-and-create claiming the action for a
  minute first, and each change added to the decision log, `logEvent`; Phase 6, task 5: the assignee and due date approved, sent where
  the create screen takes them, the issue made unassigned when Jira refuses the assignee), `src/investigation/remediation.ts` (Phase 6,
  task 5: `remediationRows`, pure, and `readRemediation` behind the `getRemediation` resolver, with its contract in `src/shared/remediation.ts`,
  shown by `components/Remediation.tsx`, the sidebar's Act > Remediation, with the words in `remediation-text.ts`), `src/investigation/history.ts` (Phase 6, task 6: `readDecisionHistory` behind the
  `getDecisionHistory` resolver, one investigation's Activity newest first or every one's merged, shown by `components/DecisionHistory.tsx`,
  the sidebar's Govern > Decision history, with the words in `history-text.ts`), `src/investigation/decisions.ts` (Phase 5, task 1:
  `runChangeStatus`, `runChangeOwner` and `readActivity` over core's `sql/decisions.ts`, the changer checked with Jira as an
  approver is, with the contract in `src/shared/decisions.ts`; the global page's `changeInvestigationStatus` and `changeInvestigationOwner` resolvers call them from the Summary's buttons and `components/Decide.tsx`, the dialog that takes the reason and lists the evidence read, Phase 5, task 3), shown by
  `components/FollowUps.tsx` (the drafts, the follow-ups proposed, the approve dialog) with the words in `follow-ups-text.ts`;
  the manifest's `jira:entityProperty` indexes the property for JQL. The follow-up issue's panel (stretch goal 1;
  docs/architecture.md, "The follow-up issue's panel"): the manifest's `jira:issueContext`, drawn only on issues carrying
  the `credenza-action` property; `src/resolvers/issue-context.ts` (`issueContextHandler`: the issue's key from the
  platform's context, never the payload), `src/investigation/issue-context.ts` (`readIssueContext`: the key checked, access
  and setup, then core's `actionByJiraKeyQuery` and the finding, settled as the page reads it; never the property), its contract in
  `src/shared/issue-context.ts`, and the panel `src/frontend/issue-context.tsx` (one read, "Show the rows" and "Open the
  investigation" through `router.navigate` to `GLOBAL_PAGE_KEY`) with the words in `issue-context-text.ts`. The UI Kit pages are
  `src/frontend/global-page.tsx`, `src/frontend/admin-page.tsx` and `src/frontend/issue-context.tsx`, with `components/SetupStatus.tsx`,
  `useSetupStatus.ts` (polls every 5 seconds while setup runs) and `setup-text.ts` (the words, pure),
  and for the book `components/BookStatus.tsx`, `useBookStatus.ts` and `book-text.ts`. The synthetic
  book: `src/seed/start.ts` ("Load the synthetic book": the checks, the run, one `SEED_CHUNK` event per
  quarter), `src/seed/chunk.ts` (one event: core's `writeChunk`, the chunk's row, the run's end, the
  retries), `src/seed/progress.ts` (the latest run as the pages show it), `src/seed/errors.ts` (a
  failure in plain words) and `src/seed/service.ts` (what the resolvers call). The investigation:
  `src/investigation/curves.ts` (`getCurves`: the cohort curves once the latest load is DONE, one read
  of `cohort_default_agg` added up by core; `getViewer`: whether the viewer is a Jira admin). The global
  page has six sections in Jira's sidebar: Portfolio overview under Monitor, three under Investigate, Remediation under Act and Decision history under Govern (manifest `sections`, `layout: basic`; docs/architecture.md,
  "The global page"): `routing.ts` (the routes, `investigations/<id>/<part>`, `history/<id>` and the older `findings/<id>`, pure), `router.tsx` (`view.createHistory()`, the tab
  title) and `pinned-height.ts` (from Qorren: how tall a section may be under its pinned header, followed by `useSectionHeight.ts`).
  `components/Investigation.tsx` picks the section, holds the picks and the last drill-down, and pins the
  pickers and "Find potential drivers" above the section; before the book is loaded it says where things
  stand, and a Jira admin gets "Open Credenza admin" (`router.navigate` to `ADMIN_PAGE_KEY`).
  `components/PortfolioOverview.tsx` (Phase 7, task 9: Monitor > Portfolio overview, read by `src/investigation/portfolio.ts`
  behind `getPortfolioOverview`, `getCdrGrid` and `getPortfolioRows`, with its contract in `src/shared/portfolio.ts`: five pinned
  figures with the period before, and four tabs: Signals (task 10: the brief on the top signal, Start investigation, which
  sets the picks and opens Potential drivers without running, Ask Rovo sending the signals question through `openCredenza` in
  `components/Explanation.tsx`, each signal and what each rule checked; the words in `signals-text.ts`, pure), the trend,
  exposure by risk band and CDR by product and risk band; `components/FigureRows.tsx`, "Show the rows", the rows that add up
  to a figure or a signal; the words in `portfolio-text.ts`, pure),
  `components/Overview.tsx` (the steps before a book), `components/CohortCurves.tsx` (a `LineChart` and the same figures as a table),
  `components/page.tsx` (cards, a card that fills its column (`fill`), figure tiles, a text in a Box of its own so it keeps its line (`BoxedText`), a name with an info icon and its tooltip, link text, the section title
  with a link back to its section)
  and `components/table-head.tsx` (Qorren's table head band, `End` right-aligns a figure);
  `useInvestigation.ts` and `investigation-text.ts` (the pickers, the pair the page opens on, the chart's
  rows, the curves' table and tooltips' words, pure).
  `src/investigation/drilldown.ts` (`drillDown`, on "Find potential drivers": every input checked on the
  server, then NO_BOOK, INVALID, NOT_OBSERVED, NO_RISE, SPREAD or FOUND, and one log line with its
  queries and time), shown by `components/DrillDown.tsx` (three figures, the path as chips and a
  `DynamicTable` of the steps, one line each, with the rate and mix effects in a tooltip; the words in
  `investigation-text.ts`), with "Start investigation" under the table.
  `src/investigation/findings.ts` (`saveFinding`: the picks checked and the drill-down run again on the server,
  the segment it ends on stored with the engine's figures, its id the SHA-256 of `findingKey` as a version 8 UUID,
  saved once; `listFindings`; `getFinding`: the finding as saved, and the book loaded now against it), shown by
  `components/Investigations.tsx` (Phase 5, task 2; docs/architecture.md, "The investigation workspace": the list with each
  investigation's status and owner, and one investigation as a workspace: `components/SectionNav.tsx`, Qorren's side menu, with
  the title, status and "Ask Rovo" fixed beside it, and nine sections: Summary from `components/Summary.tsx`; Analysis from
  `components/Analysis.tsx`, the drill-down for the investigation's own cohorts run again on the book loaded now by
  `src/investigation/analysis.ts` behind the `getAnalysis` resolver; Policies, Exception tickets and Past decisions (Phase 5, task 4: the decision records for the segment's policy versions, searched beside the policy pages) from `components/Explain.tsx`;
  Related work from `components/RelatedWork.tsx`; Explanation from `components/Explanation.tsx`, with its words in
  `explanation-text.ts`; Follow-ups from `components/FollowUps.tsx`; Activity from `components/Activity.tsx`, the decision log
  behind the `getActivity` resolver; each card's evidence level is `Evidence` in `page.tsx`, and `workspace-text.ts` holds the
  levels, the menu, its counts, the next step and the activity's lines, pure)
  with the words in `findings-text.ts` and `explain-text.ts` and the reads in `useInvestigation.ts`.
  `src/investigation/explain.ts` (`explainFinding`: the loans by policy from SQL, the policy pages from Confluence and
  the exception tickets from Jira, both searched as the viewer, each part saying why when it can't run, and the ids
  and keys found added to the finding).
  `src/investigation/related.ts` (`runRelated`, behind the `getRelatedWork` resolver: what Teamwork Graph links to the
  finding's policy pages, tickets and follow-up issues, as the viewer, Explain run first when the finding stores none;
  NO_SETUP, NOT_FOUND, SCOPES_PENDING, NOTHING_TO_START, UNAVAILABLE or READY, partial when some queries failed), shown on
  the finding's Related work tab by `components/RelatedWork.tsx` with the words in `related-text.ts`.
  The Credenza agent in Rovo (Phase 4; docs/architecture.md, "The agent"): `src/rovo/handlers.ts` (the entry points
  `src/index.ts` exports for the manifest's `action` modules: the account from the function's context, setup ready, one
  log line a call, a failure in one sentence, a consent error passed on, and each call recorded as an `agent_step` row,
  `recordStep`), `actions.ts` (`get-cohort-curves` from
  `readCurves`, `explain-cdr-change` from `saveFindingFrom` in `findings.ts`, `find-policy-context` from `runExplain`),
  `related.ts` (`find-related-work` from `runRelated`: counts in the summary, titles and names only in quoted text; the
  site's cloud id from the function's install context, `cloudIdFrom` in `handlers.ts`),
  `follow-ups.ts` (`get-follow-ups` from `readFollowUps`, and `propose-follow-ups`, the one `CREATE`: kinds only, code's drafts
  saved as PROPOSED through `runPropose`, the proposer from the context), `overview.ts` (`get-portfolio-overview`, `GET` with no inputs: the Portfolio overview's
  five figures with the month before and its emerging risk signals in the page's words, read by `readPortfolio`), `history.ts` (`get-decision-history`, `GET`: the Decision history read, people as "you" or "a
  person", reasons and titles quoted), `explanation.ts` (`save-explanation`, `CREATE`: the
  agent's text saved as a new `agent_step` row and the check's verdict; the tab's read, checked each time it opens, is
  `src/investigation/explanation.ts`, behind the `getExplanation` resolver, with its contract in `src/shared/explanation.ts`),
  `inputs.ts` (each input's form), `links.ts` (full links: the site's base URL from Jira's server info and the global
  page's path), `respond.ts` (the one answer shape: summary, figures as the page writes them, items, links, quoted text,
  next), `standing.ts` (where an investigation stands, as three actions tell the agent: its status and the segment's evidence level, in words and no numbers) and `prompt/credenza-analyst.txt` (the agent's prompt, the manifest's `agent-prompt` resource).
  `test/` holds its tests, `test/manifest.test.ts` among them (every handler exported, every resource
  there, the admin and global pages' keys, the issue panel drawn only where the `credenza-action` property is, the consumer's queue, the scopes, and the agent: its actions, forge lint's limits, all
  `GET` but `propose-follow-ups` and `save-explanation`, and a prompt that names exactly its actions), `test/access.test.ts` (who may open Credenza, from Jira's answer, failing closed, and every global-page resolver but
  `getAccess` refused without it), `test/rovo.test.ts` (the agent's actions on the fake book
  and site: 2024 against 2023 with the page's figures, the finding saved once and linked, its policies, pages and tickets,
  every decimal in a summary among the figures, each refusal, every action refused without access (D4), the account from the context only, the links, and task 2's
  done-when: the drafts proposed from the agent, word for word, shown PROPOSED on the finding's Follow-ups tab, nothing
  created in Jira until a person approves there; and task 3's: an explanation with only returned numbers shows "Every number
  checked", one with a planted number has it marked, checked against the finding's steps and the saver's own curves and overviews only,
  each call recorded, a failed record leaving the answer as it was), `test/explanation.test.ts` (the Explanation tab's
  words), `test/investigation.test.ts` (the curves
  on a stub runner and the page's pure helpers), `test/portfolio.test.ts` (the Portfolio overview's reads on
  `test/support/fake-portfolio-db.ts`, which answers core's statements from a generated book through the engine: the five
  figures and the period before as `npm run summary` prints them, the trend, bands and grid, the rows behind each adding up
  to it, and each refusal before any read), `test/portfolio-page.test.ts` (the overview's words, tables and each rows
  table's total row against the same figures), `test/signals.test.ts` (task 10: the overview's signals equal core's
  `signalsFromBook`, 2024 first, the brief and each line's words, never a cause, Start investigation's pick, the rows behind
  each signal, and the agent's `get-portfolio-overview`), `test/layout.test.tsx` (the layout with UI Kit as plain elements, walked: every row of
  cards side by side stretches and every card fills its column, on the overview's tiles, Trend and Exposure, the cohort curves, the
  figure tiles and the steps before a book; each overview tile's label two lines' room and its empty lines kept; the breadcrumb's
  slash in a Box of its own; the issue panel's figures beside their labels and its people free to wrap), `test/routing.test.ts` (the routes against the manifest's
  sidebar, an investigation's sections and the older Findings addresses, and the pinned height), `test/workspace.test.ts` (the
  workspace's words: the four evidence levels, never "caused", the list's rows, the menu against the routes, its counts, the next
  step and the activity's lines), `test/analysis.test.ts` (an investigation's analysis ends where it was saved, takes only the id,
  and says so when the book loaded now no longer backs it), `test/drilldown.test.ts` (every outcome and refusal on
  `test/support/fake-book-db.ts`, which answers the reads and a finding's writes for a generated book in memory,
  and the table against `npm run summary`), `test/findings.test.ts` (a finding saved with the engine's figures,
  once, forged figures ignored, read back after the book is loaded again, a segment the book no longer has, and
  the page's words), `test/follow-up-project.test.ts` (the projects and their standard issue types, saved as Jira has them, refused
  for anyone but an admin, for a request it can't read, a project Jira can't find, an issue type from elsewhere and a
  project the admin can't create issues in, a site with no project, and the words), `test/follow-ups.test.ts` (task 7's done-when:
  two of three approved make exactly two issues with the approved text, a rejection none, a rerun nothing; each refusal, two
  decisions or creates at once, a property planted outside the follow-up project, a failed create and a lost answer
  retried once, and the words; Phase 6, task 5's done-when: an assignee and a due date on the issue, a field the create screen lacks,
  an assignee Jira refuses, and Remediation's Jira status, Done and Overdue, read as the viewer; and the issue's panel on each issue
  made, and none on a sample ticket), `test/issue-context.test.ts` (the follow-up issue's panel: the 2024 investigation's figures as
  saved and who approved it, in two reads; nothing for another key, one not created, two with one key or a deleted investigation; a
  key that isn't one, no access or no setup refused before any read; the key from the context, never the payload; the words and
  links), `test/decisions.test.ts` (who opened a finding, from the context only; one event for each
  follow-up proposed, approved, rejected and created and none on a rerun, a failed event never undoing the change; a status
  changed once with its reason and evidence, each refusal, two at once, a change that stopped after its event finished on the
  next read; the owner; and the activity, with follow-ups from before the log read from their rows), `test/sample.test.ts` (the sample
  content on `test/support/fake-atlassian.ts`, an in-memory Jira and Confluence: 4 pages (2 policies, 2 committee decisions) and 339 tickets in batches of 25, nothing made twice even before
  the search catches up, refused for anyone but an admin, a stopped run picked up, and the words),
  `test/explain.test.ts` (the 2024 finding's loans by policy, the UL-v2 and UL-v3 pages and its 11 exception tickets
  after the sample step, the links stored once, nothing found, no Confluence, a scope pending, a failed search, a
  consent error passed on, and the tabs' words), `test/related.test.ts` (the Related work tab's read on
  `test/support/fake-graph.ts`, an in-memory Teamwork Graph that reads the ids from the request's variables: the three
  lists, a hidden issue left out, nothing linked, partial, the graph unavailable three ways, the scopes pending, Explain
  run first, a consent error passed on, every field checked, and the words), `test/test-set.test.ts` (the agent test set:
  a question asked, the agent's actions run as the admin and recorded, the answer scored with only the asker's calls from
  the ask until their next question, a planted number, each case's figures returned by its actions, each refusal, and the
  words), and
  `test/seed.test.ts`, the load from the click to the
  last chunk on `test/support/fake-seed-db.ts`, an in-memory stand-in for the seed's statements. It is a workspace of the root, so its dependencies
  install at the root. Deployed to the development environment and installed on Pim's dev site.
- `docs/`: see Key documents.

## Conventions

- TypeScript, strict. Node.js 24, the same as the Forge runtime (`nodejs24.x`; see `.nvmrc`).
  Two-space indentation, LF line endings (`.editorconfig`).
- Dependencies are pinned to exact stable versions: no `^` or `~` ranges and no `-next`
  pre-releases. TypeScript stays on 6.0.x, because typescript-eslint 8.72 supports TypeScript below
  6.1 (TypeScript 7 is out but not supported yet).
- Use Node 24 with its npm 11. npm 10 (Node 22) installs from the lockfile with `npm ci`, but fails
  with "Cannot read properties of null (reading 'edgesOut')" when it has to resolve Vitest 5 again,
  for example on `npm install <package>`.
- Never commit secrets, API tokens, `.env` files or anything from `.forge/`.
- Pim's PC is Windows on ARM. Give commands that work there, or say when one does not.
