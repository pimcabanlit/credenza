# Forge setup

The Forge app has to be registered by its owner. An app ID is issued by
`forge create` and must never be made up or copied from somewhere else.

## One-time steps for the app owner

1. Install the Forge CLI: `npm install -g @forge/cli`.
2. Log in: `forge login`. This asks for your Atlassian email and an API token
   from https://id.atlassian.com/manage-profile/security/api-tokens. Type them
   into the CLI only. Never paste a token into a chat, an issue, a commit or a
   file in this repository.
3. Create the app in a new folder at the repository root:
   ```sh
   forge create        # name: credenza, template: a blank Jira UI Kit app
   ```
   This registers the app and writes `manifest.yml` with the real `app.id`.
4. Merge in the modules from [forge/manifest.draft.yml](forge/manifest.draft.yml),
   checking each one against the current manifest reference, then run
   `forge lint` until it is clean.
5. Deploy to the development environment and install on your own site:
   ```sh
   forge deploy
   forge install       # pick your Jira site
   ```
   Rovo chat is not available on free developer sites, so use a site with Rovo
   enabled for the agent.
6. For the Codegeist submission, deploy to production and set Distribution to
   "Sharing" in the developer console to get an install link.

Steps 5 and 6 change live sites, so they are done by the app owner, or by an
assistant only with the owner's explicit go-ahead and a confirmed target.

## Where the code will go

```
apps/credenza/          created by forge create
  manifest.yml
  src/resolvers/        page resolver functions, calling @credenza/core
  src/actions/          Rovo actions, calling the same functions
  src/seed/             async consumer that loads the synthetic book
  src/frontend/         UI Kit page
```
