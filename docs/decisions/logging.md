# Logging decisions

Why the code does what its names cannot say, by file.

- `src/platform/logger.server.ts`: no `pid` nor `hostname`: one process
  runs per environment, and a container's hostname is random.
- `src/domain/auth/instance.server.ts`: better-auth writes sentences, the
  one exception to "ids only"; some carry the user's address, which
  `redactEmails` removes.
- `src/platform/logger.server.ts`: `log.error` reports to Sentry, so
  server code has one call to make. It reports whatever `LOG_LEVEL` is.
- `src/middleware/log-request.server.ts`: every log line of a request carries
  its request id, always generated here, and each request logs one
  `http.request` line.
