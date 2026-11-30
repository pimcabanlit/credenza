# Credenza Forge app

`@credenza/app`: the Forge app that puts Credenza in Jira, under Apps. Today it is still the
`forge create` global full page UI Kit example (a page that calls one resolver), moved to strict
TypeScript. The risk engine it will call is `@credenza/core` in `packages/core`.

- `manifest.yml`: the modules, the real `app.id` and the `nodejs24.x` runtime.
- `src/index.ts`: exports `handler`, the resolver function the manifest names.
- `src/resolvers/index.ts`: the resolver functions, defined with `makeResolver`.
- `src/shared/resolvers.ts`: the contract between the resolvers and the page.
- `src/frontend/index.tsx`: the UI Kit page. It calls the resolvers through `makeInvoke`.
- `test/`: Vitest.

The app is an npm workspace of the repository, so install and check from the repository root:

```sh
npm ci
npm run check       # lint, typecheck and test, for every workspace
```

Forge commands run from this folder: `forge lint` after every manifest change, and `forge deploy`
and `forge install` only with Pim's go-ahead. See [docs/forge-setup.md](../../docs/forge-setup.md)
and [Jira global page](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-global-page/).
