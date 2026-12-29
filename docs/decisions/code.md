# Code decisions

Why the code does what its names cannot say, by file.

- `scripts/checks/messages.ts`: every message key is flat snake_case with
  a prefix (`auth_sign_in_title`), and every locale has exactly the keys of
  the base locale. Run by `make lint`.
- `scripts/checks/versions.ts`: versions declared in two places agree: the
  Playwright image of `docker-compose.yml` and `@playwright/test`, and the Node
  images of `Dockerfile` and `Dockerfile.production`, digest included. Run by
  `make lint`.
