# Forge setup

The log of Credenza's Atlassian and Forge setup: what exists, how to set it up again, what was
checked, what went wrong and how it was fixed, and what is still to do. **No secrets here:** tokens
and emails are placeholders, and real values live only in environment variables outside the repo.
Dates are Manila time (UTC+8), where Pim works.

New to Atlassian? Three terms used throughout:

- **Forge** is Atlassian's platform for apps that run inside Jira and Confluence. Atlassian hosts the
  code, the database and the logs ("Runs on Atlassian"), so there is no server of our own.
- **A site** (for example `one-atlas-cfcv.atlassian.net`) is one Atlassian cloud account with its own
  Jira and Confluence. An app is *installed* on a site.
- **An environment** is one copy of the deployed app: `development`, `staging` or `production`. Each
  install uses one environment, and each environment has its own data.

## Current state (2026-12-22)

| Item | Value |
| --- | --- |
| Developer Space | **Qorren**, the space Pim's other Codegeist app already uses, picked at `forge create`. A space can hold several apps, and they don't share data. They do share the space's free usage allowance and its billing |
| Site | `one-atlas-cfcv.atlassian.net`, the Forge demo site Qorren also uses: Jira, Confluence and Rovo with sample data, free, expires Feb 13, 2027 (after judging ends Feb 3). Credenza's production environment is installed in its Jira and Confluence. `qorren-dev.atlassian.net`, a free developer site without Rovo, had the fresh-install test on Dec 22 and still has that install |
| App | `credenza`, registered with `forge create` on Nov 30 from the Jira > UI Kit > `global-full-page` template, in `apps/credenza`. The App ID is in `apps/credenza/manifest.yml`. `forge create` made three environments: development, staging and production |
| Manifest | `apps/credenza/manifest.yml`: the global page with its sidebar sections, the admin page, the follow-up issue's panel and its entity property, `sql`, the install and upgrade trigger, the `credenza-jobs` consumer, and the Rovo agent with nine actions. Jira required, Confluence optional. Nine scopes, each with its reason beside it; no egress. A new scope is a major version: `forge deploy --approve MAJOR_VERSION_RULE`, then `forge install --upgrade` (lesson 12). Code in strict TypeScript, UI Kit only |
| Forge terms | Accepted by Pim at the `forge create` prompt on Nov 30. They include agreeing to be billed for usage beyond the free allowance, for the whole Developer Space |
| Deployed | Production: last deployed on Dec 22 (version 2.1.0; 2.0.0 on Dec 18) and installed on one-atlas-cfcv and qorren-dev in Jira and Confluence, both up to date (`forge install list`, Dec 22). Development: last deployed on Dec 14, and uninstalled from the site by Pim on Dec 18, so the video shows one Credenza. Staging: only what `forge create` made |
| Runtime in the manifest | `nodejs24.x`, 256 MB, arm64 (from the template) |
| Forge CLI | 16.0.0 on Pim's PC, installed with `--ignore-scripts` (lesson 1). 15.1.0 in cloud sessions, installed by the environment's setup script |
| Node.js | 24 in the repo (`.nvmrc`, and `engines` in both `package.json` files), matching the `nodejs24.x` runtime. Pim's PC has 24.22.3 with npm 11 (lesson 3). Cloud sessions have 22.23.5 with npm 10, so `npm ci` there prints an `EBADENGINE` warning, which is harmless (lesson 6) |
| CLI sign-in | `FORGE_EMAIL` and `FORGE_API_TOKEN` environment variables. On Pim's PC they are set by hand in each PowerShell window, because `forge login` can't save them (lesson 2). Cloud sessions get them from the environment's settings |
| CLI analytics | Off: Pim answered No at the first prompt; the cloud setup script turns them off |
| Forge AI plugin | `forge-skills@atlassian-forge-skills`, enabled in `.claude/settings.json` |
| Design System MCP | `ads-mcp`, declared again in `.mcp.json` as an http server |
| Rovo MCP (live site access) | Not committed; added per machine by hand |
| Desktop | Repo cloned to `%USERPROFILE%\code\credenza` on Pim's Windows on ARM PC |
| CI | `.github/workflows/ci.yml`: lint, type check and tests for every workspace, and the integration tests against a TiDB v8.5.0 service container. No secrets, never deploys |
| Cost so far | Not checked yet for Credenza (follow-ups) |

## Network access (cloud sessions)

What a cloud session has needed so far:

| Host | Why |
| --- | --- |
| `*.atlassian.com` | Forge CLI (`forge whoami` and `forge lint` work from a cloud session), developer console, Forge and Design System MCP servers |
| `registry.npmjs.org` | Installing the Forge CLI and the repo's dependencies |
| `mirror.gcr.io` | The TiDB image for running the integration tests in a session, because Docker Hub rate-limits the sessions (lesson 10) |

Deploys run on Pim's PC so far. Deploying from a cloud session would also need
`forge-node-runtime.prod-east.frontend.public.atl-paas.net` and `NODE_USE_ENV_PROXY=1` (see Qorren's
`docs/forge-setup.md`, lesson 15).

## Set it up again

### 1. Atlassian account, site and Developer Space

1. Credenza uses Pim's existing Developer Space (**Qorren**) and demo site. For a new setup, create a
   Developer Space in the [developer console](https://developer.atlassian.com/console); apps belong to
   one.
2. Use a site with Rovo for the agent: `forge site provision` gives a free demo site with Jira,
   Confluence and Rovo for 90 days. A free developer site from
   [go.atlassian.com/cloud-dev](https://go.atlassian.com/cloud-dev) has no Rovo chat. Never use a site
   that other people work in.

### 2. API token for the Forge CLI

1. At [id.atlassian.com/manage-profile/security/api-tokens](https://id.atlassian.com/manage-profile/security/api-tokens),
   signed in as the account that owns the site, choose **Create API token**. Give it an expiry after
   judging ends (Feb 3, 2027). One token covers both of Pim's apps, because the sign-in is per
   account, not per app.
2. Copy it at once; Atlassian shows it only once. Type it only into a terminal prompt: never into the
   repo, a `.env` file that is committed, or a chat.

### 3. Node.js and the Forge CLI

**Windows on ARM (Pim's PC).** Each step was needed; the lessons say why.

1. Install Node.js 24.22.1 or later (24.22.3 on Pim's PC) from
   [nodejs.org/en/download](https://nodejs.org/en/download): choose v24, the **ARM64** architecture and
   the **Windows Installer (.msi)**. It brings npm 11. Then open a new PowerShell window.
2. Install the CLI without its setup scripts (lesson 1):

   ```
   npm install -g @forge/cli@latest --ignore-scripts
   forge --version
   ```

3. Sign in for this window (lesson 2). The first line asks for the token with the input hidden, so it
   stays out of the command history. Run these again in every new window:

   ```
   $s = Read-Host "Forge API token" -AsSecureString
   $env:FORGE_API_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
   $env:FORGE_EMAIL = "<your Atlassian account email>"
   forge whoami
   ```

4. On the first Forge command, the CLI asks whether to share usage analytics. Either answer works;
   Pim chose No.

**macOS, Linux or a cloud session.**

```
nvm use                                    # Node 24, from .nvmrc
npm install -g @forge/cli
forge settings set usage-analytics false   # before any non-interactive run, or the CLI stops to ask
forge whoami                               # needs FORGE_EMAIL and FORGE_API_TOKEN set
```

In a cloud session, the environment's setup script installs the CLI and sets the analytics, and the
environment's settings hold the two variables.

### 4. Forge AI plugin and MCP servers

The repo enables the plugin in `.claude/settings.json`. Claude Code asks once per machine to install
it and to approve the project's MCP servers; check with `/mcp`.

- **Desktop or laptop:** `/plugin install forge-skills@atlassian-forge-skills` if it is not offered.
- **Rovo MCP** (reads and writes the live site, needs a browser sign-in, so laptop only):
  `claude mcp add --transport http atlassian https://mcp.atlassian.com/v2/mcp`.

### 5. The repo

```
git clone https://github.com/pimcabanlit/credenza
cd credenza
npm ci              # every workspace; the app's dependencies install at the root
npm run check       # lint, type check and tests
```

A copy made before PR #4 still has the template's own install in the app folder. Delete it once
before `npm ci` (lesson 7):

```
Remove-Item -Recurse -Force apps\credenza\node_modules, apps\credenza\package-lock.json -ErrorAction SilentlyContinue
```

### 6. The app (already done; for a new app only)

From an `apps` folder at the repository root, run `forge create`, pick the Developer Space, name the
app `credenza`, and choose Jira > UI Kit > `global-full-page`. The terms prompt accepts the Atlassian
Developer Terms on the account's behalf, so it needs Pim's yes. Then replace the template's
`global:fullPage` with `jira:globalPage` (lesson 4).

### 7. Deploy and install (each needs Pim's go-ahead)

```
cd apps\credenza
forge lint
forge deploy -e development
forge install -e development --site one-atlas-cfcv.atlassian.net --product jira
```

A deploy that adds a scope (the first data deploy adds `storage:app` and `read:jira-work`) is a major
version. Upgrade each install, which grants the new scopes as the site admin, and connect Confluence
to the same installation (the same Forge SQL database), since the manifest lists it as optional:

```
forge install --upgrade -e development --site one-atlas-cfcv.atlassian.net --product jira
forge install -e development --site one-atlas-cfcv.atlassian.net --product confluence
```

Such a deploy stops at `forge lint`'s approval "This deployment triggers a major version upgrade …
MAJOR_VERSION_RULE" (lesson 12). Pim's go-ahead for the deploy covers acknowledging it:
`forge deploy -e development --approve MAJOR_VERSION_RULE`.

The upgrade fires `avi:forge:upgraded:app`, which queues the schema migration. A later minor version
that adds a migration gets no such event, so the first page opened queues it (the admin page also
has "Run setup again"). Setup is done when the admin page says "Credenza is set up" with 9 of 9
tables; `forge logs -e development` shows the consumer's "Schema migration finished" lines. From a
cloud session the deploy also needs `NODE_USE_ENV_PROXY=1`, so the CLI's upload goes through the
session's proxy.

Run `npm ci` at the root first: the deploy bundles the app from the root `node_modules`. The install
warns "You are about to install a development app to a production site", because the demo site is a
paid-tier site (lesson 5). After the install, Credenza appears under Jira > Apps > Your apps with a
Dev badge. A later deploy that adds no scope is a minor version and updates the install by itself;
one that adds a scope is a major version and needs `forge install --upgrade` on each site.

### 8. Production and the judges' link (before submitting)

1. `forge deploy -e production`, then install on a second, clean site and follow the setup
   instructions written for judges.
2. Developer console > the app > **Distribution** > **Sharing**: turn on sharing to get the
   installation link (not "Sharing within organization", which judges can't use). Whoever installs
   from it must be a site admin.

## Verified

| Date | Check | Result |
| --- | --- | --- |
| 2026-11-22 | `npm test` on the core (`packages/core`) | 51 tests pass, including the planted story on three seeds |
| 2026-11-30 | `npm install -g @forge/cli` on Pim's Windows on ARM PC | Failed in `cloudflared`'s install script: "Unsupported architecture: arm64" (lesson 1) |
| 2026-11-30 | The same with `--ignore-scripts` | Installed, version 14.2.0 |
| 2026-11-30 | `forge login` | Could not save the credentials (lesson 2). With the two environment variables set in PowerShell, `forge whoami` showed Pim's account |
| 2026-11-30 | `npm install -g @forge/cli@latest --ignore-scripts` on Node 24.22.0 | Installed 16.0.0, but every command stopped: it requires Node `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1` (lesson 3). After installing Node 24.22.3 (ARM64), `forge --version` printed 16.0.0 |
| 2026-11-30 | `forge create` (Jira > UI Kit > `global-full-page`, Developer Space Qorren) | App registered with three environments; Pim committed the files to `apps/credenza` |
| 2026-11-30 | `forge deploy -e development` | `forge lint` no issues; version 2.0.0, "eligible for the Runs on Atlassian program" |
| 2026-11-30 | `forge install -e development` on one-atlas-cfcv (Jira) | Installed after the production-site warning (lesson 5). `forge install list`: development, Jira, "Up-to-date" |
| 2026-11-30 | The `global:fullPage` page in Jira, by Pim | Not under Apps nor in the app switcher; opened only from a direct `/apps/full-page/<installation id>/hello-world` link, where it showed "Hello world!" and "Hello, world!" (lesson 4) |
| 2026-11-30 | PR #1 (`jira:globalPage`): `forge lint`, `forge deploy -e development` | No issues; version 2.1.0, a minor version. Credenza appeared under Jira > Apps > Your apps with the Dev badge |
| 2026-11-30 | PR #4 (strict TypeScript, root workspaces) on Pim's PC: `npm ci`, `npm run check`, `forge lint`, `forge deploy -e development` | All green; `forge lint` no issues (after signing in again in a new window); version 2.2.0, a minor version. Jira > Apps > Credenza showed "Hello world!" and "Hello, world!", so Forge bundles the app from hoisted workspace dependencies |
| 2026-11-30 | CI on PR #5 | Both jobs green; the TiDB job created the six tables of the schema and dropped them |
| 2026-11-30 | The integration tests against a local TiDB v8.5.0 in a cloud session (`CREDENZA_TIDB_URL=... npm test`) | 5 tests pass |
| 2026-11-30 | `forge whoami` and `forge lint` in a cloud session (CLI 15.1.0) | Signed in; no issues |
| 2026-11-30 | Storage of the first design: the full default book (67,500 loans) loaded into a local TiDB v8.5.0 in a cloud session, 400 rows per `INSERT`, then `ANALYZE TABLE` and `information_schema.tables` | Origination 67,500 rows (7.2 MiB with indexes), monthly performance 917,103 (113.7 MiB), events 162,553 (13.6 MiB): **134.5 MiB**, before the aggregates, over a development install's 128 MiB. 2,869 statements, 37 s of insert time |
| 2026-11-30 | The same for the smaller tables (Phase 2, task 2), measured the same way | `loan_origination` 67,500 rows (4.25 + 1.29 MiB of indexes), `loan_outcome` 67,500 (3.73 + 1.80), `cohort_default_agg` 1,583 (0.14), `roll_rate_agg` 1,014 (0.09), `portfolio_month_agg` 360 (0.03): **11.3 MiB** in all, about 9% of a development install. 346 statements, 5.8 s of insert time. TiDB's estimate from row sizes, not a disk measurement; the developer console gives Forge's own figure after the first load |
| 2026-11-30 | The drill-down from the database on that book (`test/integration/drilldown.test.ts`) | The same path and figures as the in-memory engine for 2024 against 2023 and 2023 against 2022. Each grouped query took 50 to 200 ms run alone; the 44 queries of one drill-down took about 7 s of query time together, against Forge SQL's 62.5 s a minute |
| 2026-11-30 | Memory to generate one cohort quarter and build its rows (`node --expose-gc`, `process.memoryUsage()`) | 4,500 loans and up to 81,000 monthly rows: about 35 to 60 MiB of heap, against the function's 256 MB |
| 2026-11-30 | The first data deploy (PRs #12 to #14) from a cloud session, CLI 15.1.0: `forge deploy -e development --approve MAJOR_VERSION_RULE`, `forge install --upgrade` (Jira), `forge install` (Confluence) on one-atlas-cfcv | Version 3.0.0. The upgrade granted `storage:app` and `read:jira-work`; `forge install list` shows one installation, version 3, connected to Jira (required) and Confluence. The upgrade event queued the migration, which applied all 9 in about 7 s (05:34:34 to 05:34:41 UTC); the Confluence install fired the install event, and that run applied nothing. The admin page said "Credenza is set up", 9 of 9 tables |
| 2026-11-30 | "Load the synthetic book" on the admin page, by Pim | Done in 5 min 18 s (05:39:50 to 05:45:08 UTC): 15 chunks, none retried or failed, one at a time. Each chunk wrote in 3.6 to 9.0 s (94 s in all, against about 0.5 s on a local TiDB); the queue waited 8 to 73 s between chunks. The page showed 67,500 loans in 15 quarters, data to October 2025, and `loan_origination` 67,500, `loan_outcome` 67,500, `cohort_default_agg` 1,583, `portfolio_month_agg` 360, `roll_rate_agg` 1,014: the counts of task 5. The developer console's table viewer showed 2022Q1's CDR12 as 0.067483. The same load into a local TiDB, measured as above, is 11.3 MiB |
| 2026-11-30 | The cohort curves (PR #17): `forge deploy -e development` from a cloud session, CLI 15.1.0, then the page in Pim's Chrome | Version 3.1.0, a minor version, so no upgrade. The page opened on 2024 against 2023 at 12 months; the chart's tooltip at 12 months showed 7.88 and 6.21, as `npm run summary` gives; 2024's line ends at 18 months, where its data ends; picking 2022 redrew the chart |
| 2026-11-30 | The drill-down (PR #18): `forge deploy -e development`, CLI 15.1.0, then "Find what drives it" in Pim's Chrome | Version 3.2.0, a minor version. 2024 against 2023 at 12 months gave the table of `npm run summary`: Channel Web (WEBI) 6.22% → 9.18%, 80%; Risk band C 5.99% → 14.81%, 87%; Income not verified (NVRF) 18.17% → 27.75%, 46%. 2023 against 2022 said there is no rise (6.21% against 6.58%). `forge logs` showed "3 steps (channel=WEBI > riskBand=C > incomeVerified=NVRF), 36 grouped queries, 1163 ms": the whole drill-down in about 1.2 s on Forge SQL, against the resolver's 25 s, so no cache is needed |
| 2026-11-30 | The page in three sections, after Pim's design rules: `forge deploy -e development`, CLI 15.1.0, then the page in Pim's Chrome at 1280 × 665 | Versions 3.3.0 to 3.7.0, each a minor version, so no upgrade: adding `sections` and `layout: basic` to the global page needed none. Jira's sidebar lists Overview, Cohort curves and What drives it under Credenza > Investigate, and each opens its own address (`/overview`, `/curves`, `/drivers`). The Overview's figures match `npm run summary` (67,500 loans; 2024 at 7.88% against 6.21%); "Find what drives it" gives the same three steps as on 3.2.0, on one line each, and the tooltips show on the info icons and on the cells. Seen on the way and fixed: no margin on the right (Jira's basic layout gives one on the left only), a chart cut off at the bottom, and no tooltip on bare text in a cell. Once, the first load after a deploy hung on "Checking Credenza's setup" with no error in the console; a reload showed the page |
| 2026-11-30 | Save a finding (PR #22 and its follow-up): `forge deploy -e development`, CLI 15.1.0, then the page in Pim's Chrome at 1280 × 609 and 665 | Versions 3.8.0 to 3.11.0, each a minor version. On What drives it, 2024 against 2023 at 12 months, "Save as finding" opened the finding at `findings/ca9d4ea6-…`: Channel: Web, Risk band: C, Income: Not verified, 18.17% to 27.75%, +9.58 points, saved Nov 30, 2026, 4:09 PM, data to October 2025, and 667 loans of 2024 and 169 of 2023 in the segment observed for 12 months. While the book loaded again from Credenza admin, the finding kept its figures and said the loans can't be counted now; once loaded, the same figures, "loaded again after this finding was saved", and the same counts. Screenshots in the project's `credenza/screenshots/findings/` |
| 2026-11-30 | The sample policy pages and tickets (PR #24): `forge deploy -e development --approve MAJOR_VERSION_RULE`, CLI 15.1.0, then `forge install --upgrade` (Jira), then Credenza admin in Pim's Chrome at 1280 × 609 | Version 4.0.0, a major version for the four new scopes, which the upgrade granted. The book loaded before 4.0.0 had the old exception numbers, so the section failed to read until the book was loaded again (lesson 15; 4.1.0 says so in plain words). Loaded again, 339 exceptions under UL-v3. In space Legal and project Legal Team (the site's sample space and project): the two pages, then 339 Tasks, 50 a step, from 4:58 to 5:00 PM Manila; a second run made nothing. The search found 339 labelled `credenza-sample`, the pages "Underwriting policy UL-v2" and "Underwriting policy UL-v3" with their changes, caps table and income verification. Jira gave each ticket the project's default assignee and priority, as it does for any create without them. A step of 50 took 21 to 25 s against the 25 s limit (lesson 14), so 4.2.0 makes 25 a step; a run with nothing to make took 2.3 s. Screenshots in the project's `credenza/screenshots/sample-content/` |
| 2026-11-30 | Explain a finding (PR #25): `forge deploy -e development`, CLI 15.1.0, a minor version with no new scope, then the band C web finding (2024 against 2023, 12 months) in Pim's Chrome at 1280 × 665 | Version 4.3.0. Policies: UL-v2 169 loans of 2023 (2 with an exception) and 50 of 2024 (0), UL-v3 617 of 2024 (11), the 667 and 169 the Finding tab gives; the pages *Underwriting policy UL-v2* and *UL-v3* in Legal. Exception tickets: "11 tickets are labelled with the 11 exception numbers on 2024's loans in this segment", LEO-82 to LEO-187, each To Do. Each look logged `versions UL-v2, UL-v3, pages 2, tickets 11 of 11` in 1.1 to 1.6 s. A ticket opens `/browse/LEO-82`, a page opens `viewpage.action?pageId=7110683`. The tickets box showed nine rows at 290px, so 4.4.0 makes it 186px, five rows. Screenshots in the project's `credenza/screenshots/explain/` |
| 2026-12-02 | The follow-up project (PR #29): its commit on its own, `forge deploy -e development`, CLI 15.1.0, no manifest change, then Credenza admin in Pim's Chrome | Version 4.5.0, a minor version. The step listed the projects Pim can create issues in; Legal Team offered Task and Document (no sub-task or epic), Task picked first. Saved: "Follow-ups go to Legal Team (LEO) as Task. Saved by you, Dec 2, 2026, 8:57 AM.", still there after a reload, one log line, no error |
| 2026-12-02 | Follow-ups (PR #30): `forge deploy -e development`, CLI 15.1.0, the `jira:entityProperty` module and migration v010, then the band C web finding's Follow-ups tab | Version 4.6.0, a minor version: no upgrade asked, and the first page view queued v010 (the setup record was older than 16 minutes), applied in 2 s. Three drafts (the cap, the income checks, the 11 exceptions naming LEO-82 to LEO-187), proposed; the cap and the income checks approved, each in about 2 s, as LEO-395 and LEO-396, created as Pim with the label `credenza-follow-up`; the exceptions rejected. JQL `project = LEO AND labels = credenza-follow-up AND issue.property['credenza-action'].findingId = "…"` found exactly those two, so the entity property is indexed. Screenshots in the project's `screenshots/follow-ups-*` |
| 2026-12-02 | The agent (PRs #32 and #33): `forge lint`, `forge deploy -e development` from main, CLI 15.1.0, then Rovo chat in Pim's Chrome, agent Credenza | Version 4.7.0, a minor version: no upgrade asked, "eligible for the Runs on Atlassian program". The agent showed its new description and four starters. "Why is the 2024 cohort defaulting faster than 2023?" answered 7.88% against 6.21% (+1.67 points), the three steps to Channel: Web > Risk band: C > Income: Not verified (18.17% to 27.75%), 617 of 667 loans under UL-v3 with 11 exceptions, both policy pages and the tickets, and the finding's link (ca9d4ea6-…): task 1's done-when. "What follow-ups did Credenza draft for this finding?" reported the cap and income checks CREATED (LEO-395, LEO-396) and the exceptions REJECTED. For 2024 against 2023 at 6 months it saved a new finding (Channel: Web > Risk band: C > Product: Personal loan); asked to propose its follow-ups, Rovo showed "Please review" for `propose-follow-ups`, and after Confirm the finding page's Follow-ups tab showed all three as Proposed by Pim with code's text, and Jira's newest LEO issue was still LEO-396: task 2's done-when. The agent paraphrased the drafts' descriptions in chat (the saved text is code's); task 5's test set checks the wording. Screenshot: `credenza-phase4/agent-proposals-on-finding-page.jpg` in the project's files |
| 2026-12-02 | The checked explanation (PR #35): `forge deploy -e development` from main, CLI 15.1.0, migration v011, then the band C web finding's Explanation tab and Rovo chat in Pim's Chrome | Version 4.8.0, a minor version: no upgrade asked. The first page view ran v011 ("9 of 10 tables so far", then the findings list). With none saved, the tab said so, and "Ask Credenza" opened Rovo with the agent and sent nothing. Asked to explain finding ca9d4ea6-… and save it, the agent called `explain-cdr-change` and `find-policy-context`, Rovo showed "Please review" for `save-explanation` with the text, and after Confirm it said all 23 numbers were verified; "Read again" showed "Every number checked (23)", and "Where each number came from" matched each to its figure (7.88 to CDR at 12 months: 7.88%, 617 to the loans under UL-v3) and the action that returned it, at 11:37 AM Manila time. Asked to save a text with a planted 61.7%, the agent said 61.7 was not among the returned figures and the other 3 were verified; the tab showed "1 number not checked" and 61.7% in bold red with "(not checked)": task 3's done-when. The planted text is the finding's newest explanation until a new one is saved. Screenshots in the project's `credenza/screenshots/explanation/` |
| 2026-12-02 | Teamwork Graph's curated queries from Pim's Chrome on one-atlas-cfcv, as Pim, against the band C web finding's UL-v3 and UL-v2 pages and the ticket LEO-56 (lessons 17 and 18) | The whole request answered in about a second: Pim as owner and contributor of both pages, and no linked pages or work items yet. Task 4's code asks the same in one request, as the viewer |
| 2026-12-02 | Related work and the agent test set (PR #37): `forge deploy -e development --approve MAJOR_VERSION_RULE` after CI, CLI 15.1.0, then `forge install --upgrade` on Jira and Confluence with Pim's go-ahead, then the band C web finding and Credenza admin in Pim's Chrome | Version 5.0.0, a major version for the three Teamwork Graph scopes. The Related work tab answered from the graph as Pim: owner and contributor of the UL-v3 and UL-v2 pages, no linked pages or work items yet. The graph unavailable is covered by `test/related.test.ts`, not tried on the site. Agent test set run 1: 6 of 10 |
| 2026-12-02 | The agent test set's fixes (PRs #38, #39 and #40): `forge deploy -e development`, CLI 15.1.0, each a minor version with no upgrade asked, then the ten questions from Credenza admin in Pim's Chrome, each answer pasted back and scored | Versions 5.1.0, 5.2.0 and 5.3.0: runs 2, 3 and 4 passed 7, 8 and 10 of 10. Each run's calls matched `forge logs`; in run 3, Q10 made no call at all and invented its drafts, which the number check caught. Write-ups: `credenza/agent-test-set-run-1.md` to `-run-4.md` in the project's files |
| 2026-12-02 | The investigation workspace (PR #43): `forge deploy -e development`, CLI 15.1.0, then the 2024 investigation in Pim's Chrome at 1280 × 609 and 665 | Versions 5.5.0 to 5.7.0, each a minor version, so no upgrade: renaming the sidebar's fourth page needed none. Investigations lists the four investigations with status Open and no owner. The 2024 one opens with the menu in three groups and all eight sections: Summary (18.17% to 27.75%, +9.58 points, Potential driver), Analysis (the curves and the three steps, run again on the book loaded now, ending as saved), Policies (2), Exception tickets (11), Related work, Explanation, Follow-ups (3) and Activity (9 lines, newest first). Seen on the way and fixed: a title on two lines made the header taller than the section allows for, so the page had two scroll bars (the title is now one line, whole on hover); the steps table was squeezed beside the menu (it scrolls sideways in its card); Activity showed two and a half lines (now about four). Related work once said Teamwork Graph didn't answer (none of 19 queries, ValidationError and NullValueInNonNullableField) and answered on the next try; the log now names the query and the graph's words. Full screen was not tried: the extension can't press F11. Screenshots in the project's `credenza/screenshots/phase5-task-2/` |
| 2026-12-02 | Potential drivers, confirm and dismiss (PR #44): `forge deploy -e development`, then the 2024 investigation and Credenza admin in Pim's Chrome at 1280 × 609 | Version 5.8.0, a minor version, so no upgrade: the sidebar page's new title needed none. The sidebar and page say Potential drivers, with Find potential drivers. The Summary shows Confirm finding, Dismiss and Assign to me; the dialog lists the analysis's figures, 2 policy pages, 11 exception tickets and 3 follow-ups (2 created in Jira, 1 rejected) and asks for a reason. Pim confirmed it himself: the title shows Confirmed, and Activity shows his name, Dec 2, 6:47 PM, "confirmed the finding (Open to Confirmed)", the reason and the evidence on record (2 Confluence pages, 11 Jira issues, 3 follow-ups, the agent's explanation). Agent test set: Q11 and Q12 asked in Rovo and scored, both passed (Q11 named the segment and said a person confirmed it; Q12 called explain-cdr-change twice, no write, and said a person confirms on the Summary); 12 of 12 with Q01 to Q10 as scored in Phase 4, not asked again on the new prompt. Screenshots in the project's `credenza/screenshots/phase5-task-3/` |
| 2026-12-02 | Past decisions from Confluence (PR #46): `forge deploy -e development`, then Credenza admin and the 2024 investigation in Pim's Chrome | Version 5.9.0, a minor version, so no upgrade and no new scope. Past decisions said "Nothing found" and what was searched before the sample step. "Add the sample content" (space Legal, project Legal Team), run in Pim's Chrome at his request: the logs show `Credit committee decision: UL-v2` and `Credit committee decision: UL-v3` CREATED in LEGAL and 0 tickets made; the second run logged no page and "0 made, 0 to go", and the page said the sample pages and tickets are all there. The investigation's Past decisions lists both pages in Legal, UL-v3 first, count 2, level Context. Not tried: the agent's answer in Rovo, Related work with four start pages. Screenshots in the project's `credenza/screenshots/phase5-task-4/` |
| 2026-12-03 | The portfolio overview's table (Phase 7, task 8): `forge deploy -e development`, CLI 15.1.0, migration v015, then "Load the synthetic book again" on Credenza admin in Pim's Chrome, and `forge logs` for the times | Version 5.15.0, a minor version. Setup ran v015 on its own ("1 applied by this run") and said all 12 tables were ready. The load was queued at 02:09:45 UTC and done at 02:14:18: **4 min 33 s**, against 5 min 18 s on Nov 30. 15 chunks, none retried or failed. Each chunk wrote in 3.8 to 7.6 s (91 s in all, against 94 s), so the new table's rows cost no time anyone can see; the rest is the queue's wait between chunks. `portfolio_segment_month_agg` has **4,606 rows** (39 to 565 a chunk, the oldest quarters largest), the same as `npm run summary`'s book, and the other five tables kept their counts. Size: about **0.4 MiB**, estimated at `portfolio_month_agg`'s size per row on a local TiDB (360 rows, 0.03 MiB) plus its one index, under 4% of the book's 11.3 MiB; the developer console's figure isn't live (lesson 13), so read it after the day's refresh |
| 2026-12-18 | Production: `forge deploy -e production` from `main`, `forge install` on one-atlas-cfcv, then Credenza admin and the 2024 investigation in Pim's Chrome | Version 2.0.0, in Jira and Confluence. A new install has its own empty database: setup created the tables, the follow-up project was saved and the book loaded (67,500 loans, data to October 2025). The 2024 investigation showed the same figures as development, with 2 policies, 11 exception tickets and 2 past decisions, found in the sample pages and tickets already on the site. Not tried: the sample content step on production, the sharing link, and a site without Credenza's sample content |
| 2026-12-22 | The sharing link on a clean site: installed on qorren-dev from the link on Devpost, then the testing instructions step by step in Pim's Chrome, and `forge deploy -e production` from `main` (PR #59) part way through | Installed on Jira and Confluence in about 1.5 minutes, all 12 tables ready, and the book loaded in under 5 minutes. On 2.0.0 the sample content step offered no Confluence space, because the picker asked for `global` spaces only and a new site has none. Version 2.1.0, a minor version with no upgrade asked, offers every kind of team space: 4 pages and 339 tickets, none made twice. The 2024 investigation then showed development's figures, 2 policies, 11 exception tickets and 2 past decisions; one follow-up became KAN-340, and the finding was confirmed and is in Decision history. one-atlas-cfcv still opens as before on 2.1.0, and so does the link. Not tried: the agent on qorren-dev, where Rovo is off, and an install by someone other than Pim |

## Lessons learned

| # | Symptom | Cause | Fix |
| --- | --- | --- | --- |
| 1 | `npm install -g @forge/cli` failed on Windows on ARM: "Unsupported architecture: arm64", after a run of `EPERM ... rmdir` cleanup warnings | The CLI's `cloudflared` dependency downloads a binary in its install script, and there is none for Windows ARM64. `cloudflared` is only used by `forge tunnel`. The EPERM lines are npm failing to tidy up the failed install | `npm install -g @forge/cli --ignore-scripts`. Don't use `forge tunnel`; deploy to the development environment instead. The fallback, not needed so far, is the x64 Node.js, which runs on ARM Windows |
| 2 | `forge login` failed to save the credentials, and later `forge lint` said "Not logged in" in a new window | With the install scripts skipped, the CLI has no way to store the login in the Windows keychain | Set `FORGE_EMAIL` and `FORGE_API_TOKEN` in each new PowerShell window with the lines in step 3. The token is read with `Read-Host -AsSecureString`, so it is neither shown nor kept in the history |
| 3 | After updating to CLI 16.0.0, every command stopped: "Unsupported Node.js version" | CLI 16 needs Node `^22.23.4 \|\| ^24.22.1 \|\| >=26.12.1`; the PC had 24.22.0 | Node 24.22.3, ARM64 Windows installer from nodejs.org, then a new window |
| 4 | Credenza was not in Jira's menus or the app switcher | The template's `global:fullPage` module is in Preview and opens only from a direct link | `jira:globalPage` (PR #1), as Qorren uses: listed under Jira > Apps by its `title`. No new scopes, so a minor version and no reinstall |
| 5 | `forge install` warned "You are about to install a development app to a production site" | The demo site from `forge site provision` is a paid-tier site, not a free developer site | It is Pim's own sandbox, as for Qorren, so the answer is yes. Other users of a site would see a "(Development)" app |
| 6 | `npm install` of a new package crashed with "Cannot read properties of null (reading 'edgesOut')" | npm 10 (Node 22) can't resolve Vitest 5 again; `npm ci` from the lockfile works on npm 10 and 11 | Use Node 24 with its npm 11. In a cloud session, which has Node 22, run `npx -y npm@11 install ...` |
| 7 | After the workspace move, the app could pick up stale packages | `forge create` had installed the template's dependencies and lockfile inside `apps/credenza`; they now come from the root | Delete `apps\credenza\node_modules` and `apps\credenza\package-lock.json` once (step 5). Neither is in the repo: the root `package-lock.json` is the only lockfile |
| 8 | `npm ci` on the PC warned "2 packages have install scripts not yet covered by allowScripts" (esbuild and iframe-resizer) | npm 11 lists install scripts it hasn't been told to allow | Nothing needed: `npm run check` and the deploy pass without them |
| 9 | The page's `invoke<string>(...)` from the template failed the strict type check | `@forge/bridge` 7.4 types the reply as a union | `makeResolver` and `makeInvoke` with one contract type (`src/shared/resolvers.ts`), so a mismatch between the page and the resolvers fails the type check |
| 10 | Pulling `pingcap/tidb:v8.5.0` in a cloud session failed with 429 Too Many Requests, and the tiup mirror answered 403 | Docker Hub rate-limits anonymous pulls from shared addresses | Start `dockerd` by hand and pull `mirror.gcr.io/pingcap/tidb:v8.5.0`. CI's GitHub runner pulls from Docker Hub without trouble |
| 11 | typescript-eslint would not accept TypeScript 7 | typescript-eslint 8.72 supports TypeScript below 6.1 | TypeScript stays on 6.0.x (CLAUDE.md, Conventions) |
| 12 | `forge deploy` stopped: "The deploy failed due to 1 approval requested" (MAJOR_VERSION_RULE) | A deploy that adds a scope is a major version, and the CLI asks for it to be acknowledged | `forge deploy -e development --approve MAJOR_VERSION_RULE`, once the deploy itself is agreed; then `forge install --upgrade` on each site |
| 13 | The developer console's SQL > Manage > Schema details said "Database size 0" seven minutes after the book loaded, while its table viewer showed the rows | The size is not live; usage under Usage and costs refreshes once a day at 12:00 UTC (8 PM Manila) | Read the size and that day's usage after the refresh; meanwhile the local TiDB measurement (Verified) is the estimate |
| 14 | A sample content step of 50 tickets took 21 to 25 seconds from one log line to the next | Jira's bulk create took most of it, against the resolver's 25-second limit for a call from a page | 25 tickets a step (`TICKETS_PER_STEP`); each step logs how long it took |
| 15 | After the upgrade to 4.0.0, the admin page's sample section failed: `exception_ref is not valid: "CRX-1045"` | The book loaded before 4.0.0 had the old, repeating exception numbers | 4.1.0 asks for the book to be loaded again, in plain words; loading it again gives the new numbers |
| 16 | `forge lint` failed now and then on the agent (Dec 2): `Agent not allowed  MANIFEST_INVALID_RULE`, for the same files that passed a minute later (2 of 3 runs failed in the repo, 3 of 3 passed in a copy) | A server-side pre-deployment check screens the agent; Atlassian screens agents for its Acceptable Use Policy, "Artificial intelligence offerings and features". An inline one-line prompt always passed, so the first prompt, about loans and a lender, sat near the line | The prompt's opening says the agent works only on aggregate figures of a synthetic book with no personal data, and never assesses, scores, approves or declines a person or a loan application, or gives lending advice. Then 5 of 5 runs passed. Run `forge lint` several times after changing the prompt or the agent's description, because one pass proves little |
| 17 | Teamwork Graph, tried from Pim's Chrome on one-atlas-cfcv (Dec 2): a request asking for `edges { node { data { ... } } }` failed, then "operation name ... must match [company]_[operation]" | The curated queries' nodes are the types themselves (`... on ConfluencePage`), with no `data` wrapper; every request needs an operation name of that form | `edges { node { __typename ... on ConfluencePage { pageId title } } }`, and `requestTeamworkGraph(query, variables, 'credenza_relatedWork')`. The curated queries (`confluencePageLinkedConfluencePages`, `confluencePageOwners`, `confluencePageContributors`, `jiraWorkItemHierarchy`, `objects`) cover what Qorren registered persisted queries for, so nothing is registered, and all of them fit in one request of about a second |
| 18 | `jiraWorkItemHierarchy` with `kinds` answered null with "In evaluation not implemented yet" (`OperationNotSupported`) | Filtering by link kind isn't built in the Preview yet | Ask without `kinds`: it returns the issue's outward links of every kind. The graph's links run one way, so Credenza also asks from the follow-up issues; a ticket linked to one shows from either side |

## Observed cost

| Period | Forge usage | Cost |
| --- | --- | --- |
| Nov 30, 2026 | A hello-world page in development; no SQL or storage | Not checked |
| Nov 1 to 30, 2026 (Usage and charges, "Last month", read Dec 1) | Versions 3.0.0 to 4.4.0 in development: the schema, the book loaded twice, findings, the sample pages and tickets, and the Explain step. SQL compute 0.0262 of 1 hours; SQL requests 2,668 of 100,000; SQL total storage 0 GB-hours of 730; functions 188.2239 of 200,000 GB-seconds; KVS reads 0.0001 GB and writes 0 GB of 0.1 GB each; logs 0.0001 of 1 GB; object store, containers and LLM 0 | $0 extra usage; every figure within what is included. Storage shows 0 GB-hours although the book is in the database, so it is not yet metered or rounds down (lesson 13); check it again next month |

Check it in the developer console before the first data load and at each deploy after that. The
allowance is shared with Qorren, which is in the same Developer Space.

## Follow-ups

- [x] Node.js 24 everywhere in the repo (`.nvmrc`, `engines`; PR #2)
- [x] Show Credenza under Jira > Apps (`jira:globalPage`, PR #1)
- [x] Strict TypeScript and root workspaces, deployed from hoisted dependencies (PR #4, version 2.2.0)
- [x] CI for lint, type check, tests and the TiDB integration tests (never deploys): PR #5
- [ ] Check usage and billing in the developer console before the book is loaded; the full synthetic
      book stores about 11 MiB in about 350 statements, so lower `loansPerMonth` if the free allowance
      is tight
- [x] The first data deploy: `sql`, the install and upgrade trigger and the jobs queue together
      (Phase 2, task 4), version 3.0.0, upgraded in Jira and installed in Confluence on Nov 30
- [x] Load the synthetic book on one-atlas-cfcv from the admin page (Phase 2, task 6): the row counts
      and timings are in Verified
- [x] November's usage from the developer console, after the 12:00 UTC refresh (lesson 13), in
      Observed cost: $0, all within what is included
- [ ] SQL total storage read 0 GB-hours for November; check it again on the January statement for December
- [x] Rovo agent and actions, tried on the demo site (4.7.0 and 4.8.0, Dec 2)
- [x] Deploy Phase 4, tasks 4 and 5 (5.0.0, upgraded on Jira and Confluence with Pim's consent), then run the agent test set from Credenza admin: 10 of 10 on run 4 (5.3.0, Dec 2)
- [x] Fresh-install test on a clean site (qorren-dev), from the sharing link (Dec 22): in Verified. Not
      tried there: the agent, because Rovo is off, and an install by someone other than Pim
- [x] Production deploy (Dec 18) and the sharing link (Developer console > Distribution > Sharing), with Pim's go-ahead
- [ ] Cloud sessions still run Node 22 (lesson 6). Node 24 there needs a change to the environment's
      setup script, which Qorren's sessions share
- [ ] `npm audit` lists 12 findings (18 with dev dependencies), all in Atlassian's Forge packages and the
      same as in the `forge create` template; check again when Forge releases new versions
- [ ] The API token expires after Feb 3, 2027; revoke it once judging ends
