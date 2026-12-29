# Code decisions

Why the code does what its names cannot say, by file.

- `scripts/checks/messages.ts`: every message key is flat snake_case with
  a prefix (`auth_sign_in_title`), and every locale has exactly the keys of
  the base locale. Run by `make lint`.
- `scripts/checks/versions.ts`: versions declared in two places agree, digest
  included: the Node image of `Dockerfile` with those of `Dockerfile.production`
  and `deploy/test/Dockerfile`, the Postgres image of `docker-compose.yml` with
  those of `deploy/production/` and `deploy/preproduction/`, and the Playwright
  image of `docker-compose.yml` with `@playwright/test` (the number only). Run by
  `make lint`.
