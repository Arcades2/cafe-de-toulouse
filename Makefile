# Every target wraps docker compose, so the host needs only Docker, make and
# git, and CI calls the same targets. A target that runs project code calls
# one package.json script; install, dev, down, shell, image and start drive pnpm,
# compose or the production image; test-deploy, a script that drives Docker.
# rulesets is the exception: it runs on the host and needs gh, logged in.
COMPOSE = docker compose
# CI passes through when set, so tools see they run on GitHub Actions.
RUN = $(COMPOSE) run --rm --no-deps -e CI app
# The same, with the db service started and healthy first.
RUN_DB = $(COMPOSE) run --rm -e CI app
# The production image, with the db and mailpit services.
RUN_IMAGE = $(COMPOSE) run --rm

.PHONY: install dev down shell build image start lint format typecheck test test-unit test-e2e test-image test-deploy db-generate db-migrate db-seed import-image delete-image delete-orphaned-images reset rulesets

install:
	$(RUN) pnpm install --frozen-lockfile

dev: install
	$(COMPOSE) up --remove-orphans

down:
	$(COMPOSE) --profile '*' down

shell:
	$(RUN) bash

build:
	$(RUN) pnpm build

# The production image, as CI builds it but without Sentry.
image:
	$(COMPOSE) build production

# Runs the production image on the local database, once migrated, on
# http://localhost:3000. Not next to `make dev`: they share the port.
start: image
	$(RUN_IMAGE) production node server/commands/migrate.mjs
	$(RUN_IMAGE) --publish 3000:3000 production

lint:
	$(RUN) pnpm lint

format:
	$(RUN) pnpm format

typecheck:
	$(RUN) pnpm typecheck

# Unit and integration tests; integration tests run on the db service.
test:
	$(RUN_DB) pnpm test

test-unit:
	$(RUN) pnpm test:unit

# Builds the production image, then tests it.
test-e2e: image test-image

# The e2e tests on the production image already built. The runner works inside
# the image, with the repo mounted beside the app: it serves the image's app on
# its own database and drives the browsers of the playwright service. Emails
# land in Mailpit.
test-image:
	$(COMPOSE) up --detach --wait playwright
	$(RUN_IMAGE) -e CI --volume "$(CURDIR):/repo" --workdir /repo production node --run test:e2e

# Deploys throwaway versions of the production image with deploy/deploy.sh, on
# this machine's Docker, under names of their own and without publishing a port.
# `make test-deploy SCENARIO=busy` runs deploy/test/busy.test.ts alone.
test-deploy: image
	./deploy/test/run.sh "$$($(COMPOSE) config --images production | grep -e '-production$$')" $(SCENARIO)

# Regenerates better-auth's tables, then writes a migration for whatever the
# schema changed. Never `drizzle-kit push`.
db-generate:
	$(RUN) pnpm db:generate

db-migrate:
	$(RUN_DB) pnpm db:migrate

# Fills the local database with an admin (admin@example.com, "admin
# password") and made-up users. Needs an empty database: `make reset` first.
db-seed:
	$(RUN_DB) pnpm command seed

# Imports the image FILE, from anywhere on the host, and prints its URLs.
import-image:
	@test -f "$(FILE)" || { echo "Usage: make import-image FILE=<path of an image>" >&2; exit 1; }
	$(COMPOSE) run --rm --volume "$$(realpath "$(FILE)"):/tmp/image:ro" app pnpm command import-image /tmp/image

# Deletes the image ID, its row and its files.
delete-image:
	@test -n "$(ID)" || { echo "Usage: make delete-image ID=<id of an image>" >&2; exit 1; }
	$(RUN_DB) pnpm command delete-image "$(ID)"

# Deletes the image folders of more than 24 hours that the database does not
# know, and prints their ids.
delete-orphaned-images:
	$(RUN_DB) pnpm command delete-orphaned-images

# Drops the local database, replays every migration and empties the images'
# volume.
reset:
	$(RUN_DB) pnpm db:reset

rulesets:
	./scripts/rulesets.sh
