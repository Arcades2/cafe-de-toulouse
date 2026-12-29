# Mocks decisions

Why the code does what its names cannot say, by file.

- `src/mocks/start.server.ts`: only the listed values of `APP_ENV` mock
  third-party APIs. Fail-closed: any other value, absent or unknown
  included, reaches the real APIs. MSW and the handlers are imported only
  then, so production never loads them.
- `e2e/refuse-msw.ts`: makes any import of MSW fail in a server started with
  it, which proves that production does without.
