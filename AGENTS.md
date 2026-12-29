# cafe-de-toulouse

TanStack Start app. Docker, make and git are the only host requirements: every
command runs in a container through `make`, the `app` one unless it says
otherwise.

## Commands

- `make dev`: install dependencies, then start the app on http://localhost:3000 with Postgres, and Mailpit on http://localhost:8025 (every email sent locally)
- `make down`: stop the containers
- `make install`: install dependencies from the lockfile
- `make lint`: Biome (lint and format check), then the versions, messages and comments checks, as CI runs them
- `make format`: apply Biome's fixes
- `make typecheck`: TypeScript
- `make test`: Vitest, unit and integration (on the compose Postgres and Mailpit)
- `make test-unit`: Vitest, unit tests only, without the database
- `make test-e2e`: build the production image, then run Playwright on it
- `make test-image`: the same tests, on the image already built
- `make test-deploy`: build the production image, then deploy throwaway versions of it on this machine's Docker with `deploy/deploy.sh`
- `make build`: production build, a Node server in `.output/`
- `make image`: build the production image, the one CI publishes
- `make start`: run the production image on the migrated local database, on http://localhost:3000 (stop `make dev` first)
- `make shell`: a shell in the `app` container
- `make db-generate`: regenerate better-auth's tables and write a migration for the schema's changes
- `make db-migrate`: apply the migrations to the local database
- `make import-image FILE=<path>`: import a JPEG, PNG or WebP into the local app and print its URLs
- `make delete-image ID=<id>`: delete an image from the local app, its files included
- `make delete-orphaned-images`: delete the local image folders of more than 24 hours that no image owns
- `make reset`: drop the local database, replay every migration and delete the local images
- `make db-seed`: fill an empty local database with an admin (`admin@example.com`, `admin password`) and made-up users
- `make rulesets`: apply `.github/rulesets/*.json` to the GitHub repo (runs on
  the host, needs `gh` logged in as admin)

CI (`.github/workflows/ci.yml`) runs the same targets; its `ci` job is the
check every protected branch requires. On `main` and `release/*`, the image it
tested is then published on GHCR, tagged with the commit's SHA, and deployed
(`docs/conventions/deploy.md`). `redeploy.yml` puts an old commit of `main` back.

Add a dependency inside the container (`make shell`, then `pnpm add <pkg>`):
versions are pinned exactly and must be ~3 days old (`pnpm-workspace.yaml`).

## Invariants

Each one fails `make lint`, unless marked otherwise.

- The Playwright image equals `@playwright/test`
  (`docs/conventions/dependencies.md`).
- The production image runs the same Node image as the dev one
  (`docs/conventions/dependencies.md`).
- Production and pre-production run the same Postgres image as `docker-compose.yml`
  (`docs/conventions/dependencies.md`).
- Only Caddy publishes ports on the server; fails `make test-deploy`
  (`docs/conventions/deploy.md`).
- Imports follow the layer direction, relative imports reach siblings
  only (`docs/conventions/imports.md`).
- Each `domain/` file imports only what its kind allows, and readers and
  operations receive their executor (`docs/conventions/domain.md`).
- An operation writes only its own Feature's tables; not tooled
  (`docs/conventions/domain.md`).
- Nothing imports zod: use Valibot (`docs/conventions/imports.md`).
- Message keys are prefixed snake_case and every locale has every key
  (`docs/conventions/i18n.md`).
- Code checks permissions, never role names (`docs/conventions/permissions.md`).
- Tests never mock a module (`docs/conventions/tests.md`).
- Code carries no comments, save tool directives and notes on a magic value;
  a ratchet on `scripts/checks/comments-baseline.json` (`docs/conventions/code.md`).
- Pre-production (`release/*`) never writes to production's database or images:
  `deploy/deploy.sh` gives it its own database, from a copy; fails
  `make test-deploy` (`docs/conventions/deploy.md`).
- Logs carry ids, never what a user typed; not tooled (`docs/conventions/logging.md`).

## The server

`docs/deployment.md` is the runbook of what is done by hand on the server: first
access, secrets, GitHub, first admin, pre-production, restoring a dump, rebuilding.

## Conventions

Read the file of each zone you touch, before writing code there.

Before changing a file, `grep -rn <its path> docs/decisions/`: each entry is
a decision the code holds that its names cannot say. Keep it true, or change
it with the code.

- `docs/conventions/code.md`: when writing TypeScript anywhere
- `docs/conventions/components.md`: when adding or splitting a file in `src/components/` or `src/ui/`, or styling one
- `docs/conventions/dependencies.md`: when adding a dependency, an image or an action, or changing `renovate.json`
- `docs/conventions/deploy.md`: when changing a file in `deploy/`, a workflow that deploys, or what the server keeps
- `docs/conventions/domain.md`: when adding or changing a file in `src/domain/`
- `docs/conventions/emails.md`: when adding or changing a file in `src/emails/`, or sending an email
- `docs/conventions/errors.md`: when throwing or catching an error, or showing one to the user
- `docs/conventions/forms.md`: when writing a form
- `docs/conventions/i18n.md`: when writing text a user reads, formatting a date or number, or sending an email
- `docs/conventions/imports.md`: when adding a file to `src/` or an import from another folder of `src/`
- `docs/conventions/logging.md`: when logging from server code
- `docs/conventions/middleware.md`: when adding or changing a file in `src/middleware/`, or writing a mutation
- `docs/conventions/mocks.md`: when mocking a third-party API, or adding a file in `src/mocks/`
- `docs/conventions/permissions.md`: when gating an action or a UI element on who the user is
- `docs/conventions/platform.md`: when reading configuration, changing the database schema, or adding a file in `src/platform/` or a command in `scripts/commands/`
- `docs/conventions/queries.md`: when adding a query, a mutation or a server function to a feature
- `docs/conventions/routes.md`: when adding or moving a file in `src/routes/`
- `docs/conventions/tests.md`: when adding or changing a test

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues using the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
