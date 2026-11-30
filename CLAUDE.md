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

- `docs/architecture.md`: the components, the investigation flow (notice, locate, explain, act),
  why each piece is there, open questions.
- `docs/data-model.md`: the data contract. Every field of the origination, monthly performance and
  event records, the investigation tables, and the metric definitions. A schema change updates it
  in the same PR.
- `docs/data-sources.md`: the public datasets the schema follows, what each one's terms allow, and
  what is never used.
- `docs/forge-setup.md`: the Atlassian and Forge setup. No secrets.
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
- Creating a Jira issue is the only write outside the app's own tables, and it always goes
  through a `finding_action` that a person approved (PROPOSED, then APPROVED or REJECTED; only
  APPROVED becomes an issue, created as that user).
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
# from the repository root
npm ci              # install exact versions from package-lock.json
npm run typecheck   # tsc, strict, for every workspace
npm test            # Vitest: schema, metrics, events, generator, drill-down and the planted-story checks
npm run summary     # generate the book and print the investigation for 2024 vs 2023

# from apps/credenza (not a workspace yet, so it has its own npm install)
npm run lint        # ESLint (the forge create template's config)
forge lint          # after every manifest change; needs the signed-in CLI, so CI can't run it
```

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm run typecheck` and `npm test` at the root on
the Node version in `.nvmrc`. It never deploys.

## Code layout

- `packages/core/`: `@credenza/core`, no Forge dependencies. `src/types.ts` (the loan data model),
  `src/generator/` (the seeded synthetic book: `config.ts` holds the parameters and the
  underwriting policies, including UL-v3, the demo story; `generator.ts`, `events.ts`,
  `summary.ts`), `src/metrics/` (`cdr.ts`, `pd.ts`, `portfolio.ts`: CDR, observed PD12, NPL, EAD,
  recovery and LGD, roll rates), `src/analysis/` (`segments.ts`, `drilldown.ts`: rate and mix
  decomposition, driver ranking, the drill-down and its thresholds; `aggregates.ts`: the cohort
  aggregates), `src/sql/schema.ts` (the Forge SQL migrations), `src/rng.ts` (the seeded random
  generator; the only randomness allowed), `scripts/portfolio-summary.ts`, and `test/`.
- `apps/credenza/`: the Forge app, as `forge create` made it from the global full page UI Kit
  template (JavaScript). `manifest.yml` holds the real `app.id` and the `nodejs24.x` runtime.
  Deployed to the development environment and installed on Pim's dev site.
- `docs/`: see Key documents.

## Conventions

- TypeScript, strict. Node.js 24, the same as the Forge runtime (`nodejs24.x`; see `.nvmrc`).
  Two-space indentation, LF line endings (`.editorconfig`).
- Never commit secrets, API tokens, `.env` files or anything from `.forge/`.
- Pim's PC is Windows on ARM. Give commands that work there, or say when one does not.
