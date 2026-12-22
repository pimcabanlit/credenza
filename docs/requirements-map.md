# Requirements map

Every Codegeist 2026 rule, judging criterion and bonus prize that applies to Credenza, against what
is built. **Update a row when its status changes**, in the same PR as the change.

Source: the Codegeist 2026 Official Rules at
[codegeist2026.devpost.com](https://codegeist2026.devpost.com/rules), read on 2026-11-30. The rules
are the authority; this is a working summary. Statuses last checked on 2026-12-22, against the code on
`main`, the live installs, the saved Devpost form and the published video.

| Status | Meaning |
| --- | --- |
| **Not started** | Planned, no work yet |
| **In progress** | Work started, not finished or not yet checked |
| **Implemented** | Works on the demo site (or, for submission items, done) |
| **Not planned** | Deliberately out of scope |

## Key dates (Pacific Time)

| Milestone | Date |
| --- | --- |
| Submissions open | Tue Oct 27, 2026, 9:00 AM |
| **Submission deadline** | **Tue Dec 22, 2026, 12:00 PM** (Wed Dec 23, 4:00 AM Manila). Submitted Mon Dec 21; Devpost allows edits until the deadline |
| Judging | Tue Jan 5, 1:00 PM, to Wed Feb 3, 2027, 5:00 PM |
| Winners announced | On or around Mon Feb 15, 2027 |

## Project requirements

| Requirement | Status | How Credenza meets it |
| --- | --- | --- |
| Built on Atlassian Forge | Implemented | Forge app `credenza`, registered with `forge create` on Nov 30. Deployed to production on Dec 18 and installed in Jira and Confluence on the demo site ([forge-setup.md](forge-setup.md)) |
| Integrates with at least one Atlassian product or capability | Implemented | **Jira:** a page with sidebar sections (`jira:globalPage`), an admin page (`jira:adminPage`), a panel on each follow-up issue Credenza created (`jira:issueContext`), exception tickets searched and approved follow-ups created as the user. **Confluence:** policy pages and committee decisions searched as the user, and the sample pages an admin confirms. **Rovo:** the Credenza agent and its nine actions. **Teamwork Graph:** an investigation's related work, read as the user. **Forge:** Forge SQL, KVS and async events ([architecture.md](architecture.md)) |
| Fits a category | Implemented | Apps for Specialized Industries, selected on the form: its brief names finance. A credit risk manager finds the loans behind a worse cohort, the policy that explains it and the follow-up work |
| Installs in a judge's test environment through an installation link | In progress | The link is made (Developer console > Distribution > Sharing, from `production`), and it is on the form and in [README.md](../README.md). **Not tested yet:** an install from the link on a clean site. The only production install is on the demo site |
| Runs consistently and works as shown in the video and description | In progress | Works on the demo site. The production install on Dec 18 started with an empty database: it created its tables, loaded the 67,500 loans and showed the 2024 investigation with the same figures as development. **Not tested yet:** the judges' setup steps from start to finish on a clean site, the sample pages and tickets among them |
| New project (or rebuilt in Forge after Oct 27) with a manifest and at least one Forge module | Implemented | Repo started Nov 22 and app registered Nov 30, after the submission period opened. The modules are in [manifest.yml](../apps/credenza/manifest.yml) |
| Authorized use of any third-party SDKs, APIs or data | Implemented | No third-party APIs. All loan data is synthetic: the schema follows the public Freddie Mac, Fannie Mae and Bondora layouts, but no row, value or fitted parameter from them is used, because their terms forbid passing the data on. No calibration was done ([data-sources.md](data-sources.md)) |
| Not developed with financial or preferential support from Atlassian or Devpost | Implemented | Solo project, no funding |
| Several submissions by one entrant: "each Submission must be unique and substantially different" from the entrant's others, as the Sponsor and Devpost decide | Implemented | Pim also entered Qorren. The two are separate apps with their own app IDs, repos, descriptions and videos, for different users and problems (credit risk and manufacturing planning), with different data and engines. The Sponsor and Devpost decide |

## Submission requirements

| Requirement | Status | How Credenza meets it |
| --- | --- | --- |
| Demonstration video under 5 minutes | Implemented | [4:54 on YouTube](https://youtu.be/jBIu1WzO7FY). It follows one investigation: the 2024 cohort's higher CDR, the segment behind it, the policy and committee decision, the agent, the approved follow-ups and the decision history |
| Video shows the project working on the platform it was built for | Implemented | Recorded in Jira, Confluence and Rovo on the demo site's production install; the agent test set was recorded on the development install |
| Video public on YouTube, linked on the form | Implemented | Public, plays signed out, and is the video on the Devpost page (checked Dec 22) |
| No third-party trademarks, copyrighted music or other material without permission | Implemented | Synthetic loans, a fictional lender and its policies; no screens from other risk products or a past employer. The opening quotes the Basel Committee and the ECB, with their sources on screen. The sound under the opening is original |
| Original work, solely owned | Implemented | Written for this project; all rights reserved, no licence granted ([LICENSE](../LICENSE)); no data or wording from a past employer. The rules allow open-source software used within its licence; the npm dependencies are the only open-source code |
| Installation link for judges | Implemented | On the form, and the same link as in [README.md](../README.md). Its test on a clean site is the "Installs in a judge's test environment" row above |
| Instructions for every configuration step and integration | In progress | Eight steps on the form: install on Jira and connect Confluence, wait for setup, load the book, pick the follow-up project, add the sample content, then the investigation, the agent and the follow-ups. Also in [README.md](../README.md), Try it. **Not tested yet** on a clean site |
| Text description of features and functionality | Implemented | The project story on the Devpost page |
| Explanation of how it meets the main technology requirement | Implemented | On the form: Forge, Jira, Confluence, Rovo and Teamwork Graph, and what each one does |
| Category and bonus prizes selected, with a write-up per bonus prize | Implemented | Apps for Specialized Industries, with the reason. The form takes one bonus prize: Best Agents. It has no write-up field for it; the agent is in the technology explanation, the project story and the video |
| All materials in English (or with English translations) | Implemented | Docs, UI, video and form in English |

## Stage One (pass or fail)

| Criterion | Status | How Credenza meets it |
| --- | --- | --- |
| Reasonably fits the theme | Implemented | It joins data, decisions and work: a risk signal, the policy, past decisions and tickets behind it, and approved follow-up work in Jira |
| Reasonably applies the required APIs and SDKs | Implemented | Forge modules and Forge SQL; Jira and Confluence REST APIs as the user; `rovo:agent` and `action`; Forge KVS and async events; Teamwork Graph's curated queries through `requestTeamworkGraph`, as the user |

## Stage Two (equally weighted; ties broken in this order)

| Criterion | What the rules ask | Status | How Credenza answers it |
| --- | --- | --- | --- |
| Technological Implementation | A genuine, working, non-trivial implementation when tested, not a shallow wrapper or a single hard-coded demo path | Implemented | A loan-level data model in Forge SQL, a deterministic risk engine (CDR, observed PD12, NPL, EAD, recovery and LGD, roll rates), an exact rate and mix decomposition and a noise-aware drill-down that finds the planted story on its own, on several seeds. Any cohort or segment gives its own correct numbers. Only people Jira lets browse the follow-up project, or Jira admins, can open the page or get an answer from the agent, checked on the server in every resolver and action. CI on `main` (Dec 21): 631 unit tests, and 65 integration tests on a real TiDB |
| Design | A complete, coherent product experience, not a technical proof of concept | Implemented | One investigation inside Jira, from the first signal to a recorded decision, in six sections of Jira's sidebar grouped as Monitor, Investigate, Act and Govern, in UI Kit. The Portfolio overview's figures open the rows that add up to them, each card names its evidence level, Remediation shows each follow-up's owner, due date and Jira status, and a Credenza panel on each follow-up issue leads back to its investigation. The agent is a second way in to the same functions |
| Potential Impact | A credible, specific case for a real problem and audience, and a solution that addresses it as shown | Implemented | A credit risk manager at a lender whose newest cohort defaults faster than the last. Today that means reports, policy pages, committee minutes and exception tickets searched by hand; the video quotes the Basel Committee and the ECB on banks' risk data ([README.md](../README.md)) |
| Innovation / Idea | Creative and novel; differs from existing concepts | Implemented | Not an AI that explains a dashboard: the engine computes every figure, the agent joins it to the policy and the past decisions, code checks every number the agent saves, and a person approves each follow-up |
| Presentation | The video shows it working end to end; the pitch says what, who and why; easy to follow | Implemented | [The video](https://youtu.be/jBIu1WzO7FY) opens with CDR in plain words, then follows one investigation; the project story and [README.md](../README.md) tell the same one |

## Bonus prizes

A submission can win at most one Grand Prize (one first, second and third place per category) and one
bonus prize, but may enter several bonus prizes. Atlassian may move a project to another category or
bonus prize.

| Prize | Eligibility in the rules | Status | Credenza's plan |
| --- | --- | --- | --- |
| Best Agents (Rovo / assignable agents) | A Forge app with `rovo:agent`, `rovo:agentConnector`, or reusable `rovo:skill` and `rovo:action` modules other agents can call | Implemented, **entered** | The Credenza agent and nine actions: the portfolio overview, cohort curves, explain a CDR change (it saves the investigation), policy context, related work, the follow-ups read and proposed, saving its explanation, and the decision history. Every number in a saved explanation is checked in code against what the actions returned, the follow-ups it proposes are the code's drafts word for word, and nothing is written to Jira until a person approves. The 14-question test set passed 14 of 14 on the development install on Dec 3 (pass mark 13) ([architecture.md](architecture.md), "The agent") |
| Best apps with Teamwork Graph integration | Connects data into the graph and/or consumes data from the Teamwork Graph API | Built, not entered | The form takes one bonus prize, and Best Agents is the stronger one. An investigation's Related work section and the agent's `find-related-work` read the graph as the user: pages linked from the policy pages, work items linked to the tickets and follow-ups, and the policy pages' owners and contributors. On the demo site it shows the pages' owner and contributor, and nothing linked yet ([architecture.md](architecture.md), "Related work"). The `graph:connector` stretch goal was not built |
| Best app with Atlassian MCP | A Forge app exposing tools through the Atlassian MCP server with `rovo:mcp` (optionally with skill.md files) | Not planned | A judge would have to switch it on and connect their own client |
| Best Marketplace published app | Published to Marketplace or submitted for listing, with the link to the listing or its review ticket | Not planned | Forge's docs say a listed app can't also be shared through an installation link, which judging needs |

## Beyond the brief

Things judges did not ask for, built because they make Credenza trustworthy:

| Item | Status | Where |
| --- | --- | --- |
| Every figure from the engine or a SQL query, never from the language model | Implemented: every figure an action returns is the engine's or a query's, and the Explanation section marks any number in the agent's saved text that no action returned | [CLAUDE.md](../CLAUDE.md), Decisions already made |
| A finding stores the inputs that produced it (cohorts, segment, metric, baseline, current) | Implemented: saved once in `risk_finding`, and read back as saved | [data-model.md](data-model.md) |
| A planted story the drill-down finds on its own, checked on several seeds | Implemented (core tests) | [README.md](../README.md), The data |
| Drill-down thresholds that stop false leads (share of change 0.25, lift 1.25, z-score 2) | Implemented (core) | [README.md](../README.md), The investigation |
| Every decision recorded: who, when, why and on which evidence | Implemented: an append-only `decision_event` log, and a test that fails if any code updates or deletes a row | [data-model.md](data-model.md) |
| No protected attribute in the data model or as a drill-down dimension | Implemented (core) | [CLAUDE.md](../CLAUDE.md), Decisions already made |
| Synthetic data with the licensing reasons written down | Implemented | [data-sources.md](data-sources.md) |
| The schema tested on a real TiDB, the engine behind Forge SQL | Implemented (CI's integration job) | [forge-setup.md](forge-setup.md), Verified |
| Runs on Atlassian, with no egress | Implemented (the deploys are "eligible for the Runs on Atlassian program") | [architecture.md](architecture.md) |

## Gaps to close

In order of risk to the submission:

1. **Fresh install from the link.** Nobody has installed Credenza from the judges' link on a clean site
   and followed the setup steps yet. It is the most likely thing to fail for a judge. A fix that
   changes the form has to be saved before the deadline.
2. **Judging runs to Feb 3, 2027.** The production install and the link must keep working until then,
   with no breaking deploys.
3. **Rovo and Teamwork Graph on a judge's site.** A site without Rovo can't show the agent; the
   investigation still works in the Jira page, and the setup steps say Rovo must be on for the agent.
   The graph can be unavailable for a while (it was on Dec 18), and the section then says so.
