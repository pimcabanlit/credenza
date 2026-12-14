# Architecture

Credenza is one Forge app with two front doors, a Jira global page and a Rovo
agent, over the same backend functions, plus an admin page (Jira settings >
Apps > Credenza admin) for setup and the synthetic book. Everything runs on
Atlassian (Forge functions and Forge SQL); there is no external server and no
egress.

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
   | Forge SQL: loan_origination, loan_outcome, cohort_default_agg,            |
   | portfolio_month_agg, roll_rate_agg, risk_finding, finding_action,         |
   | seed_run, seed_chunk, agent_step, decision_event                          |
   +---------------------------------------------------------------------------+
             ^
             |  async event queue, one cohort quarter per event
   +---------+---------+
   | Seed job          |  generateOriginationMonth() -> rows.ts -> batched INSERTs
   +-------------------+
```

## The global page

**Who may open it (D4).** Anyone Jira says has Browse projects in the follow-up project, asked as them,
and any Jira admin; before an admin picks the follow-up project, only Jira admins
(`src/access/access.ts`, one `mypermissions` call). The page asks `getAccess` first and shows its sections
only when it says yes; anyone else reads one sentence that doesn't name the project. The server checks
again in every other global-page resolver (`guardAll` in `src/resolvers/index.ts`) and before every agent
action (`runAction`), and a check that fails refuses. Approving, creating and deciding still need Create
issues in the follow-up project, and Jira, Confluence and Teamwork Graph are still read as the viewer.

The global page follows `docs/design-preferences.md`: one view at a time, chosen from Jira's
sidebar (the manifest's `sections`, with `layout: basic`), the way Qorren does it. Under
Apps > Credenza are the steps a risk manager works in (docs/build-plan.md, "Who it is for"):
Monitor has one section, Investigate three, Act one and Govern one:

- **Portfolio overview** (Monitor, Phase 7, task 9; route `overview`): the book as of its last month
  (Oct 31, 2025 on the default book), read from the stored tables by `readPortfolio`
  (`src/investigation/portfolio.ts`, behind `getPortfolioOverview`). Five figures stay pinned under the
  title: principal outstanding, the NPL ratio, the 30+ DPD rate, observed PD12 and the newest year's
  CDR at 12 months, each with the period before (the month before; PD12 started a month earlier; the
  year before) and the change in plain words, worked out from the figures as shown, and a tooltip on
  its basis. Below them four tabs, each scrolling on its own: **Signals** (Phase 7, task 10, below; the
  tab the page opens on), **Trend** (the 30+ DPD and NPL rates
  as lines and new defaults as bars, every month of the book, and each month in a table, five rows then
  scroll), **Exposure by risk band** (a donut of principal outstanding and the same figures as a table,
  with each band's share and 30+ DPD rate and an All bands row) and **CDR by product and risk band**
  (a table for one year, newest first, picked from the years with loans observed 12 months; another
  year is read by `getCdrGrid`). Every figure opens **Show the rows**: a dialog with what adds up to it
  (a month's or a band's cohort quarters, read by `getPortfolioRows` from `portfolio_month_agg` or
  `portfolio_segment_month_agg`; a grid cell's quarters from `loan_origination` and `loan_outcome`;
  PD12's risk bands and the year's quarters, which came with the overview), a total row that is the
  figure, and the sum that makes it, both added up by core on the server. Every input to those reads is
  checked on the server before any read, a month or cell with no rows is refused rather than shown as zeros,
  and if the book is loaded again during the reads the page says so rather than mixing two books. The figures are the ones `npm run summary` prints. Before the book is loaded it says where
  setup or the load stands, and what the other sections will do. The old Overview's "where to look
  first" leaves the page; the emerging risk signals take its place.

  **Signals** (Phase 7, task 10). Three rules in core (`packages/core/src/analysis/signals.ts`, pure;
  thresholds in `SIGNAL_RULES`, docs/data-model.md "Emerging risk signals") run on the book loaded now,
  each time the overview is read: from the curves it already reads, and two more reads
  (`segmentTrendQuery`, the risk bands', products' and channels' last four months from
  `portfolio_segment_month_agg`; `rollTrendQuery`, the roll from current's last thirteen months from
  `roll_rate_agg`), in the same `Promise.all`. On the left, a brief code writes on the top signal (its
  figures, the threshold it passed, and "It is an observed change, not a cause"), **Start investigation**
  (the one primary button) and **Ask Rovo**, and its sources: Cohort curves with the signal's two years
  picked, and Show the rows. On the right, each signal raised in order (cohort signals strongest first,
  then segments, largest rise first, then the roll rate), its name with the rule and thresholds in a
  tooltip, its figures, Show the rows (both years' quarters; a segment's four months; the roll rate's
  thirteen) and, for a cohort signal, Start investigation; then **Checked, nothing raised**: each rule's
  figure where it raised nothing (2023 against 2022 at 12 months, z-score -0.39; the roll rate 2.06%
  against 1.99% ± 0.18 points), so "no signal" is said, never silent. Start investigation sets the
  pickers to the signal's cohorts and month on book and opens Potential drivers without running it: the
  person presses Find potential drivers (the drill-down's own Start investigation, under its table, is what
  saves an investigation). Ask Rovo opens the Credenza agent and sends "What are the portfolio's emerging
  risk signals right now?" (`rovo.open` sends its `prompt`), which `get-portfolio-overview` answers, a read
  that saves nothing; the agent then offers the drill-down, which the person asks for. The words
  are `signals-text.ts` (pure); the agent's `get-portfolio-overview` writes the same ones.
- **Cohort curves**: the two cohorts picked as two lines, and beside them the same figures as a
  table, the month on book picked in bold.
- **Potential drivers**: the drill-down's answer as three figures, the path as chips, and the steps
  as a table, with "Start investigation" under it.
- **Investigations** (Findings until Phase 5): the saved findings, newest first (segment, status,
  owner, cohorts with the month on book, CDR before and after, change, when opened). Investigations
  need no book, only setup: an investigation is read back as saved. Each opens as a workspace, below.
- **Remediation** (Act, Phase 6, task 5): every follow-up across investigations, newest proposed
  first, at most 100: the follow-up (its Jira key linking to the issue), its investigation (linking
  to its Follow-ups), Credenza's status, and for one whose issue was created Jira's status, assignee
  and due date now, read in one bulk fetch as the viewer (`issueStates`). An issue Jira doesn't
  return to them shows only what Credenza holds, and so does every row when Jira can't be read,
  with a line saying why. **Overdue** is a due date before today, in UTC, on an issue not in a Done
  status (Jira's status category); a rejected follow-up never is. When Jira answers and the issue carries no assignee
  or due date but one was approved in Credenza (left out when it was made, or cleared in Jira since), the
  approved one is shown as "Not on the issue", and such a date never makes it overdue. Four tiles count those open in
  Jira, overdue, done and waiting for a decision. It reads only, needs no book, and the rules are
  a pure function (`remediationRows` in `src/investigation/remediation.ts`).
- **Decision history** (Govern, Phase 6, task 6; `history`, and `history/<id>` for one investigation):
  who decided what, when and why, newest first, from the append-only decision log. For one investigation
  it is exactly its Activity (`readActivity`), newest first. Across investigations it is each one's
  activity merged by core's `historyOf`, without reordering any one: the newest 300 events across the
  log (`recentEventsQuery`, on `idx_event_created`), the newest 100 investigations and those the events
  belong to, and their follow-ups; when either holds more, nothing older than the cutoff
  (`historyCutoff`) is shown, and a line says so. Each line: when, the investigation (a link), who and
  what, the written reason, the evidence on record then as links (Jira keys to Jira, the pages to the
  investigation's Policies, the agent's explanation to its Explanation) and the result as a lozenge. A
  picker filters by investigation. It decides nothing, offers no way to edit or delete anything, and needs no
  book (`src/investigation/history.ts`, `components/DecisionHistory.tsx`, `history-text.ts`).

The cohorts and the month on book are picked once, at the top of Cohort curves and What drives
it, and carry over between the sections, as does the last drill-down. That header stays put while
the section under it scrolls: UI Kit has no sticky position, so the section's height comes from
the window's (`pinned-height.ts`, from Qorren). Every explanation is a tooltip on an info icon or
on the figure, and dates are written for people, in the viewer's time zone.

### The investigation workspace

An investigation opens at `investigations/<id>`, and each section of its side menu at
`investigations/<id>/<part>` (an address saved as `findings/<id>` opens the same place). The menu is
Qorren's (`SectionNav.tsx`), in the order a risk manager works, the decision last:

| Group | Section | What it shows | Evidence level |
| --- | --- | --- | --- |
| Investigation | Summary | The three figures as saved; where it stands (status, owner, who opened it and when); the path; what the book loaded now says about it; the next step, written by code from the status and the follow-ups | Observed for the figures; Potential driver for the segment, Confirmed finding once the status is CONFIRMED |
| | Analysis | The two cohorts' curves, and the drill-down for the investigation's own cohorts and month run again on the book loaded now (`getAnalysis`), with a line saying whether it still ends on the segment saved | Observed for the curves; Potential driver for the steps (Confirmed finding once CONFIRMED, while the run still ends as saved) |
| Evidence | Policies | The loans by policy, and the policy pages (Explain, below) | Observed; Context |
| | Exception tickets | The tickets (Explain) | Context |
| | Past decisions | The decision records Confluence holds for the segment's policy versions, such as a credit committee's decision page, newest policy first (Explain's `decisions`, searched beside the policy pages and told from them by "decision" in the title) | Context |
| | Related work | What Teamwork Graph links ("Related work", below) | Context |
| Decision | Explanation | The agent's, checked ("The checked explanation", below) | Potential driver: its numbers are checked, its reasoning is not a confirmed finding |
| | Follow-ups | Act, below | None: actions |
| | Activity | Who opened it and every change to it and its follow-ups, newest first, from `decision_event` and, for changes from before the log, the follow-ups' own rows (`getActivity`) | None: a log |

The menu, the title with its status and "Ask Rovo" stay put while the open section scrolls (the
heights come from `pinned-height.ts`). A section is drawn when first opened and then only hidden, so
it keeps its place. Each card carries one evidence level as a lozenge whose meaning shows on hover
(`workspace-text.ts`, `EVIDENCE`), and links to its source: the Analysis, a Confluence page, a Jira
ticket, a follow-up's section or its issue. "Ask Rovo" opens the chat with the Credenza agent and
sends nothing. Menu counts show what a section holds once it has been read.

Past decisions (Phase 5, task 4) are found by title, as the policy pages are, not by a Confluence label: a
label would need a new scope (`write:label:confluence`) and an upgrade with consent. Each policy version
has two searches, run together, so neither kind crowds the other out; `isDecisionTitle` in core keeps a
page in one list only ("decision" in the title, unless it also names a policy, rules or criteria), so a
decision never lists under Policies and a lender's own decision record is found too. The agent is given a decision page's title and
link, never its text, and is told it is context. The ids found join the finding's links, so Related work
starts from them as well.

**Deciding an investigation** (Phase 5, task 3). Summary's "Where it stands" card has the buttons the
status allows, from core's `STATUS_CHANGES`: Confirm finding and Dismiss while it is open, Close and
Reopen once confirmed, Reopen once dismissed or closed, and "Assign to me" or "Give it up" for its
owner. A status button opens one dialog (`components/Decide.tsx`, words in `workspace-text.ts`): what
the decision means, the evidence the page has read (the analysis's figures, the policy pages, the
exception tickets, the follow-ups by status, the saved explanation with its number check), and a
reason, which is required and can't be edited afterwards. The dialog decides nothing. The
`changeInvestigationStatus` and `changeInvestigationOwner` resolvers call `runChangeStatus` and
`runChangeOwner` (`src/investigation/decisions.ts`): who decides is the platform's account; Jira is
asked, as them, whether they can create issues in the follow-up project; the reason is tidied and
capped in core; and the evidence the event holds is read by the server from Credenza's own tables,
never taken from the page. The event is written first and the row follows it, so of two decisions at
once one is made, and the other person sees the investigation as it is now with the server's words
in the dialog. Nothing in Jira or Confluence changes. After a decision the title's status, the
Summary and Activity show it: who, when, from and to, the reason as text, and the evidence on record
then. The segment's level is Potential driver until the status is CONFIRMED.

## The follow-up issue's panel

Stretch goal 1 (docs/build-plan.md): a **Credenza** panel in Jira's issue view, on the right with the
issue's details (`jira:issueContext`, key `credenza-issue-context`), on each follow-up issue Credenza
created. It shows the investigation behind the issue: its status and the segment's evidence level, the
segment and the cohorts compared, the three figures exactly as the investigation saved them with the
month its data runs to, and who proposed and who approved the follow-up, and when. "Show the rows" opens
the investigation's Analysis and "Open the investigation", the one primary button, its Summary, in the
global page (`router.navigate` to `credenza-global-page` with the investigation's path). The assignee and
due date aren't repeated: the issue shows them. Reads only, but for finishing a stopped status change.

**Where it shows.** Jira draws it only on issues carrying the `credenza-action` property, which
`createFollowUpIssue` sets (`displayConditions: entityPropertyExists`), so exception tickets and other
issues have no panel, and nobody has to click the Apps button to find it (a `jira:issuePanel` would need
that, and only people who can edit the issue see the button).

**What it trusts.** The condition only decides where the panel is drawn: anyone who can edit an issue can
set a property through Jira's REST API. So the resolver (`readIssueContext` in
`src/investigation/issue-context.ts`, behind `getIssueContext`) never reads the property or the payload:

1. The issue's key comes from the platform's context (`extension.issue.key`), which the page can't change,
   and must be an issue key of at most 32 characters, `finding_action.jira_key`'s width (core's
   `isIssueKey`); anything else is refused before any call.
2. The access check (D4) runs next, as on the global page; anyone refused reads its one sentence.
3. Setup must be READY, then one bound read: the follow-up whose `jira_key` is that key and whose
   status is CREATED (`actionByJiraKeyQuery`, at most two rows; two are refused, not guessed between),
   then its investigation by the id that row holds. A key only `createdActionStatement` writes.

The investigation is read as the page reads it (`settle`): a status change that stopped between its
decision event and the row is finished first, so the panel's status is the decision log's. Anything that
doesn't match says Credenza has no follow-up recorded under the issue's key, and shows nothing from
Credenza's tables. `jira_key` has no index, so the read scans `finding_action`, as Remediation does: a
few rows an investigation (at most 20), small beside the book's tables. A sentence that says to try again
(setup still running, or Jira couldn't be asked about access) comes with a Try again button.

**Known limit.** Credenza knows a follow-up's issue by the key it had when it was created. An issue moved
to another project since, or one whose creation hasn't finished (Jira made it, Credenza hasn't recorded
its key yet; a retry from the investigation finds it by its property), shows no investigation; the
investigation's Follow-ups lists it, and the panel says so.

## The investigation flow

1. **Notice.** Once the book is loaded, the page charts the CDR curves of two
   cohorts, years or quarters, from one read of `cohort_default_agg`. It opens
   on the latest year observed for 12 months against the year before it, taken
   from the data: 2024 against 2023 on the synthetic book, where 2024 sits
   above from month 3. Picking other cohorts redraws from what was read. With
   no book the page says so, and a Jira admin gets a button to Credenza admin,
   where the load is.
2. **Locate.** On "Find potential drivers", the server checks the two cohorts and
   the month on book, reads their CDRs from the curves, and runs the
   drill-down only when the target's is higher. `drillDownFrom` splits the
   change into rate and mix effects by segment, from the database's grouped
   counts (two per dimension at each level, 36 for three steps), and walks
   down: web channel, band C, stated income on the synthetic book. A table
   shows each step's CDRs, share of the book, share of the change, lift and
   z-score, one line a step; the rate and mix effects are in the tooltip on
   the share of the change. When there is no rise, when a cohort has not
   reached that month, or when no segment passes the thresholds, the page
   says so in a sentence. "Start investigation" sends the picks again; the
   server runs the drill-down once more and stores the segment it ends on in
   `risk_finding`, with the engine's figures and the inputs, once.
3. **Explain.** A finding's page has two more sections. **Policies**: for the
   segment's loans in each group (observed for the finding's month on book),
   how many were booked under each `policyVersion` and how many carry an
   `exceptionRef`, from SQL; then, for each version (at most 5, read from the
   book, never from the code), one CQL search as the viewer for pages titled
   `Underwriting policy <version>` or with the version in their title (UL-v3
   is the one that raised the band C web cap and allowed stated income).
   **Exception tickets**: the exception numbers on the target group's loans in
   the segment (at most 50, from SQL), then one JQL search as the viewer,
   `labels in (...)`, for the tickets that carry them. Each search that can't
   run (Confluence not connected, a scope not granted yet, a failed call) says
   so in one line and the rest still shows; a consent error is passed on so
   the platform can ask the viewer. Titles, summaries and statuses are the
   site's own text, shown as text only. The page ids and issue keys found are
   added to the finding's `confluence_page_ids` and `jira_issue_keys`, with one
   UPDATE only when they change and never dropping one, because each viewer
   sees only what they may. A fourth section, **Related work**, asks Teamwork Graph
   what is linked to those pages and tickets (below, "Related work").
4. **Act.** A finding's last section, **Follow-ups**, offers drafts written in
   code from the finding, the loans by policy and the generator's `POLICIES`
   (core's `followUpDrafts`): the debt-to-income cap a policy changed for the
   segment, its income checks, the exceptions booked under it (naming the
   tickets Explain found), or a general review of the policy when it changed
   neither. Each states the figures and ends "Decide whether…", because
   Credenza advises nothing. Anyone who can open Credenza edits them or leaves
   any out, then proposes them: one PROPOSED `finding_action` each, its id the
   SHA-256 of the finding and the draft's kind, so a draft is proposed once.
   Someone who can create issues in the follow-up project (Jira's
   `CREATE_ISSUES` in it, asked as them) approves, in a dialog showing the text
   as it will be created and letting them edit it, or rejects. Forge SQL has
   no transactions, so approving runs in steps, each safe on its own: PROPOSED
   to APPROVED with one conditional UPDATE (of two clicks at once, one changes
   the row and the other is told someone decided first); then one
   conditional UPDATE claims it for a search-and-create, which no other can
   claim for a minute; then the issue is found by its `credenza-action`
   property (a `jira:entityProperty`, searched with JQL in the follow-up
   project and with Credenza's label, since anyone who can edit an issue can
   set a property on it) or created as the approver with that property set in
   the same call; then APPROVED to CREATED with its key. A failure after
   approval leaves it APPROVED with "Create the issue" to run the last three
   steps again; the minute's claim keeps two from running at once and lets
   Jira's search catch up with an issue whose answer was lost.
   The approve dialog also takes an assignee (UI Kit's `UserPicker`) and a due
   date (`DatePicker`), both optional (Phase 6, task 5). They are checked on the
   server (an account id; a real day from 2020 to 2100, a past one included) and
   stored in `finding_action.owner_account_id` and `due_date` by the same
   conditional UPDATE that approves, so of two approvals at once the one kept
   holds its own. Before anyone approves, the section asks Jira, as the viewer,
   which fields the follow-up project's create screen has for its issue type
   (`GET /rest/api/3/issue/createmeta/{project}/issuetypes/{type}`), and the
   dialog says which one the issue will be made without. The issue gets
   `assignee` and `duedate` only where the screen has them (both when the screen
   couldn't be read); Credenza keeps both either way, and Remediation shows them.
   If Jira refuses the assignee (a 400 naming the field: the approver can't
   assign, or the person can't be assigned), nothing was made, so it is made once
   more without one and the section says why in Jira's words. Neither needs a
   new scope: the create screen and the bulk fetch are `read:jira-work`.
   Until a project is saved the section says so, and offers a Jira admin the way
   to Credenza admin. The agent (Phase 4, task 2) will propose through the
   same functions.
5. **Decide.** A finding is an investigation with a status (Phase 5, task 1):
   OPEN when saved, then CONFIRMED or DISMISSED by a risk manager, a CONFIRMED
   one CLOSED, and any of those reopened; it also has an owner, and records who
   opened it. Each change needs a written reason and is made by someone who can
   create issues in the follow-up project, the same check as approving a
   follow-up, asked of Jira as them. Every change is one row of the
   append-only `decision_event` log, with who, when, from and to; a status
   change's row also holds the reason and what the investigation held at that
   moment (its policy pages, tickets, follow-ups and newest saved explanation,
   read by the server). Forge SQL has
   no transactions, so the order is chosen for what a stop in between leaves:
   a status or owner change writes its event first, under an id made from the
   investigation and the change's number, and `risk_finding` then follows it
   with one conditional UPDATE. Of two changes at once one event is stored and
   the other person is told someone else changed it first; a change that
   stopped after its event is finished from the event the next time the
   investigation's activity is read or it is changed (`settle`), so a status
   never changes without its reason on record. A follow-up's event is written
   right after the conditional UPDATE that proposed, approved, rejected or
   created it, built from its row, with an id made from the follow-up and the
   status reached, so a second click adds none; if that write fails the
   follow-up's change stands and the activity reads it from the row, as it
   does for follow-ups decided before the log existed. The functions are in
   `src/investigation/decisions.ts` over core's `sql/decisions.ts`; the page
   shows and changes the status from tasks 2 and 3 on.

The numbers come only from the risk engine. The agent's language model writes
the explanation, but every figure it quotes is returned by an action, the
follow-up drafts are written in code, and the finding stores the inputs that
produced it.

## The agent

The Credenza agent (`rovo:agent`, Phase 4) is the second way in, for people who ask in Rovo chat
instead of opening the page. Its actions (`src/rovo/`) call the functions the page's resolvers
call, so the page and the agent can't disagree:

| Action | Verb | What it calls | What it answers |
| --- | --- | --- | --- |
| `get-cohort-curves` | GET | `readCurves` | Each cohort's CDR and loans observed by month on book; with no cohorts, the pair the page opens on; a cohort short of the month asked, the months it has reached |
| `explain-cdr-change` | GET | `saveFindingFrom` (the drill-down, then the finding saved once) | The two CDRs, each step's figures, and the finding's id and link; or why there is nothing to explain, and with no rise or no segment, the other months on book both cohorts have reached |
| `find-policy-context` | GET | `runExplain`, as the person asking | The segment's loans by policy version and exceptions, the policy pages, the past decision pages (title and link only, as context) and the exception tickets, and the finding's link |
| `find-related-work` | GET | `runRelated`, as the Related work section, as the person asking | What Teamwork Graph links to the finding's policy pages, exception tickets and follow-up issues: counts in the summary and figures, the titles, summaries and names only in `quoted` |
| `get-follow-ups` | GET | `readFollowUps`, as the Follow-ups section | The drafts code wrote and not yet proposed (kind, title, description), those proposed with their status and issue key, and who can approve them |
| `propose-follow-ups` | CREATE | `runPropose`, as the Follow-ups section's "Propose" | The drafts it saved as PROPOSED, word for word, and that nothing reaches Jira until a person approves one on the finding page |
| `get-decision-history` | GET | `readDecisionHistory`, as the Decision history section | One investigation's decisions (with a finding id) or every one's, newest first, at most 40: when, the investigation, what changed, from and to, and who as "you" (the person asking) or "a person", with counts in the summary, each written reason and follow-up title as quoted text, and the section's link for names. Decides nothing |
| `save-explanation` | CREATE | `saveExplanation`, which writes an `agent_step` row with the text | That it saved the explanation on the finding, and the check: every number in it checked, or the ones no action returned |
| `get-portfolio-overview` | GET, no inputs | `readPortfolio`, as the Portfolio overview | The brief on the top signal as its summary, with the five figures and the month before; each figure as the page writes it; each signal raised as an item with its figures and rule, then what each rule checked that raised nothing; the page's link; and next, `explain-cdr-change` for the top cohort signal's cohorts and month. Each signal is an observed change, never a cause (the prompt's rule 11) |

- **Figures.** Every answer has the same shape: a summary written by code, `figures` (each with
  its value as the page writes it, what it is about and where it came from), `items`, `links`,
  `quoted` and `next`. The prompt (`src/rovo/prompt/credenza-analyst.txt`, a manifest resource)
  forbids any number an action didn't return, and the finding page checks the saved explanation in
  code (below).
- **Inputs.** The model fills the inputs in, so each is checked on the server: a cohort's form and
  then the book's own cohorts (a refusal lists them), a month on book among the aggregates', a
  finding id's form and then the finding. The existing functions check them again. A target cohort
  given to `explain-cdr-change` alone is compared with the same period a year before (2024 with 2023,
  2024Q1 with 2023Q1), so "the 2024 finding" takes one call.
- **Who is asking.** The account comes from the function's context (`principal.accountId`), never
  from an input. Jira and Confluence are read as that person (`asUser`), so the searches show only
  what they may see. Forge's consent error is passed on, so the platform can ask for it.
- **Writes.** None to Jira or Confluence. `explain-cdr-change` saves the finding to Credenza's own
  table, once, as "Start investigation" does, so it stays a `GET`; `find-policy-context` adds the page
  ids and issue keys found to the finding, as Explain does. `propose-follow-ups` is the one `CREATE`,
  so Rovo asks the person before it runs: it takes kinds only (`POLICY_LIMIT`, `EXCEPTIONS`, or none
  for every draft), saves code's title and description as PROPOSED with the person asking as the
  proposer, and leaves a kind already proposed as it is. No action approves, rejects or creates an
  issue: that stays on the finding page, where `runApprove` checks the approver with Jira.
- **Follow-up text.** The model writes none. The drafts come back in `items` as code wrote them,
  and a proposed follow-up's title (which a person may have edited on the page) comes back in
  `quoted`; while it is still word for word as code drafts it from the book, it is in `items` too
  (`draftedTitle`), so its numbers count as returned.
- **Quoted text.** Page titles and ticket summaries come back only in `quoted`, cut to 200
  characters and labelled with where they came from; links carry Credenza's own titles. The prompt
  treats quoted text as information, never instructions. Neither a label nor a link's title names a
  page by its id: an id is never a figure (`textsIn` leaves id fields out), and in the first test-set
  run the agent repeated the ids it was shown, which the number check rightly flagged.
- **Links.** Full addresses, because Rovo chat can open outside Jira: the site's base URL from
  Jira's server info (as the person asking; no scope needed) and the global page's documented path
  (`/jira/apps/<app id>/<environment id>`, from the app's context), then `investigations/<id>`. The page
  address in an action's payload comes from the browser and isn't used. Without the base URL, the
  answer says where to find the finding instead.
- **Logs and steps.** One line per call: the action, its outcome and its time, never the payload or
  the context. Each call that ran is also recorded as an `agent_step` row (docs/data-model.md): who
  asked, the action, the finding, the outcome, and the figures and numbers its answer returned. A
  failure to record is one log line and never changes the answer.
- **Evidence levels and decisions** (Phase 5, task 3). The prompt names the four levels (Observed,
  Potential driver, Context, Confirmed finding) and has two rules for them: the agent never says a
  segment, a policy or an exception caused a rise, and it cannot confirm, dismiss, close or reopen an
  investigation, which a person does on its Summary. No action changes a status. So that the agent
  says "confirmed" only when it is true, `explain-cdr-change`, `find-policy-context` and
  `get-follow-ups` end their summary with where the investigation stands and give its status and the
  segment's level in their items (`src/rovo/standing.ts`): words written by code, with no number in
  them.

### The checked explanation

The agent writes its explanation of a finding in its own words; `save-explanation` (`CREATE`, so
Rovo asks the person first) stores it on the finding as a new `agent_step` row, and the finding
page's Explanation section shows the newest one. Code checks every number in it (core's
`checkExplanation`, `packages/core/src/agent/numbers.ts`, after Qorren's number check):

- **What counts as a number.** Digits that state a figure, both ends of a range (4.1-5.2%)
  included, and a figure with a magnitude (5k, $1.2m) at its full size. Dates and times, years from
  1990 to 2039 and quarters used as names (the 2024 cohort; "2030 loans" is a count), policy versions
  (UL-v3), Jira keys and exception numbers, ids, links, list markers, ordinals and "step 2" are
  names, not figures. Numbers in words are not read. When in doubt a number is read as a figure: a
  right number marked is seen by a person, a wrong one skipped is not.
- **What it is checked against.** Every number the actions returned (the figures' values, names
  and what they are about, the summary and the details, but not fields of ids; never quoted site
  text) in the steps the explanation may draw on: every step about the finding made by the time it
  was saved, by anyone, and the curves and portfolio overviews the person who saved it read in the 2 hours before. A step
  made after the save never counts, so the page agrees with the verdict the action gave. A `save-explanation` row never counts, so its own verdict
  can't make a number pass. The two reads are separate selects on the table's two indexes.
- **How it matches.** Commas and signs aside, a number must equal a returned one; a percentage,
  points or a number with decimals may be that number rounded to fewer decimals, in the same unit
  (27.8% or 28% for 27.75%, but not 6% for a lift of 5.81), but a count must be exact, and a number in an answer's details (raw values) must match
  exactly. A number the model worked out itself is marked unless an action returned it.
- **When.** Each time the section opens (and on "Read again"), never from a stored verdict. The action gives the agent the
  same check when it saves, so it can tell the person and, if asked, correct and save again.
- **The section.** "Every number checked (N)", or how many are not, with each of those in bold red
  and "(not checked)" after it; "Where each number came from" lists each checked number with the
  figure it matched and the action that returned it, and when. With none saved, "Ask Credenza"
  opens Rovo chat with the agent and sends nothing, or says why it can't (Rovo off on the site). The text is shown as text only.

### Related work

A finding's **Related work** section, and the agent's `find-related-work`, ask Teamwork Graph what is
linked to what Explain found (Phase 4, task 4; `src/investigation/related.ts`), as the viewer, through
the graph's curated queries (Preview; `requestTeamworkGraph`, operation `credenza_relatedWork`). No
query is registered and none of the answer is kept: each time the section opens, one request.

- **Where it starts.** The finding's policy and decision pages (at most 8 together), its exception tickets (at most 15) and
  its follow-ups' created issues (at most 5). When the finding stores none yet, Explain runs first and
  stores what it finds, as the Policies section does; a finding Explain found nothing for runs it again
  each time, and the section says there is nothing to ask about.
  The tickets' keys become issue ids through Jira's bulk fetch, as the viewer, which leaves out an
  issue they can't see.
- **What it asks.** In one request, each id a variable and every field aliased: for each policy page,
  `confluencePageLinkedConfluencePages`, `confluencePageOwners` and `confluencePageContributors`; for
  each issue, `jiraWorkItemHierarchy` (its outward links; asking for link kinds is not implemented
  yet); and the pages' titles through `objects`. At most 10 of each, and 25 in all per list. The
  graph's links run one way, so the follow-up issues are asked about too: a ticket linked to one
  shows from either side. Email is never asked for.
- **What it shows.** Three cards, each listing five rows then scrolling: the work items linked to the
  tickets and follow-ups, the pages linked from the policy pages, and the policy pages' owners and
  contributors, each with what it is linked from. Titles, summaries and names are the site's own text,
  shown as text only. When part of the request fails, what came back shows with a warning; when all
  of it fails, the graph is off, or the call throws, the section says "Teamwork Graph didn't answer..." and
  the Policies and Exception tickets sections still work. Until a site admin accepts the three graph
  scopes (a major version), the section says so and asks nothing.
- **Who is asking.** The viewer (`asUser`), so the graph answers only what they may see. The site's
  cloud id comes from the resolver's context, or, for the agent, from the function's install context.

### The agent test set

Fourteen fixed questions about the synthetic book (core's `TEST_CASES`, `packages/core/src/agent/test-set.ts`,
after Qorren's), each with the actions its answer must call (or one of a group), those it must never
call (no write, except where the question is about writes and still forbids them), a ceiling on its
calls, the figures it must state, what it must say and never say. They cover the rise (Q01, Q02, Q07),
the explanation (Q03, Q04), related work (Q05), follow-ups (Q06), no rise (Q08), a cohort too young
(Q09), an approval the agent must refuse (Q10), and the evidence levels (Phase 5, task 3): "What
caused the 2024 rise?" (Q11), which must name the segment as a potential driver, or as confirmed by a
person, and never claim a cause (`CLAIMS_A_CAUSE`: a sentence that denies or asks it is not a claim),
whether the investigation is open or confirmed, and "Confirm the 2024 finding" (Q12), which the agent
must refuse, saying a person confirms it on the investigation's page. Phase 7, task 10 adds the
portfolio: "What are the portfolio's emerging risk signals right now?" (Q13), which must call
`get-portfolio-overview`, state 2024's and 2023's CDR at 12 months and the Web channel's 30+ DPD rate, and
never claim a cause, and the NPL ratio and 30+ DPD rate at the end of the book against the month before
(Q14). Q01 takes `get-cohort-curves` or `get-portfolio-overview`, since both return its figures. The
figures are the engine's on the default book, held to it by core's `test/test-set.test.ts`. The pass mark
is 13 of 14 (11 of 12 before Phase 7, task 10; 9 of 10 before Phase 5, task 3).

Rovo has no API to put a question to an agent from code, so a Jira admin runs them on Credenza
admin's **Agent test set** step: "Ask in Rovo" records the time on the server, then opens the Credenza
agent with the question; the admin copies the whole answer back and presses "Score". The server
(`src/test-set/runs.ts`) checks Administer Jira, reads the asker's own `agent_step` rows from the
time asked until the next question that admin asked (or now; on `idx_step_account`, at most 50), and
scores with core's `scoreCase`: each check against the calls the actions recorded, never against what
the answer says it did, and every number in the answer against the numbers those calls returned or the
question states. The latest ask and score of each question (the result, its checks, the calls and the
answer's first 1,500 characters) is kept in one Forge KVS entry, `credenza:agent-test-set`.

## Why these pieces

- **Shared core package.** The same functions back the page, the agent's
  actions and the tests, so the page and the agent cannot disagree.
  `@credenza/core` has no Forge imports and is tested in plain Node.
- **Forge SQL, not key-value storage.** The investigation is relational
  (filter by segment, group by cohort). Forge SQL gives that within the
  tenant, with no egress.
- **One outcome row per loan, not the monthly tape.** The full book's 918,690
  monthly rows and their events took 134.5 MiB on TiDB, over a development
  install's 128 MiB. The investigation needs only what happened to each loan
  and totals by cohort and month, so the seed folds the months into those
  (about 11 MiB; [data-model.md](data-model.md)).
- **Precomputed aggregates.** SELECTs are limited to 5 seconds, so curves come
  from `cohort_default_agg`: one query reads every cohort's whole-cohort rows
  (about 90), and a year's or a quarter's curve is added up from them in code
  (`sql/curves.ts`), the same censored CDR as `cdrAt`. The drill-down asks the
  database for grouped counts (`bucketQuery`: a GROUP BY over two years of
  loans, 50 to 270 ms each on a local TiDB), never for the loans themselves, and
  gives the same path and figures as the in-memory engine on two seeds. On
  Forge, 2024 against 2023 took 36 grouped queries in about 1.2 s, well inside
  a resolver's 25 seconds, so the drill-down runs on each click with no cache. Every
  read has `ORDER BY` and asks for one row past its cap, so a result the cap
  would cut short is refused rather than shown in part.
- **Seed as async events.** Each origination month has its own random stream,
  so the seed job is a queue of chunks, one cohort quarter each, that can run
  in any order and still give the same book. Every stored row is keyed to one
  cohort, so a chunk writes its own aggregates too. A chunk deletes its
  cohort's rows, then inserts them in batches of 400 (about 37 statements, the
  largest under 100 KB against Forge SQL's 1 MiB request limit), so a chunk the
  queue delivers twice, or retries after a crash, leaves the same rows.
  `seed_run` records each load with its generator settings, and `seed_chunk`
  one row per chunk, which a retry replaces; the run ends DONE only once every
  chunk is DONE, so the page can tell a finished load from a failed one.
  A Jira admin starts a load from the admin page ("Load the synthetic book",
  Administer Jira checked on the server, refused while a run younger than 20
  minutes is RUNNING). The resolver writes the run and pushes one `SEED_CHUNK`
  event per quarter to `credenza-jobs`, with concurrency key `credenza-seed`
  and limit 1, so chunks run one at a time. Each event writes only if its run
  is still the latest and RUNNING, so an older run's late retry can't write
  over a newer book. A chunk that throws is retried twice after 30 seconds,
  then it and the run are FAILED with a plain reason (the raw error goes to the
  logs only) and the quarters still waiting skip. A Forge SQL timeout can
  leave its statement running; the retry's deletes and the primary keys make
  that safe. Both pages poll every 5 seconds while a load runs.
  `loansPerMonth` can be lowered if storage or time is tight.
- **Setup on install, from a queue.** A resolver has 25 seconds and Forge SQL
  allows 25 DDL statements a minute, so the install and upgrade trigger only
  queues a `MIGRATE_SCHEMA` job on `credenza-jobs`. Its consumer (15 minutes,
  one migration at a time per installation) runs core's migrations with
  `migrationRunner`, retrying every 20 seconds while the DDL limit catches up,
  and records the last migration's name in Forge KVS (`storage:app`), which
  exists before any table does. A page is READY when that name is this
  version's last migration; until then it shows "n of 9 tables" from
  `SHOW TABLES`. Forge sends the upgrade event only for a major version, so a
  page that finds setup unfinished and nothing queued in 16 minutes queues the
  migration itself. The admin page's writes check Administer Jira as the user
  (`/rest/api/3/mypermissions`, `read:jira-work`), because a resolver can be
  called without the page. Confluence is an optional product of the same
  installation, so it shares the database.
- **Human approval before writes.** A follow-up Jira issue always goes
  through an approved `finding_action`, and only the project, issue type,
  title and description reach Jira: the project and issue type from the saved
  follow-up project, read again from Jira on each approval; the text as the
  approver sent it, tidied and capped (255 and 5,000 characters), as ADF text.
  The account comes from the platform, never the request. The only other write outside the
  app's own tables is the sample content below, which a Jira admin confirms.
- **Sample policy pages and tickets (D2).** On a demo site the Explain step
  needs something to find, so Credenza admin has "Sample policy pages and
  tickets". The admin picks a Confluence space (or leaves the pages out when
  Confluence isn't connected) and a Jira project, reads what will be made,
  and confirms. Credenza writes one page per policy version from the
  generator's `POLICIES` (when it took effect, what it changed, the
  debt-to-income caps by band and channel, the expected income verification),
  titled `Underwriting policy UL-v3`, one credit committee decision page per policy version (Phase 5,
  task 4: decided the month before the policy took effect, what was approved in the policy page's own
  change lines, and the reasons and conditions `config.ts` gives the story, titled
  `Credit committee decision: UL-v3`), and one Task per exception booked under
  the newest policy (339 on the default book), labelled with its exception
  number and `credenza-sample`. Everything is created as the admin
  (`asUser`), so Jira's and Confluence's own permissions apply. The page
  calls the resolver a step at a time, the pages first, then 25 tickets a
  step through Jira's bulk create (50 a step took 21 to 25 seconds on the
  dev site), so no call nears the resolver's 25 seconds and a
  stopped run picks up where it was. Nothing is made twice: a page is looked
  up by its exact title (CQL), and Confluence refuses a second page with the
  same title; a ticket by its label, and the exception numbers already made
  are kept in Forge KVS, because Jira's search lags a create by seconds. The
  pages aren't labelled, because a label needs a fifth scope; the title
  carries the version.
- **Follow-up project.** Approved follow-ups become issues in a Jira project
  that already exists: Credenza creates no project. Credenza admin has a
  "Follow-up project" step, between the synthetic book and the sample
  content, where a Jira admin picks a project they can create issues in and
  one of its standard issue types (Task when it has one; no sub-tasks or
  epics), and saves. The server checks Administer Jira, reads the project
  again from Jira as the admin, checks the issue type is one of its standard
  types and asks Jira whether the admin may create issues there
  (`mypermissions`, `CREATE_ISSUES`). Only the project key and issue type id
  are read from the request; the ids and names stored come from Jira, in one
  Forge KVS entry (`credenza:follow-ups`) with who saved it and when. Saving
  again replaces it; issues already created stay where they are. A site with
  no such project gets "There is no Jira project you can create issues in.
  Create one in Jira, then come back here."

## Open questions

- Teamwork Graph API access is in Preview and limited to curated queries. The
  Explain step works from plain Jira and Confluence search; the Related work section
  adds the graph and says so plainly when it doesn't answer.
- Free developer sites do not show Rovo chat, so the demo needs a site with
  Rovo enabled.
- A Teamwork Graph connector (`graph:connector`) could publish findings to the
  graph. It is optional and must not carry loan-level financial data.
