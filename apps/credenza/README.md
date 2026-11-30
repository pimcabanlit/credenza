# Credenza Forge app

`@credenza/app`: the Forge app that puts Credenza in Jira. Phase 2 gives it its data: a Forge SQL
database per installation, created on install by a jobs queue, and an admin page that shows the
setup. The risk engine it calls is `@credenza/core` in `packages/core`, compiled into the bundle from
the workspace.

- `manifest.yml`: the modules (the global page, the admin page, `sql`, the install and upgrade
  trigger, the `credenza-jobs` consumer), the scopes (`storage:app`, `read:jira-work`), Jira required
  and Confluence optional, the real `app.id` and the `nodejs24.x` runtime.
- `src/index.ts`: exports the four handlers the manifest names.
- `src/resolvers/`: the global page's resolver (`index.ts`) and the admin page's (`admin.ts`).
- `src/shared/`: the contract between the resolvers and the pages.
- `src/lifecycle.ts`, `src/jobs/`, `src/setup/`: the schema migration, from the trigger or a page to
  the queue and its consumer, and the setup record in Forge KVS.
- `src/seed/`: "Load the synthetic book" on the admin page, its chunks on the queue (one cohort
  quarter each, one at a time) and the progress both pages show.
- `src/db/forge-sql.ts`: Forge SQL behind core's `SqlRunner`.
- `src/atlassian/admin.ts`: the Administer Jira check every admin write makes, as the user.
- `src/frontend/`: the UI Kit pages, `global-page.tsx` and `admin-page.tsx`.
- `test/`: Vitest, including the manifest against the code.

The app is an npm workspace of the repository, so install and check from the repository root:

```sh
npm ci
npm run check       # lint, typecheck and test, for every workspace
```

Forge commands run from this folder: `forge lint` after every manifest change, and `forge deploy`
and `forge install` only with Pim's go-ahead. See [docs/forge-setup.md](../../docs/forge-setup.md),
[Jira global page](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-global-page/)
and [Jira admin page](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-admin-page/).
