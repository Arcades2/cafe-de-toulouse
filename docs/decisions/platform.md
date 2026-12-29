# Platform decisions

Why the code does what its names cannot say, by file.

- `src/lib/site-config.ts`: the site name is what a Derived app renames
  first: it shows in the header, the footer and the page title, and is not
  translated.
- `src/middleware/noindex.ts`: everything but production stays out of search
  engines (pre-production, local builds). Fail-safe: an unknown `APP_ENV` is
  not production.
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
- `scripts/db/reset.ts` drops and recreates the local database, and
  `make reset` replays every migration; `scripts/db/seed.ts` fills it
  (`make db-seed`). Both refuse any database but the compose one, so they
  never run in production.
- `scripts/db/seed.ts`: the seed goes through the app's own better-auth instance, which hashes the
  password as sign-in expects, and which only Vite can load (the `@/`
  alias, `.tsx` email templates).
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
  `SENTRY_AUTH_TOKEN`; its instrumentation of the app's code is off.
  `define` freezes what the browser reads of the environment, which it lacks.
  `traceDeps` copies MSW instead of bundling it: bundled, it misses its
  `.wasm` file and every page answers 500.
