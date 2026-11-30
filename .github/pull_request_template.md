## Summary

<!-- What changed and why, with a link to the issue or conversation that asked for it.
     Name the doc in docs/ it follows (architecture, data model, data sources). -->

## Testing

<!-- Pasted evidence, not "it works": the commands and their output, with counts.
     A change to apps/credenza/manifest.yml, a module, a scope, the agent's prompt or an action also
     needs a deploy to the development environment and a try on the dev site, and says whether a
     fresh install was tried (REVIEW.md). -->

- [ ] `npm run check` (from the root: lint, typecheck and tests for every workspace)
- [ ] `CREDENZA_TIDB_URL=mysql://root@127.0.0.1:4000 npm test`, when the schema, SQL or aggregates change
- [ ] `forge lint` (from `apps/credenza/`), when the manifest changes
- [ ] `forge deploy -e development` and a try on the dev site, with a screenshot when the UI changes

## Risk

<!-- The tier from REVIEW.md (Low, Medium or High) and the file that sets it.
     The highest tier touched wins; when unsure, go one tier up. -->

**Tier:**

- [ ] A new scope or egress domain has its reason here
- [ ] High tier only: `/security-review` run, and every finding answered below

## How to revert

<!-- Usually "revert this PR", plus anything extra: a migration that stays behind, a re-seed, or a
     key to rotate. -->

## Review findings

- [ ] Every review finding (the AI reviewer, `/security-review`, Pim) is fixed, or answered with a reason
