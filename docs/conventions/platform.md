# Platform

## `platform/env.server.ts` is the only reader of `process.env`

Read configuration from `env`; add a variable to its schema and to
`runtimeEnvStrict`.

Why: a missing or malformed variable fails at startup, with a typed value
everywhere else.

```ts
import { env } from "@/platform/env.server";

const level = env.LOG_LEVEL;
```

Check: `noProcessEnv` in `biome.jsonc`, off only for
`src/platform/env.server.ts`, and for the root `*.config.ts` files, `scripts/`
and `deploy/test/`, which run outside the app, save `scripts/commands/`, which
ships with it. Test infrastructure reads what the compose or
Vitest sets (`VITEST_POOL_ID`, `MAILPIT_URL`, `SMTP_URL`) under a
`biome-ignore`. The `.server`
suffix makes Start refuse the module in a client bundle.

## The environment is read when the server starts

`APP_ENV` says where the app runs: `production`, `preproduction` or `local`
(the compose). Read it as `env.APP_ENV`, or `isProduction`. Treat any other
value, absent included, as not production. `env.SITE_URL` is the app's public
URL, absent locally. `NODE_ENV` tells nothing: it is `"production"` in every
build.

The server refuses to start when a variable breaks `env`'s schema (missing,
malformed): `src/node-server.ts` loads it before it listens. The app itself
loads on the first request, so a rule checked elsewhere (`MAIL_FROM` with
`RESEND_API_KEY`) fails there.

Why: one build runs in production and in pre-production, and failing closed
keeps pre-production out of search engines and mocks out of production.

```ts
if (!isProduction) {
  setResponseHeader("X-Robots-Tag", "noindex");
}
```

Only what the browser needs is frozen by the build, since it has no
environment: `SENTRY_DSN` and `SENTRY_ENVIRONMENT`, which `vite.config.ts`
puts in `import.meta.env` for `src/client.tsx`.

Check: `e2e/server.spec.ts`.

## The server is a Node process built by Nitro

`make build` writes `.output/`, which needs no `node_modules` from the repo:
`node .output/server/index.mjs` serves the app and its assets on `PORT` (3000
by default). `src/node-server.ts` holds Nitro's server options and
`src/server.ts` the app.

A package that loads files next to its own code (a `.wasm`, a native binary)
breaks once bundled: add it to `traceDeps` in `vite.config.ts`, which copies it
to `.output/server/node_modules` instead.

Why: every page answered 500 when MSW was bundled without its `.wasm` file.

```ts
nitro({ traceDeps: ["msw*", "@mswjs/*", "sharp"] });
```

A command that needs such a package takes the same copy: list it in
`ssr.external` of `vite.commands.config.ts` too.

Check: the e2e tests run on this server (`docs/conventions/tests.md`).

## One image per commit, configured when it starts

`Dockerfile.production` builds what production and pre-production run: the
server, the commands and the migrations, in `/app`. `make image` builds it, and
`make start` migrates the local database, then serves the image on
http://localhost:3000.

Never put a secret or a value of one environment in it: the image is public, and
takes everything from its environment variables. The two exceptions are Sentry's
public values for the browser (below). A build secret is a `--mount=type=secret`,
never an `ARG`. A new file the build reads is added to
`Dockerfile.production.dockerignore`.

CI builds the image once, runs the e2e tests on it, and on `main` and
`release/*` publishes that same image, once `ci` has passed, as
`ghcr.io/arcades2/cafe-de-toulouse:<commit SHA>`. There is no `latest`.

Why: what was tested is what ships, and a commit names exactly one image.

```sh
docker run --env-file production.env ghcr.io/arcades2/cafe-de-toulouse:<sha>
```

Check: `scripts/checks/versions.ts` keeps its Node equal to the dev image's.

## A command of the image is a file of `scripts/commands/`

`scripts/commands/<name>.ts` is bundled with what it imports of the app (`@/`)
to `server/commands/<name>.mjs`. It reads `env` and writes through `log`, as the
server does, so it needs the server's environment. What its caller asked
for (the URLs of an imported image) goes to stdout as plain text, not to `log`,
which `LOG_LEVEL` can silence.

It runs in `runAndExit` (`@/platform/command.server`), which ends every command
the same way: a `CommandRefusal`, or an argument `parseArgs` does not know, is
written to stderr as it is; any other error is logged as `failureEvent`. Both exit
with 1, once Sentry has the error. Never call `process.exit` in a command: set
`process.exitCode`.

Locally, `pnpm command <name>` runs the same file from the source, in the app
container.

Why: an operation on the server needs only the image, with neither the repo nor
its dev tools. A command that exits at once loses the report of its own failure.

```sh
docker run --env-file production.env <image> node server/commands/migrate.mjs
```

Check: `e2e/commands.spec.ts`.

## `/health` says whether the app and its database answer

`GET /health` answers 200 `ok` when Postgres answers a query within 5 s, and 503
`unavailable` otherwise. Never add a detail to it: it is public. The reason is in
the log (`health.database_unreachable`).

Why: the deploy and the uptime monitor ask one question, and an answer that
names a host or a version helps an attacker.

Check: `e2e/health.spec.ts`.

## One database client, one `Db` and one `Tx`

`db` (`@/platform/db/client.server`) is a node-postgres pool on `DB_URL`,
through `drizzle-orm/node-postgres`: the same driver locally, in tests and in
production, on any Postgres. Type executors as `Db` or `Tx` from
`@/platform/db/database.server`, never as a driver's own type. The pool lives
at module level and is never closed.

Why: what runs locally is what runs in production, and code that only knows
`Db` and `Tx` takes a pool or a transaction alike; closing the pool would
break every later request.

```ts
import type { Db, Tx } from "@/platform/db/database.server";

export function listComments(executor: Db | Tx, postId: string) { … }
```

## Tables are snake_case, with ids from `generateId`

Declare a table with `snakeCase.table` (Drizzle 1.0 has no global `casing`),
in one file per group of tables under `src/platform/db/schema/`. Its primary
key is a `uuid` filled by `generateId` (UUID v7), never by `uuidv7()` in SQL.
better-auth's tables (`schema/auth.ts`) are the exception: its CLI generates
them, and better-auth fills their ids with UUID v4 (`generateId: "uuid"`).

Why: v7 ids sort by creation time and stay at the end of the index. A custom
id function in better-auth would make its ids `text` and drop the
deterministic ids that keep its verification rows single use.

```ts
export const post = snakeCase.table("post", {
  id: uuid().primaryKey().$defaultFn(generateId),
  authorId: uuid()
    .notNull()
    .references(() => user.id),
});
```

## A column's limit is a constant of its schema file

A limit the database enforces (a `varchar` length) is an exported constant
of the table's file, `postTitleMaxLength` next to
`varchar({ length: postTitleMaxLength })`. The Feature's `schemas.ts`
imports it for the server functions' schemas and re-exports it for the
forms, since components never import `platform/`.

Why: the database, the server functions and the form refuse the same title
from one number. In a hexagonal layout the domain would own the constant and
the infrastructure import it; here `platform/` imports only `lib/`, so the
constant lives with the column and the domain reads it from there.

```ts
// src/platform/db/schema/posts.ts
export const postTitleMaxLength = 120;
export const post = snakeCase.table("post", {
  title: varchar({ length: postTitleMaxLength }).notNull(),
});
```

## Schema changes ship as committed migrations

Change the schema, then `make db-generate`: it regenerates better-auth's
tables and writes a SQL migration under `migrations/`. Commit it.
`make db-migrate` applies it locally. `make reset` drops the local database
and replays every migration. Never `drizzle-kit push`, and never run
`make db-migrate` against a hosted database: there, the image's `migrate`
command applies them, every pending one in a single transaction, so a statement
Postgres refuses in a transaction (`create index concurrently`) cannot be used.
`migrate --pending` applies nothing and exits with 0 when none is pending, 20
when some are, anything else when it could not tell.

Once `main` has deployed a migration to production, never regenerate it:
write a new one.

Why: every database runs exactly the SQL that was reviewed, and integration
tests migrate with the same files.

```sh
make db-generate
make db-migrate
```

Check: `e2e/migrate.spec.ts`, for the image's command.

## Pre-production never touches production's database

A `release/*` branch is deployed as pre-production (`APP_ENV=preproduction`).
It runs on its own Postgres, filled by `deploy/deploy.sh` with a copy of
production's data, which the script only reads (`docs/conventions/deploy.md`). Its
Compose file sets its `DB_URL` and empties the mail variables: the copy holds real
users' addresses. The script refuses production's `BETTER_AUTH_SECRET`.

Why: a release's migrations are tried away from production, so one that fails
or destroys rows does it there.

Check: `deploy/test/preproduction.test.ts`.

## The seed fills an empty database, never production

`make db-seed`, the `seed` command of the image, creates an admin to sign in with (`admin@example.com`,
`admin password`) through better-auth's API, which hashes the password,
and made-up users from `drizzle-seed`, the same on every run. It needs a
database without users (`make reset` first), refuses any database outside compose,
and runs only when `APP_ENV` is `local` or `preproduction`: absent or unknown, it
refuses. The deploy runs it in pre-production while production is empty
(`docs/conventions/deploy.md`). Tests never use it: they write their
rows with the factories of `src/test/`.

Why: a fresh clone gets an admin and a list to page through in one command,
and made-up accounts, whose password is public, must never reach production.

```sh
make reset
make db-seed
```

Check: `e2e/seed.spec.ts`.

## Images live in `IMAGES_DIR`, outside the container

`IMAGES_DIR` is required: the directory that holds one folder per Image, writable
by uid 1000 (`node`). Mount a directory of the server there: what is written
inside the container is lost at the next deploy. The compose mounts a volume,
`images-data`, which `make reset` empties; `make import-image FILE=<path>`
fills it. On a server, mount the file to import:

```sh
docker compose run --rm --volume ./photo.jpg:/tmp/image:ro <app> \
  node server/commands/import-image.mjs /tmp/image
```

`node server/commands/delete-image.mjs <id>` deletes an image, its files
included. `node server/commands/delete-orphaned-images.mjs` deletes the folders
that failed saves left: older than 24 hours, and absent from the database. It
prints their ids, and touches nothing else in `IMAGES_DIR`. Both exit with 1 when
something was not deleted. Locally: `make delete-image ID=<id>` and
`make delete-orphaned-images`. When restoring a backup, restore the database
before running the second one: it would take the restored images for orphans.

Files of an image are created or removed, never rewritten: pre-production's
images are hard links to production's.

Why: the images must outlive every version of the app (ADR 0009).

Check: `e2e/images.spec.ts` for the commands and the route; nothing checks the
mount.

## Work after the response goes through `runInBackground`

`runInBackground(task)` (`@/platform/background.server`) lets a promise run
after the response and keeps track of it. When the server is told to stop
(`SIGTERM`), it refuses new requests, finishes those under way, waits for the
running tasks, then exits: 30 s at most in all, after which what still runs is
abandoned and logged (`app.background_tasks_abandoned`). The task handles its
own errors.

Why: an email or an `afterCommit` effect must not delay the response, and a
bare floating promise is cut off when a deploy stops the server.

```ts
runInBackground(
  sendDigest().catch((error) => log.error("digest.send_failed", error)),
);
```

Check: `src/test/platform/background.server.test.ts` and
`e2e/server.spec.ts`; nothing catches a bare promise.

## One `Mailer`, chosen by the env

`Mailer.send({ to, subject, html, text })` sends a rendered message. Two
adapters implement it: `createResendMailer` (Resend's HTTP API) when
`RESEND_API_KEY` is set, which requires `MAIL_FROM`, and `createSmtpMailer`
(Nodemailer) when `SMTP_URL` is set, which the compose points at Mailpit. With
neither set, the app starts and every send fails with a logged error. Code
sends through `sendEmail` (`docs/conventions/emails.md`), never an adapter.

Why: locally nothing should reach a real inbox. One interface keeps the rest of the app
unaware of which one runs.

```sh
# production
RESEND_API_KEY=re_…
MAIL_FROM="My app <noreply@example.com>"
```

## Auth needs its secret in every environment

`BETTER_AUTH_SECRET` (32 characters or more, `openssl rand -hex 32`) signs
better-auth's cookies and tokens: the app does not start without it. Set a
different one per environment; the compose sets a local one.
`AUTH_SIGN_UP=false` closes sign-up.

Why: a secret shared between pre-production and production would let a cookie
signed on one be trusted by the other.

```sh
# one value per environment
BETTER_AUTH_SECRET=…
```

Sign-up closed, `node server/commands/create-admin.mjs <email> <name>` creates an
admin whose address counts as verified. It asks for the password twice, in the
terminal, and refuses an address that has an account. Never let a command take a
password as an argument.

Check: `e2e/create-admin.spec.ts`.

## Google sign-in turns on with its two variables

`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, from an OAuth client of the
Google Cloud console, turn on "Continue with Google" on the sign-in and
sign-up pages; with either one missing, the button is not shown. Register
`<SITE_URL>/api/auth/callback/google` as a redirect URI of the client, one per
URL that offers it.
`AUTH_SIGN_UP=false` closes Google sign-up too. The compose sets neither, and
the e2e tests never use Google.

Why: Google refuses a redirect URI it does not know. Leave the variables unset
where the URL is not registered rather than show a button that fails.

```sh
# production
GOOGLE_CLIENT_ID=….apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=…
```

## Sentry turns on with `SENTRY_DSN`

With `SENTRY_DSN` set, errors are sent to Sentry from the server and the
browser; without it the SDK is not even loaded, and the client bundle has
none of it. Set it for the build and for the server: the server reads it when
it starts, the client gets it frozen at build time. The Sentry environment is
`APP_ENV` on the server and `SENTRY_ENVIRONMENT`, read by the build, in the
browser: give both the same value.

Never call the SDK outside `src/platform/sentry.server.ts` and
`src/platform/sentry.client.ts`. Server code reports by logging:
`log.error` sends its error (`docs/conventions/logging.md`). In the browser,
React's root error handlers and the global handlers do it. An uncaught
exception or an unhandled rejection of the server process is sent too, with no
log line. An error the app expects (`AppError`, `redirect`, `notFound`) is not sent from the browser.

An event carries the error, its stack and, from the browser, the page's URL;
one sent by `log.error` also has the event name, the request id and the user
ids. `scrubEvent` (`src/lib/error-reporting.ts`) removes query strings, email
addresses, a failed query's parameters, the value a Postgres error quotes and
the copy of a thrown object. It cannot know every message: never put what a
user typed in an error's. No tracing, no replay, no breadcrumbs, no session.

Source maps are uploaded, then deleted from the build, only when
`SENTRY_AUTH_TOKEN` is set, with `SENTRY_ORG` and `SENTRY_PROJECT`; events then
carry their release, the commit. A refused upload fails the build. CI gives the
image's build the DSN, the organization and the project from the repo's Actions
variables, and the token from its secrets, on `main` and `release/*` only.

Why: one place decides what leaves for a third party. The event is sent
through `runInBackground`, so an error never delays the response; the SDK's
own `wrapFetchWithSentry` may hold it for up to 2 s.

```sh
SENTRY_DSN=https://…@….ingest.sentry.io/…   # build and server
SENTRY_ENVIRONMENT=production               # build only
SENTRY_AUTH_TOKEN=…                         # build only, secret
SENTRY_ORG=…
SENTRY_PROJECT=…
```

## An external API is one file that only speaks HTTP

A third-party API is `src/platform/<api>.server.ts`: its URL, exported for the
mocks, and one function per call, which sets a timeout, parses the answer with
Valibot and throws on anything unexpected. What a failure means for the user is
decided in the domain, not here.

Why: the mock and the caller share one URL, so MSW cannot miss a request; a
slow API fails within seconds instead of holding the request; and one Feature
may let the action through where another refuses it.

```ts
// src/platform/spam-check.server.ts
export async function isSpam(text: string): Promise<boolean> {
  const response = await fetch(spamCheckUrl, {
    …,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`The spam check answered ${response.status}.`);
  }
  return v.parse(verdictSchema, await response.json()).spam;
}
```

## A link that leaves the app is built with `siteUrl`

The link of an email is `siteUrl(path)` (`@/platform/site-url.server`), never
read from the request. Locally it points at `make dev`'s port.

Why: an `afterCommit` effect has no request left, and a forged `Host` header
must not end up in someone's inbox.

```ts
siteUrl(`/posts/${post.id}`);
```
