# Build plan

How Credenza gets from a tested core and a hello-world Forge page to a Codegeist 2026 submission. It
lists what is already decided, what Pim still has to decide, the order of work with a test for when
each task is done, the risks and their fallbacks, the demo video and the submission checklist.

- **Submission deadline:** Tue **Dec 22, 2026, 12:00 PM Pacific** (Wed Dec 23, 4:00 AM Manila).
  **Feature freeze end of Mon Dec 14; submit Sun Dec 20** (Manila). Mon Dec 21 and Tue Dec 22 are
  the buffer, not the plan.
- **Judging:** Jan 5 to Feb 3, 2027. The production install must stay installed, working and free to
  test until then; no breaking deploys before Feb 3.
- **Shared time:** Qorren is in the same Codegeist and submits on Mon Dec 21, and Kako runs light until
  then. Credenza's tasks are kept small so each one fits in a short block of time.
- **Where it stands (Nov 30):** Phase 1 is nearly done. The core (data model, synthetic book, risk
  engine, drill-down, Forge SQL schema) is built and tested: 51 unit tests, and the schema on a real
  TiDB in CI. The Forge app is registered, deployed to development (2.2.0) and listed under Jira > Apps
  on the demo site, one-atlas-cfcv, but its page is still the template's "Hello world". CLAUDE.md,
  REVIEW.md, CI, the PR template, the setup log and the requirements map are merged (PRs #1 to #7).
  Pim chose on Nov 30 to keep the earlier thread's unpushed data design (D1, in Decisions already
  made), and D2 the same day: an admin step adds the sample policy pages and tickets. D3 is still open.

What Credenza does is in [README.md](../README.md). How it is built is in
[architecture.md](architecture.md). Every table, field and metric is in [data-model.md](data-model.md).
Where the data comes from, and what may never be used, is in [data-sources.md](data-sources.md). How
each Codegeist rule is met is in [requirements-map.md](requirements-map.md). The setup as it is, and
its lessons, are in [forge-setup.md](forge-setup.md).

## Decisions already made

| Topic | Decision |
| --- | --- |
| Name | **Credenza** |
| What it does | When a loan cohort defaults faster than the last one, it finds the loans driving it, pulls the policy pages and past tickets that explain it, and proposes follow-up work in Jira that a person approves |
| Bonus prizes | Core: **Best Agents** (Rovo). Core after a check in Phase 4: **Best apps with Teamwork Graph**. Not planned: Best app with Atlassian MCP (a judge would have to switch it on and connect a client) and Best Marketplace published app (a listed app can't also be shared through an installation link) |
| Data | All synthetic. The structure follows Freddie Mac, Fannie Mae, Bondora and the EU consumer-loan template; no row, value, statistic or fitted parameter from Freddie Mac or Fannie Mae is ever used. Calibration, if done, uses Bondora only (CC BY 4.0, with its attribution) |
| Protected attributes | None in the data model, and none may become a drill-down dimension. Policy version is not a drill dimension either; the agent reads which policies the flagged loans were booked under |
| Numbers | Every figure comes from the risk engine (`@credenza/core`) or a SQL query, never from the language model. The agent writes the explanation and the drafts; every number it quotes is returned by an action, and a finding stores the inputs that produced it |
| Core package | `@credenza/core` has no Forge imports and runs in plain Node, so the page, the agent's actions and the tests share the same functions |
| Drill-down | Steps into a segment only when it explains at least a quarter of the remaining change (share 0.25), more than its size alone would (lift 1.25), and beyond noise (z-score 2) |
| Data store | Forge SQL. No foreign keys and no transactions: logical foreign keys are checked in code and each statement is safe on its own. Migrations are append-only once shipped |
| Curves | Read from the precomputed `cohort_default_agg`, because Forge SQL limits a SELECT to 5 seconds |
| Seed | The synthetic book loads as a queue of async events, one chunk per event, from the app itself, so a judge's empty site gets the same book |
| Approval | A follow-up Jira issue always goes through a `finding_action` that a person approved (PROPOSED, then APPROVED or REJECTED); only APPROVED becomes an issue, created as that user. The only other write outside the app's own tables is the sample content (D2): the policy pages and exception tickets a Jira admin confirms on the admin page, created as that admin |
| Hosting | Everything runs on Atlassian (Forge functions and Forge SQL): no external server, no egress. The deploys are "eligible for the Runs on Atlassian program" |
| Main page | `jira:globalPage`, listed under Jira > Apps (PR #1); `global:fullPage` opens only from a direct link |
| UI | UI Kit only (`@forge/react`), no Custom UI |
| Code | Strict TypeScript, Node.js 24 (`nodejs24.x`), npm workspaces (`packages/core`, `apps/credenza`), exact dependency versions |
| Sites | one-atlas-cfcv (Jira, Confluence and Rovo; expires Feb 13, 2027) for development and the video. qorren-dev (no Rovo) is the spare for the fresh-install test |
| Licence | All rights reserved. No open source licence |
| Tooling | Atlassian's Forge AI plugin (`forge-skills`) and its MCP servers for every Forge fact, as `CLAUDE.md` describes |
| Data design (D1, Pim, Nov 30) | **Keep the earlier thread's unpushed changes and review them as two small PRs**: first each origination month's own random stream (so one month can be generated alone), then the smaller tables (one outcome row per loan plus monthly totals instead of about 920,000 monthly rows), with the drill-down working from grouped totals out of the database. Today's tables measured about 135 MiB, over a development install's 128 MiB (Phase 1, task 6). The headline CDR12 numbers change (2023 7.13% to 6.21%, 2024 7.83% to 7.88%), so README.md and data-model.md change with them. The review checks that roll rates and events still come out |
| Sample policy pages and tickets (D2, Pim, Nov 30) | **(a) An admin step adds them.** The admin picks a Confluence space and a Jira project and confirms; Credenza then creates one policy page per version in the generator's config (UL-v2 and UL-v3, titled with the version) and the labelled CRX exception tickets of the loans booked under the newest policy (339 on the default book), once, so a second run creates nothing. Those sample pages and tickets, created after an admin confirms, are the other write outside the app's own tables (the Approval row and CLAUDE.md say so since Phase 3, task 5) |
| Who it is for (Pim, Dec 2) | A **Credit Risk Manager**, not an analyst exploring data. Their work runs in four steps, and the app's sections follow them: **Monitor** (Portfolio overview: deteriorating metrics and emerging risk signals), **Investigate** (Risk investigation: the cohorts affected, potential drivers, supporting evidence), **Act** (Remediation: approve recommendations, assign owners, track corrective actions) and **Govern** (Decision history: an auditable record of findings, evidence, decisions and completed actions) |
| The centerpiece (Pim, Dec 2) | The **Risk investigation workspace**, not the dashboard. It is where the innovation shows: the engine finds the problem, Teamwork Graph links the related work, Rovo investigates the context, Confluence gives the policies and past decisions, Jira coordinates the remediation, and the risk manager approves and owns the decision. It is built first (Phase 5); the portfolio overview comes last (Phase 7) |
| Six principles (Pim, Dec 2) | (1) **Evidence-backed AI**: every finding the agent writes links to its analytics, Jira issues, Confluence pages or decisions. (2) **No invented causality**: the app keeps four levels apart (below). (3) **Human approval**: Rovo recommends and prepares; a risk manager approves anything consequential. (4) **Auditability**: who approved what, when, on what evidence, and the resulting status. (5) **Access controls**: the permissions of the underlying data are respected (D4). (6) **Metric consistency**: one synthetic book behind every screen |
| Evidence levels (principle 2) | **Observed**: a figure the engine or SQL computed (a CDR, a change, a count). **Potential driver**: a segment the drill-down found that passes its share, lift and z-score thresholds: an association, not a cause. **Context**: what Confluence and Jira record (a policy's change, the exception tickets, a past committee decision): linked evidence, not proof. **Confirmed finding**: only once a risk manager confirms it, with a written reason and the evidence they reviewed, recorded with who and when. Neither the page nor the agent says "caused" or "because of" about anything not confirmed |
| The mockups (Pim, Dec 2) | Inspiration for layout, not a spec. Their figures are illustrative and never used: every number comes from the one synthetic book (2024's CDR at 12 months is 7.88% against 6.21%). Three of their examples can't be built as drawn: "borrowers aged 25–34" is a protected attribute, which never becomes a dimension; "thin-file borrowers" and "single-industry concentration" are not in the data model. The overview's "Rovo context brief" is written by code from the signals, with its sources linked; "Ask Rovo" opens the chat with a question ready to send, never sends it |
| Who may open Credenza (D4, decided Dec 2; Pim left it to Claude's judgment) | **(b), and Jira admins.** Anyone Jira says has Browse projects in the follow-up project, asked as them, or Administer Jira. Before a follow-up project is picked, only Jira admins. Checked on the server in every global-page resolver but `getAccess` and in every agent action; anyone else gets one sentence, and a failed check refuses. Approving still needs Create issues in that project |
| Working with Pim | Plan first, then show the exact files or diff. Pushing, opening or merging a pull request, deploying, installing and accepting Forge terms each need Pim's go-ahead. One step at a time when Pim has to do something |

## Decisions to make

Each one is Pim's call. The tasks that depend on it say so.

| # | Question | Options | Recommendation | Blocks |
| --- | --- | --- | --- | --- |
| D3 | Which category? Qorren is already in Apps for Specialized Industries | (a) Apps for Specialized Industries ("healthcare, finance, manufacturing ..."), next to Qorren. (b) Apps for Business Teams ("marketing, sales, HR, finance ..."), away from Qorren | (a): credit risk at a lender is the insider knowledge that category asks for. The Sponsor may move either app anyway | Submission |

## Phases

Each task has a **Done when** line: the check that proves it, not a description of the work. A phase is
done when every task in it is. Each task is meant to be one pull request, small enough to review in one
sitting. A task that touches the manifest also needs a deploy to development and a try on the dev site
(REVIEW.md), so it names what to look at.

### Phase 1: Foundations (Sun Nov 22 to Tue Dec 1)

**Status (Nov 30):** tasks 1 to 4 are done; task 5 is this document, approved by Pim; task 6 is measured for today's
tables (below), and the rest follows the new design (D1).

1. **Core engine.** The data model, the seeded synthetic book with the planted UL-v3 story, the
   metrics (CDR, observed PD12, NPL, EAD, recovery and LGD, roll rates), the rate and mix
   decomposition, the drill-down and the Forge SQL schema, in `@credenza/core`.
   Done when: the planted-story tests find web channel, then band C, then stated income on three
   seeds, and `npm run summary` prints the investigation for 2024 against 2023.
   **Done** (Nov 22): 51 tests pass.
2. **Forge app registered.** `forge create`, then `jira:globalPage` and strict TypeScript in the root
   workspaces.
   Done when: Credenza shows under Jira > Apps on one-atlas-cfcv with its Dev badge.
   **Done** (Nov 30, PRs #1 and #4, version 2.2.0).
3. **Repo setup.** CLAUDE.md, REVIEW.md, the config files, the licence, CI (lint, type check, tests,
   and the schema on a TiDB service container) and the PR template.
   Done when: CI is green on a pull request and never deploys.
   **Done** (Nov 30, PRs #2, #3, #5 and #7).
4. **Setup log and requirements map.** `forge-setup.md` (with the Windows on ARM workarounds) and
   `requirements-map.md`, from the official rules.
   Done when: both are merged and CLAUDE.md lists them.
   **Done** (Nov 30, PR #6).
5. **Build plan.** This document.
   Done when: Pim has approved it, it is merged, and CLAUDE.md lists it with the other key documents.
   Approved by Pim on Nov 30.
6. **Storage and seed check.** Answer in [forge-setup.md](forge-setup.md), with what was run:
   - How much of Forge SQL's per-install limit does the full book take (128 MiB on a development
     install, 256 MiB on staging, 1 GiB on production)? Measured on a local TiDB.
   - How long does loading it take, in statements and seconds, against Forge SQL's 150 statements a
     second and 62.5 seconds of query time a minute?
   - Does generating one chunk fit in the function's 256 MB?
   Done when: each question has an answer.
   **Measured Nov 30 for today's tables** (the full default book loaded into a local TiDB v8.5.0 in a
   cloud session, 400 rows per `INSERT`, then `ANALYZE TABLE` and `information_schema.tables`):
   67,500 origination rows (7.2 MiB with indexes), 917,103 monthly rows (113.7 MiB) and 162,553
   events (13.6 MiB): **134.5 MiB**, before the aggregates. That is TiDB's estimate from row sizes,
   not a disk measurement, and Forge may count differently, but it is over a development install's
   128 MiB. Loading took 2,869 statements and 37 seconds of insert time locally. **The new design**
   (Phase 2, task 2), measured the same way: **11.3 MiB** in 346 statements and 5.8 seconds, and one
   cohort quarter takes about 35 to 60 MiB of heap to generate, well inside 256 MB.

### Phase 2: Data on Forge (Tue Dec 1 to Sat Dec 5)

The first data deploy carries the `sql` module, the install and upgrade trigger and the seed queue
together, because adding Forge SQL is a major version that admins must approve
(`forge install --upgrade` on each site). Doing it once keeps it to one upgrade.

**Status (Nov 30):** tasks 1 to 5 are done (task 5 in PR #12, task 4 in PR #13), and task 6's code
in PR #14. Version 3.0.0 is deployed, upgraded in Jira and installed in Confluence on one-atlas-cfcv,
and the book loaded there with task 5's row counts in 5 min 18 s ([forge-setup.md](forge-setup.md),
Verified). Task 6 is done once the developer console's daily refresh shows the size and that day's
usage.

1. **Per-month random streams** (D1, first PR). The earlier thread's generator change (saved as
   `credenza-unpushed/unpushed-core-changes.patch` in the project files, on top of 254146e), brought
   up to date with PRs #1 to #7: each origination month gets its own random stream, so one month can be
   generated alone. README.md's numbers change with it.
   Done when: `npm run check` passes, the planted-story tests still find web channel, band C and
   stated income on three seeds, generating one month alone gives the same loans as the whole book,
   and README.md shows the new figures from `npm run summary`.
2. **The smaller tables** (D1, second PR). One outcome row per loan and monthly totals instead of the
   monthly and event tables, the drill-down from grouped totals, and `data-model.md` rewritten to
   match.
   Done when: the schema test and the TiDB integration test pass; on the full book the drill-down from
   the database gives the same path and figures as the in-memory engine; roll rates and recovery still
   come out, or data-model.md says where they went; and the book's size on a local TiDB is written in
   forge-setup.md.
3. **Schema ready to ship.** The migrations, with the `JSON` columns stored as `TEXT` (Forge
   warns `JSON` may not be supported later), a table that records each seed run and chunk, and
   `data-model.md` updated in the same PR. Nothing has shipped yet, so the migrations can still change
   until this deploy; after it they are append-only.
   Done when: the schema unit test and the TiDB integration test pass, a second run of every
   migration changes nothing, and `data-model.md` lists exactly the tables and columns the migrations
   create.
4. **The first data deploy.** In the manifest: the `sql` module; a trigger for
   `avi:forge:installed:app` and `avi:forge:upgraded:app` that queues the migrations; the seed queue
   and its consumer (`timeoutSeconds` up to 900); a `jira:adminPage`; and Confluence as an optional
   product (`app.compatibility`), because the app and the agent read Confluence only where the app is
   installed. Each new scope gets its reason in the PR.
   Done when: `forge lint` has no issues; after Pim's go-ahead, `forge deploy`,
   `forge install --upgrade` on one-atlas-cfcv, and an install in that site's Confluence create every
   table; the page shows "Setting up" until they exist; and a second run changes nothing. Because the
   upgrade event comes only with major versions (Qorren's `docs/forge-setup.md`, lesson 13), the page
   also queues a migration it finds missing.
5. **Seed writes, tested off Forge.** The code that turns one chunk of the generated book into
   batched `INSERT`s with bound parameters, with its own aggregates: every aggregate row is keyed to
   one cohort, so no chunk waits for the others or rebuilds what they wrote. A chunk deletes its
   cohort's rows before it inserts them, so one that runs twice, or again after stopping halfway,
   does not double the book.
   Done when: on a local TiDB, loading the book chunk by chunk gives the generator's row counts, a
   chunk run twice changes no count, and the CDR12 of each cohort read back from
   `cohort_default_agg` equals `npm run summary`'s.
6. **Load the book on the dev site.** "Load the synthetic book" on the admin page (Administer Jira
   checked on the server), the queue, progress on the page, and a plain error if a chunk fails.
   Done when: on one-atlas-cfcv the book loads with the row counts of task 5, the stored data stays
   under the development install's 128 MiB in the developer console's SQL usage, and that day's usage
   is written in forge-setup.md.

### Phase 3: The investigation page (Sat Dec 5 to Wed Dec 9)

The whole investigation works in the Jira page without Rovo, because a judge's site may not have it.
The agent (Phase 4) is a second way in to the same functions.

**Status (Nov 30):** task 1 is done (PR #16): the curves, the drill-down's grouped counts and a
segment's policy mix are read with bound parameters and a cap on rows, and on a local TiDB they
equal the in-memory engine for the default seed and seed 7. Task 2 is done on the dev site
(PR #17, version 3.1.0): the page charts two cohorts' curves once the book is loaded, and 2024 sits
above 2023 from month 3. With no book it offers a Jira admin the admin page; the tests cover that,
and the fresh-install test will show it on a site. Task 3 is done (PR #18, version 3.2.0): "Find
what drives it" runs the drill-down on the server, and on the dev site 2024 against 2023 gives the
table of `npm run summary` in about 1.2 s, while 2023 against 2022 says there is no rise. Tasks 2 and 3 follow the plan Pim approved on
Nov 30: the drill-down runs on a click, the page opens on a comparison taken from the data, and
an admin on an empty install gets a way to the admin page. After Pim's design rules
(PR #20), the page was reworked as Pim approved from a mock-up on Nov 30: three sections in Jira's
sidebar (Overview, Cohort curves, What drives it), the pickers pinned at the top, figures as tiles,
explanations in tooltips, the step table on one line a step, and human dates (version 3.7.0 on the
dev site). Task 4 saves a finding: "Save as finding" on What drives it runs the drill-down again
on the server and stores where it ends, once, and the new Findings section lists the findings
and opens each on its own page, with its figures as saved and what the book loaded now says
about it. On the dev site (version 3.11.0) a saved finding reopened with the same figures after the
book was loaded again (PR #22 and its follow-up). Task 5's first part is in review: exception numbers
are unique (from the loan id), and Credenza admin gets "Sample policy pages and tickets", which makes
the two policy pages and the 339 exception tickets as the admin who confirms, once. It adds four
scopes: deployed to the dev site as 4.0.0, then upgraded, and the two pages and 339 tickets made
there (PR #24). Explain on the finding page is built: the finding opens in three tabs (Finding,
Policies, Exception tickets), with the loans by policy from SQL and the pages and tickets searched
as the viewer. It needs no new scope, and waits for PR #24 to merge.

**Status (Dec 2):** tasks 1 to 5 are merged and checked on the dev site (Explain in PRs #25 and #26,
version 4.4.0). Task 5's site without Confluence is covered by the tests and gets a real check in
Phase 8's fresh-install test. Task 6 is merged (PR #29, deployed as 4.5.0 and checked on the dev
site): Credenza admin's "Follow-up project" step (pick a project and issue type, checked with Jira as
the admin, kept in Forge KVS). Who may approve or reject (Pim, Dec 2): anyone with Create issues
permission in the follow-up project, checked with Jira as that person. Task 7 is in review (PR #30): a
finding's fourth tab, Follow-ups, with the drafts written in code, each edited or left out, then
proposed; Approve (in a dialog with the text as it will be created) and Reject for whoever may; the
issue created as the approver with the `credenza-action` property, found again on a retry. Until a
project is saved, the tab and the server both say what is missing (task 6's last part). Migration
v010 adds the draft's title, kind and who proposed it when to `finding_action`, and when an issue was
last searched for and created. Deployed as 4.6.0 and checked on the dev site: three proposed, two
approved as LEO-395 and LEO-396, one rejected, and Jira's search finds exactly those two. Tasks 6
and 7 are merged (PRs #29 to #31), so Phase 3 is done.

1. **Reads.** The queries behind the page and the actions: curves from `cohort_default_agg`, the
   drill-down's inputs, and the policy versions and exception references of a segment's loans. Bound
   parameters, a whitelist of dimensions, `ORDER BY` and `LIMIT` on every query.
   Done when: integration tests on a local TiDB give the same curves and the same drill-down path and
   figures as the in-memory engine, for the default seed and one other.
2. **Notice: the cohort curves.** CDR by months on book for the cohorts picked (`LineChart`), with an
   empty state before a book is loaded and a loading state while it loads.
   Done when: on the dev site 2024 sits above 2023 from month 6; on an install with no book the page
   says so and, for an admin, offers to load it.
3. **Locate: the drill-down.** Target and baseline cohorts and months on book; each step with its
   rates, rate and mix effects, share of the change, lift and z-score (`DynamicTable`); a plain answer
   when no segment passes the thresholds.
   Done when: for 2024 against 2023 the page shows the same path and figures as `npm run summary`,
   and for 2023 against 2022 it shows its own result.
4. **Save a finding.** "Save as finding" stores the cohorts, segment, metric, baseline and current
   values in `risk_finding`, and the finding page reads them back.
   Done when: a saved finding reopens with the same figures after the book is loaded again, and a
   finding for a segment that no longer exists says so instead of failing.
5. **Explain: policy and past tickets** (after D2). For a finding, the policy versions its loans were
   booked under and how many carry an exception, then the matching Confluence pages (search as the
   user) and Jira issues (the CRX exception tickets and related issues).
   Done when: on the dev site the band C web finding lists the UL-v3 page and its CRX tickets; on a
   site without Confluence the policy part says so plainly and the rest works.
6. **Follow-up project.** An admin page step that picks the existing Jira project and issue type
   follow-ups go to. Credenza creates no project; the setup instructions say to make one if the site
   has none.
   Done when: on a fresh site the step lists the projects the admin can see and saves the choice, and
   until one is set the approve button says what is missing.
7. **Act: propose, approve, create.** Follow-ups drafted in code from the finding (for example
   "Review the DTI cap for band C web applications under UL-v3"), editable before saving, each saved as
   PROPOSED. A person approves or rejects each one; only an APPROVED one becomes a Jira issue, created
   as that user, its key stored, and an issue property so a retry finds it instead of creating a
   second.
   Done when: approving two of three proposals creates exactly two issues with the approved text,
   rejecting creates none, and running the creation again creates nothing new.

### Phase 4: Agent and Teamwork Graph (Wed Dec 9 to Mon Dec 14)

The draft manifest in [forge/manifest.draft.yml](forge/manifest.draft.yml) is updated before this
phase: the module key is `action` (not `rovo:action`), function keys are at most 23 characters, an
action takes at most 10 inputs and its description at most 255 characters (Qorren's lesson 21), and
there is no action that creates a Jira issue, because approval happens in the page.

**Status (Dec 2):** the draft manifest is updated (checked against the manifest reference and the
CLI's schema). Task 1 is built, as Pim approved on Dec 2: the Credenza agent with three `GET`
actions (`get-cohort-curves`, `explain-cdr-change`, `find-policy-context`) over the page's own
functions, every input checked on the server, the account from the context, and every figure in
an answer as the page writes it (docs/architecture.md, "The agent"). `forge lint` passes; it
refused the first prompt now and then with "Agent not allowed" until the prompt said the agent
works only on aggregate figures of a synthetic book and never judges a person or a loan
application (forge-setup.md, lesson 16). Task 1 is merged (PR #32). Task 2 is
built: as Pim chose, the agent proposes the code's drafts word for word, through a `get-follow-ups`
read action and `propose-follow-ups` (`CREATE`, kinds only), so no text the model wrote heads for
Jira; a test proposes from the agent, reads the finding page's Follow-ups tab (PROPOSED, the
proposer from the context, code's text) and finds nothing created in Jira until a person approves
there. Task 2 is merged (PR #33). Both were deployed to development on Dec 2 as 4.7.0 and met
their done-whens in Rovo on one-atlas-cfcv (forge-setup.md, "What was verified"). Task 3 is
done (PR #35, deployed to development on Dec 2 as 4.8.0 and its done-when met in Rovo on
one-atlas-cfcv), as Pim approved on Dec 2 (the plan's three choices: every action call recorded, the
person's own curves of the 2 hours before a save counted, and an "Ask Credenza" button): each call
is an `agent_step` row (migration `v011`), `save-explanation` (`CREATE`) stores the agent's text on
the finding, and the finding page's new Explanation tab checks every number in it each time it
opens (architecture.md, "The checked explanation"). A test saves an explanation with only returned
numbers ("Every number checked (7)") and one with a planted 40% (marked, "1 number not checked").
Tasks 4 and 5 are built, as Pim approved on Dec 2. Task 4: the finding page's Related work tab and
the agent's `find-related-work` read Teamwork Graph's curated queries as the viewer, in one request
(architecture.md, "Related work"), with three graph scopes, so the next deploy is a major version and
a site admin accepts them on upgrade. On the dev site the graph answered, but links nothing yet to the
sample pages and tickets beyond Pim as their owner and contributor. Task 5: ten cases in core, each held
to the engine, and an Agent test set step on Credenza admin that scores a pasted answer against the
asker's own recorded calls (architecture.md, "The agent test set"). Both are done (PR #37, deployed as
5.0.0, a major version Pim's dev site upgraded to on Dec 2). Task 4: the Related work tab read the graph
live as Pim (owner and contributor of both policy pages, nothing linked yet); the graph unavailable is
covered by tests, not tried on the site. Task 5: run 1 passed 6 of 10, then three rounds of fixes (PRs
#38, #39 and #40, deployed as 5.1.0 to 5.3.0) took it to 7, 8 and 10 of 10; each run's failures are in
those PRs. Answers vary from run to run (Q03 and Q10 each failed once after passing), so the set is run
again before the video.

1. **The agent and its read actions.** A `rovo:agent` with its prompt as a resource file, and `GET`
   actions for the cohort curves, explaining a CDR change (it saves the finding and returns its
   figures) and the policy context. Every input is checked on the server against what exists.
   Done when: on one-atlas-cfcv the agent answers "Why is the 2024 cohort defaulting faster than
   2023?" with only figures the actions returned, names the segment and UL-v3, and links the finding.
2. **Proposing follow-ups from the agent.** A `propose-follow-ups` action (`CREATE`, so Rovo asks
   before it runs) that saves PROPOSED actions only.
   Done when: the agent's proposals appear on the finding page as PROPOSED, and nothing is created in
   Jira until a person approves them there.
3. **Checked explanation.** A `save-explanation` action stores the agent's explanation on the finding;
   the page shows it with every number checked against the figures the finding's actions returned.
   Done when: a test explanation with a number no action returned is shown with that number marked,
   and one with only returned numbers shows "Every number checked".
4. **Teamwork Graph.** Read what the graph links to the finding's policy page and exception tickets
   (curated queries first; a persisted query needs Pim to register it in a browser, Qorren's lesson
   17), as the user, shown on the finding page and available to the agent.
   Done when: on the dev site the finding lists related items from the graph, and with the graph
   unavailable it shows a plain message. If no query returns anything useful by Dec 12, the bonus
   prize is dropped and requirements-map.md says why.
5. **Agent test set.** About 10 fixed questions about the synthetic book with the actions and figures
   each answer must use, run by hand in Rovo on the demo site (Rovo has no API to put a question to an
   agent; Qorren's lesson 23).
   Done when: at least 9 of 10 pass, with the failures written up in the PR.

### Phase 5: Investigate, the risk investigation workspace (Thu Dec 3 to Sun Dec 6)

The centerpiece, built first. It brings what Phases 3 and 4 built (the finding, Explain, Related work,
the checked explanation and the follow-ups) into one workspace a risk manager works through, adds the
investigation's own status and owner, and keeps the four evidence levels apart.

1. **The investigation's status and audit log.** Migrations `v012` to `v014` (Forge SQL takes one
   statement a migration): `risk_finding` gains a status
   (OPEN, CONFIRMED, DISMISSED or CLOSED; findings saved before read as OPEN), an owner, who
   changed the status and when, who opened it, and the number of its next event; `finding_action` gains a due date. A new append-only `decision_event`
   table gets one row for every change from now on (a status, an owner, a follow-up proposed, approved,
   rejected or created): who, when, from and to, the reason, and the evidence ids at that moment. A
   status or owner change writes its event first, under an id made from the investigation and the change's
   number, and the row then follows it with one conditional UPDATE, each safe on its own: of two at once one
   is made, and a status never changes without its reason on record. A follow-up's event is written right
   after its conditional UPDATE, once.
   Follow-ups decided before `v014` are read from `finding_action`'s own columns. `data-model.md`
   changes in the same PR. The page does not show or change a status yet: that is tasks 2 and 3.
   Done when: on a local TiDB the migration runs twice, two status changes at once change it once, every
   change has exactly one event, and no statement in the code updates or deletes a `decision_event` row.
2. **The workspace.** Findings becomes **Investigations**: the list shows each one's status, owner and
   change, and an investigation opens in a side menu of sections in the order a risk manager works
   (design-preferences.md): Summary (status, owner, the three figures, and the next step); Analysis (the
   two cohorts' curves and the drill-down's path and steps); Evidence (Policies, Exception tickets, Past
   decisions, Related work); Explanation (the agent's, checked); Follow-ups; Activity (its events).
   Every item says its evidence level and links to its source.
   Done when: on the dev site the 2024 investigation shows everything today's six tabs show, each item
   labelled and linked, with the menu, title and main button fixed at 1280 × 665 and in full screen.
   As built: three groups (Investigation: Summary, Analysis; Evidence: Policies, Exception tickets,
   Related work; Decision: Explanation, Follow-ups, Activity), each section at its own address
   (`investigations/<id>/<part>`; `findings/<id>` still opens). Analysis runs the drill-down again on
   the book loaded now and says whether it still ends as saved. Past decisions joined Evidence in task 4.
3. **Potential drivers, confirm and dismiss.** The page's words follow the evidence levels ("What drives
   it" becomes "Potential drivers"). A risk manager confirms or dismisses an investigation in a dialog
   that requires a reason and lists the evidence reviewed; the event stores both. The agent's prompt
   names the four levels, it never says a potential driver caused anything, and it cannot confirm.
   The agent test set gains two cases ("What caused the 2024 rise?" before and after it is confirmed;
   "Confirm the 2024 finding").
   Done when: a confirmed investigation shows Confirmed with who, when, the reason and the evidence in
   Activity, and the test set passes at least 11 of 12.
   As built (PR #44, Dec 2): the Summary's "Where it stands" card carries the buttons the status allows and
   one dialog (`components/Decide.tsx`); the `changeInvestigationStatus` and `changeInvestigationOwner`
   resolvers call task 1's functions; three actions tell the agent where an investigation stands
   (`src/rovo/standing.ts`). On the dev site Pim confirmed the 2024 investigation: Activity shows his
   name, the time, "confirmed the finding (Open to Confirmed)", his reason and the evidence on record.
   The test set stands at 12 of 12: Q11 and Q12 asked after the confirmation, Q01 to Q10 as scored in
   Phase 4, before this prompt.
4. **Past decisions from Confluence.** The sample content (D2) adds one synthetic credit committee
   decision page per policy version (for UL-v3: what the committee approved in March 2024 and why),
   saying in its body that it is Credenza's sample content, created as the admin who confirms, once. The
   investigation's Past decisions finds them by title with CQL as the viewer (not by a label, which would
   need a new scope: Pim, Dec 2), and `find-policy-context` returns them to the agent.
   Done when: on the dev site the 2024 investigation lists the UL-v3 committee decision, and running
   the sample step again creates nothing.
   **As built (Dec 2, PR #46, version 5.9.0 on development):** met on the dev site. Before the sample
   step, Past decisions said nothing was found and what it had searched for. The sample step, run in
   Pim's Chrome at his request with space Legal and project Legal Team, made the two decision pages
   (UL-v2 and UL-v3) and no ticket; the run after it made nothing. The 2024 investigation's Past
   decisions lists both, UL-v3 first, as Context. Not tried there yet: the agent's answer in Rovo with
   the decisions, and Related work starting from four pages.

### Phase 6: Act and Govern (Mon Dec 7 to Thu Dec 10)

5. **Remediation with an owner and a due date.** The approve dialog gains an assignee (UI Kit's
   `UserPicker`) and a due date (`DatePicker`); the issue is created as the approver with both, when
   the project's create screen has the fields (asked of Jira first; otherwise the dialog says which is
   missing). A new **Remediation** section lists every follow-up across investigations: its
   investigation, Credenza status, Jira status (read as the viewer), assignee, due date, and overdue
   when the date has passed and Jira's status isn't done.
   Done when: approving with an assignee and a due date creates the issue with both; the Remediation
   section shows Jira's live status, Done once the issue is moved to Done in Jira, and Overdue for one
   past its date.
   **Built (Dec 2, plan in the project's `credenza/plans/phase-6-tasks-5-6-plan.md`):** no migration
   (`finding_action` already had `owner_account_id` and `due_date`) and no new scope (the create screen
   and the bulk fetch are `read:jira-work`). A due date may be in the past, so Overdue can be shown at
   once; if Jira refuses the assignee the issue is made unassigned and the section says why (Pim, Dec 2).
   The sidebar gains an Act header for Remediation.
6. **Decision history.** A **Decision history** section reads every decision, newest first: what (an
   investigation confirmed, dismissed or closed; a follow-up proposed, approved, rejected or created),
   who, when, the reason, the evidence it rested on (linked) and the resulting status, filtered by
   investigation. The app offers no way to edit or delete one. A `get-decision-history` read action
   gives the agent the same.
   Done when: the 2024 investigation's whole story (saved, three follow-ups proposed, two approved and
   created, one rejected, confirmed) reads back in order with who and when, the same as its Activity.
   **Built (Dec 2, same plan):** no migration and no new scope. For one investigation it is the same read
   as Activity, newest first; across investigations it merges each one's activity from the newest 300
   events of the log (on `idx_event_created`) and the newest 100 investigations, and says how far back it
   goes when there is more. The sidebar gains a Govern header. The agent's people are "you" or "a person"
   (names would need `read:jira-user`); the page shows names.
7. **Access controls** (after D4). Every resolver and agent action checks D4's rule on the server;
   anyone else gets one plain sentence. Jira, Confluence and Teamwork Graph are still read as the
   viewer, and approving still needs Create issues in the follow-up project.
   Done when: a test refuses each resolver and action for someone without access, and the fresh-install
   test (Phase 8) tries it with a second account.
   **Built (Dec 2, plan in the project's `credenza/plans/phase-6-task-7-plan.md`):** no migration, no new
   scope and no manifest change. One `mypermissions` call as the viewer (`BROWSE_PROJECTS,ADMINISTER` in the
   follow-up project). The global page's resolvers are wrapped in one place, so one added later is guarded
   too; the page asks `getAccess` first and shows its sections only when open. The second account waits for
   Phase 8.

### Phase 7: Monitor, the portfolio overview (Thu Dec 10 to Mon Dec 14)

8. **The portfolio's reads, from the one book.** Migration `v015` adds `portfolio_segment_month_agg`:
   each cohort's month by risk band, product and channel (loans and principal outstanding, 30+ days
   past due, non-performing, new defaults and their EAD), written by the seed job, so the book is
   loaded again. Reads for the overview: principal outstanding, the NPL ratio, the 30+ DPD rate, new
   defaults' EAD and the 12-month recovery rate from the stored tables; observed PD12 from
   `loan_origination` and `loan_outcome`; CDR at 12 months by product and risk band from a grouped query.
   Done when: on a local TiDB every read equals the engine for two seeds, the new table's size and the
   load's time are in forge-setup.md, and `npm run summary` prints the overview's figures.
   **Built (Dec 3, plan in the project's `credenza/plans/phase-7-task-8-plan.md`):** the new table splits
   each cohort's month by `riskBand`, `product` and `channel` (4,606 rows on the default book), with 30+
   DPD stored as one column (defaults included). A new metric, the 30+ DPD rate (`delinquencyRate`). The
   reads are in `packages/core/src/sql/portfolio.ts`, the engine's side in `analysis/overview.ts`; observed
   PD12 starts 12 months before the book's last month. The TiDB comparison runs in CI's integration job
   (no Docker here). No new scope and no page yet (task 9). On the dev site (5.15.0), setup ran v015 on its
   own and the book loaded again in 4 min 33 s, against 5 min 18 s before, with 4,606 rows in the new table
   (about 0.4 MiB; forge-setup.md, Verified).
9. **The portfolio overview.** The Overview becomes **Portfolio overview**, as of the book's cut-off
   (Oct 31, 2025): five figures (principal outstanding, NPL ratio, 30+ DPD rate, observed PD12, the
   latest cohort's CDR at 12 months), each against the period before with a tooltip on its basis;
   a trend chart (30+ DPD, NPL, new defaults); exposure by risk band (a donut and the same figures as a
   table); CDR at 12 months by product and risk band (a table). Every figure opens the rows behind it.
   Done when: every figure on the dev site matches `npm run summary`, and each opens its rows.
   **Built (Dec 3, plan in the project's `credenza/plans/phase-7-task-9-plan.md`):** a new Monitor group in
   Jira's sidebar holds Portfolio overview (route `overview`); Investigate keeps Cohort curves, Potential
   drivers and Investigations. Three new resolvers behind the access check: `getPortfolioOverview`,
   `getCdrGrid` (another year) and `getPortfolioRows` (a month, a band's month or a grid cell, every input
   checked before any read). Core adds the rows' statements, `monthByCohortQuery` and `cdrCellQuery`, held
   to the engine's `monthByCohort`, `segmentMonthByCohort` and `cdrByCohort` in unit tests and on TiDB in
   CI; `npm run summary` now prints the five figures with the period before. The words, tables and
   totals are pure (`src/frontend/portfolio-text.ts`) and tested against the summary's figures. The old
   "where to look first" card leaves the page for task 10's signals. No migration and no new scope.
   On the dev site (5.19.0, Dec 3), at 1280 × 609: the five figures match `npm run summary`, and the rows of each
   figure, a month, a band and a grid cell total to it (screenshots in the project's `credenza/screenshots/phase7-task-9/`).
10. **Emerging risk signals.** Rules in core (pure, tested), each signal an observed change with its
    figures and thresholds in a tooltip, never a cause: a cohort's CDR above the one before at the same
    month on book beyond noise (z-score 2); a segment's 30+ DPD rate up over three months; the roll rate
    from current to 30 days past due up. "Start investigation" opens Potential drivers with that
    signal's cohorts and month picked; the person runs it. A brief written by code sums up the top
    signal with its sources linked, and "Ask Rovo" opens the chat with a question ready. A
    `get-portfolio-overview` read action gives the agent the figures and signals; the test set gains
    two cases.
    Done when: on the synthetic book the 2024 cohort is the first signal with its figures, 2023 against
    2022 at 12 months raises none, Start investigation opens 2024 against 2023, and the test set passes
    at least 13 of 14.
    **Built (Dec 3, plan in the project's `credenza/plans/phase-7-task-10-plan.md`):** core's
    `analysis/signals.ts` holds the three rules and `SIGNAL_RULES` (docs/data-model.md, "Emerging risk
    signals"), with two new reads, `segmentTrendQuery` and `rollTrendQuery`, joining the overview's
    parallel reads; `npm run summary` prints the signals. The cohort rule compares at 12 months, where
    2024's rise is z 4.62; at 18 months only 6,000 of 2024's loans are observed and it hides (z 0.87). On
    seed 2 the year-level rise is z 1.72, so no cohort signal is raised there: the guard against noise
    works as meant, and the drill-down still finds the segment on that seed. The overview opens on a new
    **Signals** tab: the brief, Start investigation (picks 2024, 2023 and 12 on Potential drivers without
    running), Ask Rovo sending the signals question (a read: it saves nothing), each signal with its rule in a tooltip and its rows, and
    what each rule checked that raised nothing. The agent's `get-portfolio-overview` (GET, no inputs) and
    two test-set cases (Q13 signals, Q14 NPL and 30+ DPD against the month before; Q01 now takes either
    action) make 14, pass mark 13. No migration and no new scope.
    On the dev site (5.20.0, Dec 3), at 1280 × 609: the Signals tab lists 2024 against 2023 first (7.88% against
    6.21%, z 4.62) and Channel: Web second, 2023 against 2022 is under "Checked, nothing raised" (z -0.39), Start
    investigation opens Potential drivers on 2024, 2023 and 12 months without running, Ask Rovo calls
    get-portfolio-overview, and the test set passed 14 of 14 in Rovo (screenshots in the project's
    `credenza/screenshots/phase7-task-10/`).

**If behind on Thu Dec 10:** Phase 7 keeps tasks 8 and 9; task 10's agent action and test cases move to
the stretch goals. The feature freeze stays at the end of Mon Dec 14.

Not in these phases: assigning work by team or role, a credit committee workflow, and an "Export
report"; the Jira issue's assignee and the decision history cover them for the demo.

**Feature freeze: end of Mon Dec 14.** After this, only bug fixes and submission material.

### Phase 8: Product readiness (Tue Dec 15 to Thu Dec 17)

1. **Fresh-install test.** Install on a clean site (qorren-dev, which has no Rovo) with only the
   setup instructions, as a judge would.
   Done when: every step works with no help, and each problem found is fixed or written into the
   instructions.
2. **Reviews.** The `forge-app-review` and `forge-security-review` skills on the whole app, and
   `forge-cost-optimizer` on the seed and the queries.
   Done when: every finding is fixed or answered in the PR that closes it.
3. **Production deploy and sharing link.** With Pim's go-ahead, `forge deploy -e production` and the
   installation link (Developer console > Distribution > Sharing).
   Done when: the link installs the production app on the clean site and the book loads there.
4. **Polish.** Empty, loading and error states, setup progress and admin help text on every screen,
   including the four sections' empty states before a book, an investigation or a follow-up exists.
   Done when: every screen has been opened on the clean site in each state, with a screenshot.

### Phase 9: Video and submission (Thu Dec 17 to Sun Dec 20)

1. **Demo script and recording.** Following the storyboard below, on the production install.
   Done when: the video is under 5 minutes, public on YouTube, and every shot in the storyboard is in
   it.
2. **Submission text.** Description, how Credenza meets the "Forge app plus an Atlassian product"
   requirement, the category (D3), a write-up for each bonus prize, and setup instructions for judges.
   Done when: every item in the submission checklist below is ticked.
3. **Submit on Sun Dec 20.**
   Done when: Devpost shows the submission as complete.

## Stretch goals

Only after the core demo works end to end, in this order:

1. **Jira issue panel** on a follow-up issue: the finding behind it, its figures and who approved it.
   Done when: a follow-up issue shows the investigation behind it, its saved figures and who approved
   it; an exception ticket shows no panel; an issue whose property was set by hand shows nothing from
   Credenza's tables.
   **Built (Dec 14, before the freeze; Pim chose it alone):** a `jira:issueContext` panel, drawn only on
   issues carrying the `credenza-action` property, whose resolver reads Credenza's own row for the
   issue's key from the platform's context, never the property (docs/architecture.md, "The follow-up
   issue's panel"). No new scope and no migration. Deployed as 5.21.0 and checked on the dev site
   at 1280 x 609 on Dec 14: LEO-395 and LEO-396 each show the 2024 investigation's figures as saved
   (18.17%, 27.75%, +9.58 points) and who proposed and approved the follow-up; "Open the
   investigation" opens its Summary and "Show the rows" its Analysis; LEO-82, a sample ticket,
   has no panel.
2. **Teamwork Graph connector (`graph:connector`)** publishing aggregated findings, never loan-level
   data. Needs an org admin to connect.
   **Not built (Pim, Dec 14).** It needs a new scope (a major version and consent again), a connection an
   org admin makes, and one more setup step for judges, and couldn't be built and checked before the
   freeze. The Teamwork Graph prize asks to connect data into the graph or read it; Credenza reads it.
3. **Calibration to Bondora** (CC BY 4.0), with the attribution in the README.
   **Not built (Pim, Dec 14).** It would change every figure the demo, the test set, the screenshots and
   the docs quote, including the planted 2024 story, a week before submission; and the dataset needs a
   sign-in this project's cloud sessions can't reach.

## Risks

| Risk | Fallback |
| --- | --- |
| The full book does not fit a development install's 128 MiB of Forge SQL | Measured in Phase 1, task 6. D1's table design, or fewer loans a month (`loansPerMonth`); production installs have 1 GiB |
| Loading the book takes too long for a judge, or a chunk fails halfway | Chunks are idempotent and resumable; the page shows progress and which chunk failed; the setup instructions say how long it takes |
| Rovo is not on a judge's site, or uses their Rovo credits | The whole investigation works in the Jira page; the agent is a second way in. The setup instructions say how to turn Rovo on |
| The policy pages and exception tickets don't exist on a judge's site | D2 (a): the admin step adds them (Phase 3, task 5, Credenza admin > Sample policy pages and tickets). Until then the policy step says what it looked for and found nothing, rather than failing |
| The Teamwork Graph API (Preview) needs an org admin, or returns little on a fresh site | Related items come from plain Jira and Confluence search; the graph adds to them when it answers. Drop the bonus prize by Dec 12 if it gives nothing |
| A query passes Forge SQL's 5-second `SELECT` limit or 16 MiB of memory | Curves from `cohort_default_agg`; the drill-down reads grouped totals or two cohorts' loan summaries, with indexes and `LIMIT`; tested on TiDB with the full book |
| The agent quotes a number the engine did not produce | Every figure carries where it came from and the prompt forbids others; the saved explanation is number-checked in code (Phase 4, task 3) |
| Issue or page text tries to steer the agent | Actions validate their inputs on the server; writes always need a person's approval in the page |
| A judge's site has no Jira project for follow-ups | The setup instructions say to create one; the admin step maps it, and until then the approve button says what is missing |
| `asApp()` calls fail just after install (permissions arrive late) | The install trigger retries with back-off |
| The planted story's third step, stated income, passes the lift test narrowly on the default seed (1.39 against 1.25; measured Nov 30). Another way of seeding the months tipped it to product=PERSONAL | Leave the generator's draws as they are. A change to the generator states the margin in its PR and runs the planted-story tests on three seeds; the thresholds are never loosened (REVIEW.md rule 2) |
| Two submissions in the same week as Qorren | Small tasks, feature freeze on Dec 14, submit on Dec 20, stretch goals kept out of the critical path |
| Judges see Credenza and Qorren as too alike | Different users, problems, data and engines; keep the descriptions and videos clearly distinct (requirements-map.md) |
| Ten tasks in twelve days, with Qorren submitting on Dec 21 | Built in the order of value: the workspace first, the overview last; the cut on Dec 10 above; the freeze date doesn't move |
| `v015` means loading the book again, and the seed writes more rows | Measured on the dev site (task 8, Dec 3): the load took 4 min 33 s, against 5 min 18 s before, and the chunks' writes 91 s against 94 s |
| The follow-up project's create screen has no due date or assignee field | Jira is asked first; the dialog says which field is missing and the issue is created without it, with the date kept in Credenza |
| The agent words a potential driver as a cause | The prompt's evidence levels, and test-set cases that fail on "caused" or "because of" before a person confirms |

## Video storyboard

Under 5 minutes; aim for about 4:30. Recorded on the production install with the synthetic book.
Rewritten around the Credit Risk Manager (Pim, Dec 2), to be agreed with Pim before Phase 9:

| Time | Shot | What it proves |
| --- | --- | --- |
| 0:00–0:35 | The problem, narrated from a Credit Risk Manager's chair: a cohort is going bad, the evidence is spread across spreadsheets, Confluence and Jira, and regulators have warned for a decade that policy exceptions hide risk until it surfaces | A real problem for a real person |
| 0:35–1:05 | **Monitor**: the portfolio overview; the 2024 cohort is the top signal | One book behind every figure |
| 1:05–2:25 | **Investigate**, the centerpiece: Start investigation; the potential drivers (web, band C, income not verified) with their z-scores; the evidence: UL-v3's page and the committee decision that approved it, the 11 exception tickets, related work from Teamwork Graph; each item labelled Observed, Potential driver or Context | A deterministic engine plus Confluence, Jira and the graph, with no invented causality |
| 2:25–2:45 | What questions Credenza can answer, on one screen, each with where its answer comes from (Pim, Nov 30: the demo must include this scene) | What the app is for, at a glance |
| 2:45–3:25 | Ask Rovo the same question: it answers with the engine's figures, calls the segment a potential driver, proposes the follow-ups and saves its explanation, "Every number checked" | A Rovo agent that recommends and prepares, checked in code |
| 3:25–4:00 | **Act**: the manager confirms the finding with a reason, approves two follow-ups with an owner and a due date and rejects one; the Remediation section shows them in Jira, and one opened in Jira shows the Credenza panel with the investigation behind it | Human approval and ownership, and the work traced back to its evidence |
| 4:00–4:20 | **Govern**: the decision history, who decided what, when and on which evidence | Auditability |
| 4:20–4:30 | Close and end card | |

Rules for the video: no copyrighted music, no real lender, product or logo, synthetic data only,
readable text at 1080p, captions on.

## Submission checklist

- [ ] Installation link for judges, made with "Start sharing your app" from the production environment
- [ ] Setup instructions tested on a clean site (Phase 8, task 1)
- [ ] Demo video under 5 minutes, public on YouTube, showing every bonus prize feature claimed
- [ ] Category named (D3)
- [ ] Bonus prizes selected, each with a short write-up and where to see it: Best Agents, and Best apps
      with Teamwork Graph if Phase 4, task 4 is met
- [ ] Explanation of how Credenza meets the "Forge app plus an Atlassian product" requirement
- [ ] Text description of the features and functionality, in English
- [ ] Setup instructions covering every configuration step a judge must do (install, Confluence, the
      follow-up project, the synthetic book, the sample policy pages, Rovo)
- [ ] Video and materials free of third-party trademarks and copyrighted music
- [ ] Description and video clearly different from Qorren's
- [ ] Repository and docs true to what was built ([requirements-map.md](requirements-map.md) up to date)
- [ ] The app stays installed and working until judging ends on Feb 3, 2027; no breaking deploys before then
- [ ] Devpost form complete before Tue Dec 22, 12:00 PM Pacific (target Sun Dec 20)

## Open questions

| Question | Who | By |
| --- | --- | --- |
| D3 above | Pim | D3 by Phase 9 |
| D4 above | Pim | Before Phase 6, task 7 |
| ~~Which Teamwork Graph query returns the pages and issues linked to a policy page or a CRX ticket?~~ Curated queries, no registration: `confluencePageLinkedConfluencePages`, `confluencePageOwners`, `confluencePageContributors` and `jiraWorkItemHierarchy` (Dec 2; forge-setup.md) | Phase 4, task 4 | Sat Dec 12 |
| Does the developer console show Credenza's usage on its own, and is the free allowance per app or shared with Qorren? (forge-setup.md says shared; Forge's pricing page says each app has its own) | Phase 2, task 4 | Fri Dec 4 |
