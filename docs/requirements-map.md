# Requirements map

Every Codegeist 2026 rule, judging criterion and bonus prize that applies to Credenza, against what
is built. **Update a row when its status changes**, in the same PR as the change.

Source: the Codegeist 2026 Official Rules at
[codegeist2026.devpost.com](https://codegeist2026.devpost.com/rules), read on 2026-11-30. The rules
are the authority; this is a working summary.

| Status | Meaning |
| --- | --- |
| **Not started** | Planned, no work yet |
| **In progress** | Work started, not yet shown working on the dev site |
| **Implemented** | Works on the dev site (or, for submission items, done) |
| **Not planned** | Deliberately out of scope |

## Key dates (Pacific Time)

| Milestone | Date |
| --- | --- |
| Submissions open | Tue Oct 27, 2026, 9:00 AM |
| **Submission deadline** | **Tue Dec 22, 2026, 12:00 PM** (Wed Dec 23, 4:00 AM Manila). Target: Sun Dec 20 |
| Judging | Tue Jan 5, 1:00 PM, to Wed Feb 3, 2027, 5:00 PM |
| Winners announced | On or around Mon Feb 15, 2027 |

## Project requirements

| Requirement | Status | How Credenza meets it |
| --- | --- | --- |
| Built on Atlassian Forge | Implemented | Forge app `credenza`, registered with `forge create` on Nov 30, deployed to development and installed in Jira on the demo site; it shows under Jira > Apps ([forge-setup.md](forge-setup.md), Verified) |
| Integrates with at least one Atlassian product or capability | In progress | Deployed (3.0.0): a `jira:globalPage` and a `jira:adminPage` showing setup and the synthetic book, Forge SQL created by an install trigger and a jobs queue and loaded from the admin page, the Administer Jira check as the user, and Confluence as an optional product, installed on the demo site (Phase 2, tasks 4 and 6). Phase 3, task 5: the admin page's sample policy pages in Confluence and exception tickets in Jira, created as the admin who confirms (deployed, 4.2.0), and a finding's policy pages and exception tickets searched in Confluence and Jira as the viewer (deployed, 4.4.0). Task 6 (merged in PR #29, deployed as 4.5.0): the admin page's follow-up project, a Jira project and issue type checked with Jira as the admin. Task 7 (in review in PR #30, deployed as 4.6.0, checked on the dev site): a finding's follow-ups drafted in code, proposed, then approved or rejected by someone who can create issues in the follow-up project; only an approved one becomes a Jira issue, created as that user with an issue property (`jira:entityProperty`) so a retry finds it. Phase 4 (deployed as 4.7.0 to 5.3.0): the Credenza agent in Rovo and its actions, the finding page's Related work tab from Teamwork Graph, as the viewer, and the admin page's agent test set ([architecture.md](architecture.md)). Stretch goal 1 (Dec 14, deployed as 5.21.0, checked on the dev site): a `jira:issueContext` panel on each follow-up issue Credenza created, showing the investigation behind it, its saved figures and who approved it, drawn only where the `credenza-action` property is and read from Credenza's own row for the issue's key ([architecture.md](architecture.md), "The follow-up issue's panel") |
| Fits a category | In progress | Apps for Specialized Industries: its brief names finance. A credit-risk analyst finds the loans behind a worse cohort, the policy that explains it and the follow-up work |
| Installs in a judge's test environment through an installation link | Not started | Production deploy plus the sharing link; fresh-install test on a clean site |
| Runs consistently and works as shown in the video and description | In progress (the schema is created on install and upgrade, and by the first page opened if that failed; the book loads from the admin page; both done on the demo site on Nov 30) | Fresh-install test; schema and seed run on install; every screen has empty, loading and error states; no hard-coded demo paths ([REVIEW.md](../REVIEW.md), rules 5 and 6) |
| New project (or rebuilt in Forge after Oct 27) with a manifest and at least one Forge module | Implemented | Repo started Nov 22 and app registered Nov 30, after the submission period opened. The manifest has a `jira:globalPage` and a function |
| Authorized use of any third-party SDKs, APIs or data | Implemented | No third-party APIs. All loan data is synthetic: the schema follows the public Freddie Mac, Fannie Mae and Bondora layouts, but no row, value or fitted parameter from them is used, because their terms forbid passing the data on. Calibration, if done, uses Bondora only (CC BY 4.0, with its attribution) ([data-sources.md](data-sources.md)) |
| Not developed with financial or preferential support from Atlassian or Devpost | Implemented | Solo project, no funding |
| Several submissions by one entrant: "each Submission must be unique and substantially different" from the entrant's others, as the Sponsor and Devpost decide | In progress | Pim is also entering Qorren. The two are separate apps with their own app IDs and repos, for different users and problems (credit risk and manufacturing planning), with different data and engines. Keep the descriptions and videos clearly distinct |

## Submission requirements

| Requirement | Status | How Credenza meets it |
| --- | --- | --- |
| Demonstration video under 5 minutes | Not started | The one demo path from the fit assessment: notice the 2024 cohort's higher CDR, drill down to the segment, read the policy that changed, ask the agent, approve the follow-ups |
| Video shows the project working on the platform it was built for | Not started | Recorded on the production install in Jira, with Confluence and Rovo |
| Video public on YouTube, linked on the form | Not started | |
| No third-party trademarks, copyrighted music or other material without permission | Not started | No music or only licensed music; synthetic loans, fictional lender and policies; no logos or screens from other risk products or a past employer |
| Original work, solely owned | Implemented | Written for this project; all rights reserved, no licence granted ([LICENSE](../LICENSE)); no data or wording from a past employer. The rules allow open-source software used within its licence; the npm dependencies are the only open-source code |
| Installation link for judges | Not started | Developer console > Distribution > Sharing, from `production` |
| Instructions for every configuration step and integration | Not started | Setup: install, open Jira > Apps > Credenza, load the synthetic book, approve the Teamwork Graph scopes, and Rovo for the agent. Tested on a clean site |
| Text description of features and functionality | Not started | From [README.md](../README.md) and [architecture.md](architecture.md) |
| Explanation of how it meets the main technology requirement | Not started | Forge app with Jira, Confluence, Rovo and Teamwork Graph, each with where to see it |
| Category and bonus prizes selected, with a write-up per bonus prize | Not started | See below |
| All materials in English (or with English translations) | In progress | Docs, UI and video in English |

## Stage One (pass or fail)

| Criterion | Status | How Credenza meets it |
| --- | --- | --- |
| Reasonably fits the theme | In progress | It joins data, decisions and work: a risk signal, the policy and past tickets behind it, and approved follow-up work in Jira |
| Reasonably applies the required APIs and SDKs | In progress | Forge modules and Forge SQL; Jira and Confluence REST APIs as the user; `rovo:agent` and `action`; Forge KVS; Teamwork Graph's curated queries through `requestTeamworkGraph`, as the user (built, not yet deployed) |

## Stage Two (equally weighted; ties broken in this order)

| Criterion | What the rules ask | Status | How Credenza answers it |
| --- | --- | --- | --- |
| Technological Implementation | A genuine, working, non-trivial implementation when tested, not a shallow wrapper or a single hard-coded demo path | In progress (the core is built and tested in plain Node: 136 unit tests, and 35 on a real TiDB in CI for the schema, the seed's writes, and the page's reads (curves, drill-down and policy mix) on two seeds; the Forge app sets up Forge SQL and loads the book on the demo site, and its page charts the cohort curves and runs the drill-down from the database) | A loan-level data model in Forge SQL, a deterministic risk engine (CDR, observed PD12, NPL, EAD, recovery and LGD, roll rates), an exact rate and mix decomposition and a noise-aware drill-down that finds the planted story on its own, on several seeds. Any cohort or segment gives its own correct numbers. Access (D4, Phase 6 task 7): only people Jira lets browse the follow-up project, or Jira admins, open the page or get an answer from the agent, checked on the server in every resolver and action |
| Design | A complete, coherent product experience, not a technical proof of concept | In progress (the page's setup, loading and empty states, the portfolio overview with its emerging risk signals, the cohort curves, the drill-down, investigations, remediation and decision history, in six sections of Jira's sidebar grouped as Monitor, Investigate, Act and Govern, after Pim's design rules) | One investigation inside Jira, from the cohort curves to the drill-down, the evidence and the approved follow-ups, with the agent as a second way in to the same functions; empty and loading states; UI Kit only. Phase 6, task 5: the sidebar follows the risk manager's steps, with Act > Remediation listing every follow-up with its owner, due date, Jira's live status and Overdue. Task 6: Govern > Decision history, who decided what, when and why across investigations, read-only from the append-only log. Phase 7, task 9: Monitor > Portfolio overview, five figures against the period before, a trend, exposure by risk band and CDR by product and risk band, every figure opening the rows that add up to it. Stretch goal 1: the work traced back in Jira itself, a Credenza panel on each follow-up issue with the investigation, its figures as saved and who approved it, and one button to open it |
| Potential Impact | A credible, specific case for a real problem and audience, and a solution that addresses it as shown | In progress | A credit-risk analyst at a lender whose newest cohort defaults faster than the last: today a spreadsheet, a hunt through Confluence and a ticket written by hand ([README.md](../README.md)) |
| Innovation / Idea | Creative and novel; differs from existing concepts | In progress | Not an AI that explains a dashboard: the engine computes every figure, the agent joins it to the policy and the past decisions, and a person approves each follow-up |
| Presentation | The video shows it working end to end; the pitch says what, who and why; easy to follow | Not started | The one demo path, CDR explained in a sentence |

## Bonus prizes

A submission can win at most one Grand Prize (one first, second and third place per category) and one
bonus prize, but may enter several bonus prizes. Atlassian may move a project to another category or
bonus prize.

| Prize | Eligibility in the rules | Status | Credenza's plan |
| --- | --- | --- | --- |
| Best Agents (Rovo / assignable agents) | A Forge app with `rovo:agent`, `rovo:agentConnector`, or reusable `rovo:skill` and `rovo:action` modules other agents can call | In progress (Phase 4, tasks 1 and 2 done: the agent, its three read actions, and the follow-ups read and proposed (`CREATE`), deployed to development as 4.7.0 and tried in Rovo on Dec 2. Task 3 done: `save-explanation` (`CREATE`) and the checked Explanation tab, deployed as 4.8.0 and tried in Rovo on Dec 2. Tasks 4 and 5 done: `find-related-work`, and the ten-question agent test set on Credenza admin, scored against the agent's recorded calls; pass mark 9 of 10, passed 10 of 10 on the dev site on Dec 2 (5.3.0), after 6, 7 and 8 in runs 1 to 3. Phase 5, task 3: the agent names the four evidence levels, never says a potential driver caused anything and cannot decide an investigation; the test set is twelve questions with a pass mark of 11 of 12, not yet run on the dev site. Phase 6, task 6: `get-decision-history`, a read action over the decision log. Phase 7, task 10: `get-portfolio-overview`, the overview's figures and emerging risk signals, and two more cases: the test set is fourteen questions with a pass mark of 13 of 14) | **Core.** The Credenza agent and its actions: cohort curves, explain a CDR change (it saves the finding), policy context, the follow-up drafts, proposing them, and saving its explanation, whose every number the finding page checks against what the actions returned. Every number it quotes comes from an action, the follow-ups it proposes are the code's drafts word for word, and nothing is written to Jira until a person approves on the finding page ([architecture.md](architecture.md), "The agent") |
| Best apps with Teamwork Graph integration | Connects data into the graph and/or consumes data from the Teamwork Graph API | In progress (Phase 4, task 4 done Dec 2: deployed as 5.0.0, a major version for three graph scopes, and the Related work tab read the graph live on the dev site; nothing is linked to the sample pages and tickets yet beyond their owner and contributor) | **Core.** A finding's Related work tab and the agent's `find-related-work` read, as the user, through curated queries in one request: the pages linked from the finding's policy pages, the work items linked to its exception tickets and follow-up issues, and the policy pages' owners and contributors ([architecture.md](architecture.md), "Related work"). On the dev site the graph answers but links nothing yet beyond the pages' owner. Stretch: a `graph:connector` that sends aggregated findings, never loan-level data |
| Best app with Atlassian MCP | A Forge app exposing tools through the Atlassian MCP server with `rovo:mcp` (optionally with skill.md files) | Not planned | A judge would have to switch it on and connect their own client |
| Best Marketplace published app | Published to Marketplace or submitted for listing, with the link to the listing or its review ticket | Not planned | Forge's docs say a listed app can't also be shared through an installation link, which judging needs |

## Beyond the brief

Things judges did not ask for, built because they make Credenza trustworthy:

| Item | Status | Where |
| --- | --- | --- |
| Every figure from the engine or a SQL query, never from the language model | In progress (the engine and the agent's read actions are built: every figure an action returns is the engine's or a query's, written as the page writes it; and the agent's saved explanation is checked in code: the finding page marks any number in it no action returned (Phase 4, task 3, done and tried on the dev site)) | [CLAUDE.md](../CLAUDE.md), Decisions already made |
| A finding stores the inputs that produced it (cohorts, segment, metric, baseline, current) | Done: "Start investigation" stores the cohorts, cut-off, segment in order, metric, month on book and the engine's figures in `risk_finding`, once, and the finding page reads them back as saved (Phase 3, task 4) | [data-model.md](data-model.md) |
| A planted story the drill-down finds on its own, checked on several seeds | Built (core tests) | [README.md](../README.md), The demo story |
| Drill-down thresholds that stop false leads (share of change 0.25, lift 1.25, z-score 2) | Built (core) | [README.md](../README.md), The demo story |
| No protected attribute in the data model or as a drill-down dimension | Built (core) | [CLAUDE.md](../CLAUDE.md), Decisions already made |
| Synthetic data with the licensing reasons written down | Built | [data-sources.md](data-sources.md) |
| The schema tested on a real TiDB, the engine behind Forge SQL | Built (CI's integration job) | [forge-setup.md](forge-setup.md), Verified |
| Runs on Atlassian, with no egress | Implemented (the deploys are "eligible for the Runs on Atlassian program") | [architecture.md](architecture.md) |

## Gaps to close

In order of risk to the submission:

1. **Everything after the core is still to build**, in about three weeks: Forge SQL and the seed job,
   the investigation page, the agent and actions, the Jira follow-ups and Teamwork Graph.
2. **Fresh-install path** (schema, seed within Forge's limits, empty states) is the most likely thing
   to fail for a judge; test it on a clean site.
3. **Rovo and Teamwork Graph on a judge's site.** Free developer sites have no Rovo chat, so the
   whole flow must work in the Jira page; Teamwork Graph scopes need an org admin. The setup
   instructions must say so.
4. **Two submissions.** The rules allow several from one entrant if each is "substantially
   different", as the Sponsor decides; keep Credenza's and Qorren's descriptions and videos distinct.
5. **The video and submission text**, after the features are frozen.
