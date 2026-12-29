# Tests

## E2E tests drive the production image

`make test-e2e` builds the production image, starts its server and runs
`e2e/*.spec.ts` against it; `make test-image` does it on the image already
built. Never point them at the dev server or at a deployed site. One spec per
critical journey.

Why: this image is what ships, and the dev server differs from it (on-demand
compilation, dev-only code paths). It runs with the compose's `APP_ENV=local`.

```ts
// e2e/smoke.spec.ts
test("the home page renders", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: siteConfig.name }),
  ).toBeVisible();
});
```

The test runner runs in a container of the image, with the repo mounted in
`/repo` and the image's app untouched in `/app`; the browsers run in the
`playwright` service, which reaches the app through `exposeNetwork` and has no
access to the internet. The server
runs on its own database, `app_e2e`, which `e2e/global-setup.ts` recreates
and migrates once per run, and sends its emails to Mailpit. Tests never reset
it: each one creates its data with unique values (`uniqueAddress()`) and looks
only at it. A test that signs in calls `useOwnClientAddress(context)` of
`e2e/accounts.ts` in its `beforeEach`, which sends its own `X-Real-IP`, so the
rate limit counts each test apart.

A test about the server itself (its environment, its shutdown) starts another
one with the `startServer` fixture of `e2e/server.ts`, with its own variables,
and calls it with `fetch`. A test about a command of the image runs it with
`runCommand` (`e2e/image.ts`).

A test that needs a signed-in user creates one with `createAccount()` (a
verified user with a password, written to `app_e2e` by the factories of
`src/test/`; `createAccount(name, { role: "admin" })` for another role) and
signs in with `signInAs(page, user.email)`. Only
`auth.spec.ts` goes through sign-up and the verification email.

```ts
test.beforeEach(({ context }) => useOwnClientAddress(context));

test("a user changes their name", async ({ page }) => {
  const user = await createAccount("Ada Lovelace");
  await signInAs(page, user.email);
  …
});
```

## A spec takes `test` from `e2e/fixtures.ts`

Its `page.goto` and `page.reload` return once the page is hydrated: the root
sets `data-hydrated` on `<html>` after hydration, and the fixture waits for
it. Navigate in a test with them or by clicking, never interact with a page
another way before it hydrates. After a click that changes page, expect
something only the new page has before filling a field both pages have
(`Email`): the old page stays until the new one is loaded. A test that blocks the app's bundles
sets `test.use({ waitForHydration: false })`.

Why: a field filled before hydration is reset by it, and a click on a
server-rendered button does nothing yet. The test then fails one run in a
few, under load.

```ts
import { expect } from "@playwright/test";
import { test } from "./fixtures";
```

Check: `noRestrictedImports` on `e2e/**/*.spec.ts` in `biome.jsonc`.

## Deploy tests run the deploy command on a real Docker

`make test-deploy` builds the production image and runs
`deploy/test/*.test.ts` (`node:test`), one scenario per file, up to four at
once; `make test-deploy SCENARIO=busy` runs one. A scenario calls
`createServer(name)` (`deploy/test/server.ts`): a server of its own, with its
root directory, its Compose projects and a `main` branch. `publish()` commits to
that branch, or to the `release/*` one it is given, and makes the commit's image from the production one, with one more
migration or another command when the scenario needs a version that breaks. Like
on a real branch, the next versions keep that migration, until
`removeMigration()`.
`deploy()` runs `deploy/deploy.sh`; the site is asked through Caddy with
`request()`. `sql()`, `inspect()` and `request()` look at production unless told
`preproduction`. Scenarios run together, so no name may start with another's: some
look for their containers by prefix.

`github.test.ts` needs no server of that kind: it runs `deploy/github.sh` against an
SSH server in the tests' own container, with the real `remote.sh`.

Whatever a run creates carries the run's name, `cafe-test-deploy-<id>`, and
`deploy/test/run.sh` removes it, also after a failure or Ctrl-C. Never create
anything under another name, publish a port, or name an image a registry could
have. The app's images are never pulled: they are on the machine already.
`run.sh` downloads those of Postgres and Caddy before the first scenario, so that
none depends on a registry.

When a test fails, the `deploy.log` of its deploys that did not exit with 0 is
printed after it. The secrets in it are the tests' own.

Why: what a deploy leaves behind (the version that runs, the data, the requests
that waited) shows only on a real Docker, which other projects share.

```ts
const server = await createServer("ordinary");
const { code, output } = await server.deploy(
  "production",
  await server.publish(),
);
assert.equal(code, 0, output);
```

## The Playwright image matches `@playwright/test`

The `playwright` image tag in `docker-compose.yml` equals the
`@playwright/test` version in `package.json`. Bump both together.

Why: the server and the client must speak the same protocol version, and
the image carries the browsers that version expects.

```yaml
# docker-compose.yml
image: mcr.microsoft.com/playwright:v1.65.1-noble@sha256:…
# package.json
"@playwright/test": "1.65.1"
```

Check: `scripts/checks/versions.ts`, run by `make lint`.

## Vitest tests live in `src/test/`, which mirrors `src/`

The test of `src/<path>/<file>.ts` is `src/test/<path>/<file>.test.ts`, and it
imports the code through `@/`. The files at the root of `src/test/` are the
tools the tests share: factories, database, fake mailer.

Why: a folder of `src/` shows only the app's code, and a test is found from the
path of what it tests.

```
src/domain/posts/operations/publish-post.server.ts
src/test/domain/posts/operations/publish-post.server.test.ts
src/test/post-factory.ts
```

Check: outside `src/test/`, `noRestrictedImports` (`biome.jsonc`) refuses the
imports of `@/test/`.

## Never mock a module

Inject the dependency instead: a fake `Mailer`, MSW `mockServer.use(...)`
for an HTTP API (`docs/conventions/mocks.md`). The database is never mocked;
integration tests run on Postgres.

Why: a module mock tests the wiring the test wrote, not the code that ships.

```ts
mockServer.use(
  http.post(spamCheckUrl, () => HttpResponse.json({ spam: true })),
);
```

Check: `tooling/biome/no-vi-mock.grit` (`vi.mock`, `vi.doMock`).

## Integration tests run in a transaction that rolls back

Tests of `src/domain/` and `src/platform/db/` and the SMTP mailer's
test (on Mailpit) form the `integration` Vitest project (`vitest.config.ts`);
every other test is `unit` (no compose service, `make test-unit`). An
integration test takes `tx` from the `test` of `@/test/database`, passes it to
the readers and operations it tests, and creates its rows with the factories of
`src/test/` (`createUser(tx)`). Everything is rolled back after the test.

Why: tests stay independent without cleanup, on the real Postgres and the
real migrations: `src/test/global-setup.ts` migrates a template database with
`migrations` and clones it once per worker.

```ts
import { test } from "@/test/database";
import { createUser } from "@/test/user-factory";

test("publishes the post", async ({ tx }) => {
  const author = await createUser(tx);
  …
});
```

A transaction the tested code opens becomes a savepoint of the test's. To test
a rollback, call the operation in `tx.transaction(...)`, expect the rejection,
then read with `tx`.

Images are files, not rows: `IMAGES_DIR` is a temporary directory per test
file, deleted after it. Make the photos a test needs with
`src/test/image-files.ts`; never commit one.

An operation that takes `afterCommit` gets the one of `collectAfterCommit()`
(`@/test/after-commit`); `commit()` runs the effects it registered, and an
email they send is read back with `findEmail`.

```ts
const { afterCommit, commit } = collectAfterCommit();
await addComment(tx, afterCommit, commenter.id, input);
await commit();
expect((await findEmail(author.email)).Subject).toBe("New comment on “Notes”");
```
