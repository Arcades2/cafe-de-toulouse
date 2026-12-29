# Platform decisions

Why the code does what its names cannot say, by file.

- `src/lib/site-config.ts`: the site name is what a Derived app renames
  first: it shows in the header, the footer and the page title, and is not
  translated.
- `src/middleware/noindex.ts`: everything but production stays out of search
  engines (pre-production, local builds). Fail-safe: an unknown `APP_ENV` is
  not production.
- `src/platform/health.server.ts`: `src/server.ts` answers `/health` itself,
  before the router: the check needs neither a locale nor a CSRF check, and a
  monitor that calls it every minute would fill the log with `http.request`
  lines. The 5 s limit covers a Postgres that accepts the connection and never
  answers. A failure is a `warn`: the monitor sends the alert, and an `error`
  would send one to Sentry at every call.
- `src/platform/background.server.ts`: a task runs after the response, and
  the server waits for it before it exits. The task handles its own errors: a
  rejection it lets through is an unhandled rejection, not swallowed here.
- `src/platform/shutdown.server.ts`: Nitro calls `shutdown` when the server is
  told to stop, and `close` once no request is left. Tasks are awaited in
  `close`, since a request under way may still start one, but the 30 s run from
  `shutdown`. `process.exit` ends the process at once: the pool's idle
  connections would hold it for 10 s. Only a build does it: in development
  Vite owns the process.
- `src/node-server.ts`: Nitro bundles it apart from the app, with its own copy
  of what it imports. It imports `env` so that a missing variable stops the
  server at startup: Nitro loads the app itself on the first request.
  `gracefulShutdown` is explicit because Nitro's server skips it by default
  when `CI` is set, and otherwise allows 5 s.
- `src/platform/db/client.server.ts`: the pool lives as long as the process
  and is never closed: requests reuse its connections. A script that loads it
  (the seed) ends with `process.exit`.
- `src/platform/db/database.server.ts`: the pool's `error` event is a
  connection lost while idle (Postgres restarted). Without a listener Node
  ends the process. The pool drops that connection and opens another one for
  the next query, so it is a `warn`. Inside a transaction, Drizzle listens and
  rejects the transaction.
- `src/platform/env.server.ts`, the variables:
  - `DB_URL`: the Postgres connection string; the compose Postgres locally.
  - `IMAGES_DIR`: where the images are. Required, with no default: a server that
    was not told where must not start, and lose photos at the next deploy.
  - `RESEND_API_KEY`: picks the mailer: Resend when set, else SMTP
    (Mailpit in the compose).
  - `MAIL_FROM`: the sender, `Name <address>`; a domain verified on Resend
    in production. Required with `RESEND_API_KEY`.
  - `APP_ENV`: `production`, `preproduction` or `local`. A string rather than
    a picklist: an unknown value must run as not production, not crash.
  - `SITE_URL`: the app's public URL; the links of auth emails point there,
    and the CSRF check compares with its origin. Absent locally, where any
    localhost port is accepted.
  - `AUTH_SIGN_UP`: `false` closes sign-up; only existing accounts sign in.
  - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: both set turn on "Continue
    with Google": an OAuth client of the Google Cloud console, whose
    redirect URI is `<SITE_URL>/api/auth/callback/google`.
  - `SENTRY_DSN`: turns Sentry on. Public: the browser gets it too, frozen into
    its bundle by `vite.config.ts`.
- `scripts/commands/migrate.ts`: `drizzle-orm` applies every pending migration
  in one transaction; `drizzle-kit` stays out of the image. `migrations` is
  read from the working directory, `/app` in the image. `--pending` exits with
  20, so that a failure (1) is never taken for an answer. It logs through `log`,
  which blanks the values Postgres quotes in an error.
- `src/platform/command.server.ts`: a refusal is an answer to whoever runs the
  command, not an error to report. It ends with `process.exit`, since the pool's
  connection would hold the command for 10 s, but only once the background tasks
  settle: the report to Sentry is one of them.
- `scripts/commands/import-image.ts`: an `AppError` is a refusal, shown as its
  translated message.
- `scripts/commands/delete-image.ts`: a failed `afterCommit` effect is only
  logged, so the command looks at the disk before it says the image is deleted:
  files left behind are still served. `delete-orphaned-images` removes them
  later.
- `scripts/commands/delete-orphaned-images.ts`: `parseArgs` refuses any
  argument: a mistyped option must not delete.
- `scripts/commands/create-admin.ts`: better-auth's own admin API creates the
  account, called from the server without a request: a closed sign-up does not
  apply to it. The password is read from the terminal, never from an argument,
  which the shell's history and `ps` would show. It does not ask whether another
  admin exists: whoever can run it already reaches the database.
- `scripts/run-command.ts`: Vite loads a command from the source, as it does the
  seed, so that running one locally needs no image. It takes the command's name
  out of `process.argv`: the command reads its own arguments, as in the image.
- `vite.commands.config.ts`: a build apart, since Nitro bundles one server. It
  bundles every package, since what Nitro leaves in `server/node_modules`
  varies: a build with `SENTRY_AUTH_TOKEN` bundles Sentry and leaves none there.
  It writes under `.output/server/`, from where a command would still find a
  package forced there by `traceDeps`: `sharp`, whose native binary cannot be
  bundled, is one, and `ssr.external` leaves it out of the commands.
  The virtual modules of TanStack Start (`#tanstack-…`) exist in the app's build
  only; `external` lets a command import `auth`, whose use of Start's server
  functions never reaches them.
- `Dockerfile.production.dockerignore`: lists what the build reads rather than
  what it must not: a file with a secret cannot slip in.
- `docker-compose.yml`, `browsers`: an internal network. On `main` and
  `release/*` the image tested has the Sentry DSN in its browser code, and the
  errors of the tests must not reach Sentry.
- `scripts/db/reset.ts` drops and recreates the local database, and
  `make reset` replays every migration. It also empties `IMAGES_DIR`, whose
  images have lost their rows. It refuses any database but the compose one.
- `scripts/commands/seed.ts`: it goes through the app's own better-auth instance,
  which hashes the password as sign-in expects. The server's database is called
  `db` too, so the host says nothing about production: `APP_ENV` does, from a list
  of those allowed, since an unknown value is not production elsewhere.
- `scripts/db/strip-auth-relations.ts`: better-auth's CLI writes Drizzle 0.x
  relations (`relations()` from `drizzle-orm`), which Drizzle 1.0 no longer
  exports. Its adapter does not need them, so `make db-generate` drops them
  from the generated schema.
- `src/platform/sentry.server.ts`: the SDK is imported only with a DSN, which
  spares its loading without one. `defaultIntegrations` is a closed list:
  the SDK's own adds tracing, sessions and breadcrumbs, even at
  `tracesSampleRate: 0`. It leaves out `dedupeIntegration`, which would drop
  the same error met by the next request. `enableRuntimeChannelInjection` is off: it patches
  modules as they load, for spans the app does not record.
- `src/server.ts`: imports `sentry.server` first, to start it as early as
  possible. Its init awaits the SDK, so only the modules that depend on it (the
  logger, and whatever logs) are sure to load after.
- `src/client.tsx`: Start's default client entry, plus React's root error
  handlers, which only the caller of `hydrateRoot` can set. A component that
  fails only during SSR reaches Sentry as React's error 419, without its
  message; the server's log has it.
- `src/lib/error-reporting.ts`: shared by the server and the browser, so both
  send the same things.
- `vite.config.ts`: Sentry's plugin comes last and only with
  `SENTRY_AUTH_TOKEN`; its instrumentation of the app's code is off. Its
  `errorHandler` throws: by default a refused upload is only logged, and the
  release ships without source maps.
  `define` freezes what the browser reads of the environment, which it lacks.
  `traceDeps` copies MSW instead of bundling it: bundled, it misses its
  `.wasm` file and every page answers 500.
