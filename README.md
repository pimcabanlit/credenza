# Credenza

**When a group of loans starts defaulting faster than the one before it, which loans are driving it, and why?**

Credenza answers that question inside Jira. It finds the loans behind the rise, pulls the lending
policy pages, credit committee decisions and exception tickets that explain it from Confluence and
Jira, and proposes follow-up work that a person approves before anything is created. Every figure
comes from code, every follow-up has an owner, and every decision is recorded.

**[Install in Jira](https://developer.atlassian.com/console/install/ed117224-50ac-4f22-8886-b8d41091d33f?signature=AYABeHLuNDkknPqNHmo98Fu%2BNfsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucByZzfVs0pxRzHMLiaLnUG5QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDENHCd%2By1OIfliWjfgIBEIA7sX7EZrGOl%2BturzbMxykl2Ku%2Fz8GNo8%2BUXCKoNkzAXAC%2BhjmYEtBaxUa6FchM7cAHUjaPptATk5AAafgAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFg23A8a%2F6KR1zu9nd2SThLAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMLBArhP60KC%2BIcEo9AgEQgDtS0QtHWpp23ZT5jcin03zf72C8O6n2YJt1SHtt%2BzGMiATEqpLqfCTsv1v8ZCfuCmoQraQR0rpCU2XbngAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXRV4p6gecmj6ngkHjDZz6sAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzvrQZopfGd%2BDuxAAACARCAOxfGFxybrQI2zog4FtxZMGqD9rU%2BKTZxOVZnxj8KzYhxYc6qde8VtNcsij9AG0zv2%2Fsuf1LNI0l%2FubgcAgAAAAAMAAAQAAAAAAAAAAAAAAAAAK5LT7sjvXX1bPbj%2FV9mDw7%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIa7wvCVv2Pdb%2BdsQ70JaIOBgCFNgNEVwNB%2BnNpmOyHQ6OmYiZd58G%2BQYKSHTekArxI8LuhI3eCyh%2F6bbCJieGaWGA%3D&product=jira&product=confluence)** ·
**[Demo video (4:54)](https://youtu.be/jBIu1WzO7FY)** ·
[Architecture](docs/architecture.md) ·
[Data model](docs/data-model.md) ·
[Data sources](docs/data-sources.md) ·
[Requirements map](docs/requirements-map.md)

[![CI](https://github.com/pimcabanlit/credenza/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/pimcabanlit/credenza/actions/workflows/ci.yml)
[![Atlassian Forge: Jira and Confluence](https://img.shields.io/badge/Atlassian%20Forge-Jira%20%2B%20Confluence-0052CC?logo=atlassian&logoColor=white)](#how-atlassian-is-used)
[![Runs on Atlassian: no egress](https://img.shields.io/badge/Runs%20on%20Atlassian-no%20egress-1868DB)](#how-atlassian-is-used)
[![Rovo agent: 14 of 14 test questions](https://img.shields.io/badge/Rovo%20agent-14%20of%2014%20test%20questions-6554C0)](#how-the-agent-stays-honest)
[![data: synthetic](https://img.shields.io/badge/data-synthetic-5E6C84)](docs/data-sources.md)
[![Codegeist 2026: Apps for Specialized Industries](https://img.shields.io/badge/Codegeist%202026-Apps%20for%20Specialized%20Industries-172B4D)](https://codegeist2026.devpost.com)

An entry in **Atlassian Codegeist 2026**, Apps for Specialized Industries, also entered for the Best
Agents bonus prize. Built from scratch during the hackathon: the repo started on Nov 22, 2026 and the
app was registered on Nov 30. All data is synthetic.

![The Portfolio overview: five headline figures and the emerging risk signals](docs/screenshots/portfolio-overview.jpg)

*The Portfolio overview on the demo site. The top signal: 2024's loans are defaulting faster than 2023's.*

## Try it

Install it from the link above on a site where you are an admin. You need Jira, Confluence, at least
one Jira project and one Confluence space, and Rovo turned on for the agent. Then:

1. **Install** Credenza: click Get app, choose the site and tick Confluence as well as Jira. It creates
   its tables by itself in about a minute.
2. **Open Jira settings > Marketplace apps > Credenza admin** and wait until Setup says "Credenza is
   set up".
3. **Load the synthetic book.** 67,500 synthetic loans load in about 5 minutes, with progress shown.
4. **Pick the follow-up project:** the Jira project and issue type where approved follow-ups go.
5. **Create the sample content:** pick a Confluence space and a Jira project, then confirm. This makes 4
   policy and committee decision pages and 339 exception tickets, so an investigation has evidence to
   find. Keep the page open for the 3 minutes it takes.
6. **Open Apps > Credenza** and follow the investigation below.

Anyone who opens Credenza needs Browse projects in the follow-up project, or Jira admin.

| Where | What it does |
| --- | --- |
| **Monitor > Portfolio overview** | Five headline figures with the period before, and the emerging risk signals. Each signal is a rule in code, and "Show the rows" opens the numbers behind any figure |
| **Investigate > Cohort curves** | Default rates by months on book, so cohorts are compared at the same age |
| **Investigate > Potential drivers** | Breaks a rise down step by step into the segments driving it |
| **Investigate > Investigations** | Each investigation as a workspace: its analysis, the policies, exception tickets, past decisions and related work behind it, the agent's explanation, the follow-ups and the activity |
| **Act > Remediation** | Every follow-up issue with Jira's status, owner and due date, done and overdue |
| **Govern > Decision history** | Who decided what, when, and on which evidence, across every investigation |
| **A follow-up issue in Jira** | A Credenza panel that leads back to the investigation behind it |

## The investigation

**Notice.** On the demo book, 2024's loans default at **7.88%** after 12 months on book, against
**6.21%** for 2023. The Portfolio overview flags it as its top signal.

**Locate.** *Find potential drivers* splits the rise between segments, one step at a time, and splits
each step into a rate effect (the segment got worse) and a mix effect (there is more of it). It only
steps into a segment that explains at least a quarter of the remaining change, more than its size
alone would, and beyond noise:

| Step | Segment | 2023 | 2024 | Explains |
| --- | --- | --- | --- | --- |
| 1 | Channel: Web | 6.22% | 9.18% | 80% of the rise |
| 2 | Risk band: C | 5.99% | 14.81% | 87% of what's left |
| 3 | Income: Not verified | 18.17% | 27.75% | 46% of what's left |

![Potential drivers: the rise narrowed to web loans, risk band C, income not verified](docs/screenshots/potential-drivers.jpg)

**Explain.** The investigation finds the lending policy versions those loans were approved under: 617
of the segment's 2024 loans came under UL-v3, which raised the debt-to-income cap and accepted stated
income. It opens UL-v3's page and the credit committee's decision in Confluence, the 11 exception
tickets for those loans in Jira, and, through Teamwork Graph, who owns those pages and what is linked to
them.

Every card carries an evidence level: *Observed*, *Potential driver*, *Context* or *Confirmed
finding*. A drill-down shows where a problem is, not why, so Credenza never says "caused". A person
confirms a finding, with a written reason.

**Act.** The Credenza agent in Rovo drafts follow-ups, such as reviewing UL-v3's cap for risk band C.
Nothing reaches Jira until a person approves a draft with an owner and a due date. Credenza then
creates the issue as that person.

![Approving a follow-up with an owner and a due date](docs/screenshots/approve-follow-up.jpg)

**Govern.** Every change to an investigation or a follow-up is a row in an append-only decision log.
Nobody can edit or delete it, and a test fails if any code tries to.

## For judges

Each judging criterion, what Credenza does for it, and where to check it.

| Criterion | What Credenza does | Where to check |
| --- | --- | --- |
| **Technological implementation** | A risk engine in plain TypeScript computes every figure, and the page, the agent's actions and the tests call the same functions. Forge SQL holds the book, the investigations and the decision log, loaded by an async event queue one cohort quarter at a time. The drill-down from Forge SQL matches the engine figure for figure, in about 1.2 seconds. Over 600 Vitest tests, plus integration tests on a real TiDB (the database behind Forge SQL), run in CI on every pull request | [How it's built](#how-its-built), [the CI runs](https://github.com/pimcabanlit/credenza/actions) |
| **Design** | One investigation from the first signal to a recorded decision, in six sections of Jira's sidebar grouped as Monitor, Investigate, Act and Govern, built with UI Kit. Every figure opens the rows behind it, every card names its evidence level, and every screen has its loading, empty and error states | [The investigation](#the-investigation), the demo video |
| **Potential impact** | Explaining why a cohort defaults faster today means reports, policy pages, committee minutes and exception tickets, searched by hand in different systems. Many risk teams already keep their policies in Confluence and their work in Jira, so Credenza brings the investigation to where that evidence lives, and leaves the decision to a person | [docs/architecture.md](docs/architecture.md) |
| **Innovation** | Not an AI that explains a dashboard. Code computes every figure, the agent joins the figures to the policies and past decisions, a check in code matches every number the agent writes to one its actions returned, and a person approves each follow-up | [How the agent stays honest](#how-the-agent-stays-honest) |
| **Presentation** | The demo follows one investigation end to end on the production install | [Demo video (4:54)](https://youtu.be/jBIu1WzO7FY) |
| **Best Agents** (bonus) | A `rovo:agent` with 9 actions that read the investigation and propose follow-ups, each call recorded as a step. A 14-question test set scores its answers against its own recorded calls | [The agent's actions](#the-agent-in-rovo) |

## How Atlassian is used

Credenza is a Forge app that runs entirely on Atlassian, with no external server and no egress.

| Module or API | What Credenza uses it for |
| --- | --- |
| `jira:globalPage` with sidebar sections | The analyst's page under Apps > Credenza, in UI Kit |
| `jira:adminPage` | Setup, loading the synthetic book, the follow-up project, the sample content and the agent test set |
| `jira:issueContext` and `jira:entityProperty` | The Credenza panel on each follow-up issue, shown only on issues Credenza created |
| `sql` (Forge SQL) | The loans, cohort totals, investigations, follow-ups, agent steps and the decision log |
| `trigger` and `consumer` (async events) | Creating the tables on install and upgrade, and loading the book one cohort quarter at a time |
| Forge storage (KVS) | Setup state and settings |
| `rovo:agent` and 9 `action` modules | The Credenza agent in Rovo |
| Jira REST API, as the user | Exception tickets, follow-up issues, permissions, and each issue's status for Remediation |
| Confluence REST API, as the user | Policy pages and credit committee decision pages, found with CQL |
| Teamwork Graph API, as the user | Who owns a policy page, and what is linked to the pages and tickets |

Credenza reads Jira and Confluence as the signed-in person, so it only sees what they can see.

## The agent in Rovo

| Action | What it does |
| --- | --- |
| `get-portfolio-overview` | The five headline figures and the emerging risk signals |
| `get-cohort-curves` | Two cohorts' default rates by months on book |
| `explain-cdr-change` | The drill-down, saved as an investigation |
| `find-policy-context` | The policy versions, pages, committee decisions and exception tickets behind it |
| `find-related-work` | What Teamwork Graph links to those pages and tickets |
| `get-follow-ups` | The investigation's follow-ups and their status |
| `propose-follow-ups` | Drafts follow-ups, saved as proposed. Nothing is created in Jira |
| `save-explanation` | Saves the agent's explanation, checked number by number |
| `get-decision-history` | Who decided what, and when |

### How the agent stays honest

- **Every number comes from an action.** The agent writes the words. When it saves an explanation,
  Credenza matches each number in it to one its actions returned in that conversation, and the
  Explanation tab shows "Every number checked" or marks the ones that don't match.
- **Nothing is written to Jira without a person.** The agent can only propose. A person approves each
  follow-up on the investigation's page.
- **The test set: 14 of 14.** Fourteen questions, each with the actions, figures and words its answer
  needs, held to the engine by the tests. Each answer is scored against the agent's own recorded calls
  for that question, on the admin page.

## The data

All data is synthetic. A seeded generator books 1,500 loans a month from January 2022 to September
2025, 67,500 loans, and runs each one month by month. One thing changes along the way: policy UL-v3,
from April 2024, raised the debt-to-income cap for risk band C web loans and accepted stated income. No
default rate is hard-coded for those loans; their extra risk comes from the same mechanism every loan
follows. The tests check that the drill-down finds the same path on other seeds, so the story is not
an accident of one random draw.

The structure follows public loan-level datasets (Freddie Mac, Fannie Mae, Bondora) and the EU
template for consumer loans, but no row, value or statistic from any of them is used
([docs/data-sources.md](docs/data-sources.md)). No protected attribute, such as age or sex, is in the
data model, and none can become a drill-down dimension.

## Run it yourself

The engine and the tests run in plain Node, with no Atlassian account. Needs Node 24 (the Forge
runtime is `nodejs24.x`).

```sh
git clone https://github.com/pimcabanlit/credenza.git
cd credenza
npm ci
npm run check       # lint, type check and every test
npm run summary     # generate the book and print the overview, the signals and the 2024 investigation
```

To run the integration tests on a local TiDB:

```sh
docker run -d --name tidb -p 4000:4000 pingcap/tidb:v8.5.0
CREDENZA_TIDB_URL=mysql://root@127.0.0.1:4000 npm test
```

Deploying the app needs the Forge CLI and your own Atlassian developer account:
[docs/forge-setup.md](docs/forge-setup.md).

## How it's built

- **Stack:** TypeScript (strict) on Node 24. Forge with UI Kit, Forge SQL, Forge storage, async events
  and Rovo. Vitest, ESLint, and GitHub Actions for CI.
- **Where things are:**
  - [`packages/core`](packages/core): `@credenza/core`, the risk engine. The generator, the metrics
    (CDR, PD, NPL, recovery and roll rates), the drill-down, the signals, the SQL statements, the
    number check and the agent test set. No Forge imports, no clock, no randomness but the seeded one.
  - [`apps/credenza`](apps/credenza): the Forge app. The manifest, the resolvers, the UI Kit pages and
    the agent's actions and prompt.
  - [`docs/`](docs): the architecture, data model, data sources, build plan, Forge setup and
    requirements map, written before the code they describe.
- **Forge SQL's limits, worked with:** no foreign keys or transactions, and 5 seconds a query. Every
  statement is safe on its own, curves read precomputed cohort totals, and approvals and issue creation
  use conditional updates, so two people clicking at once still make exactly one Jira issue.

## Privacy

Credenza stores Atlassian account IDs with the investigations, follow-ups and decision log, so the log
can show who did what. It stores no names, email addresses or passwords, and everything stays in the
app's own Forge storage on Atlassian. See the
[privacy policy](https://pim-cabanlit.vercel.app/credenza/privacy).

## Licence

All rights reserved. The code may be viewed and evaluated, including by the Codegeist 2026 judges, but
not used or copied without permission. See [LICENSE](LICENSE).

## For contributors and coding agents

Start with [`CLAUDE.md`](CLAUDE.md) (rules and decisions) and
[`docs/forge-setup.md`](docs/forge-setup.md) (accounts and tools). Never commit a key or anything from
`.forge/`.
