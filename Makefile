# Variables
BUN_IMAGE = oven/bun:1-alpine
NODE_IMAGE = node:22
PROJECT_NAME = vite-react-ts-starter

# Règles
.PHONY: init add add-dev run down lint tsc lint-fix test ci shadcn-add radix-ui-migrate

init:
	@echo "Installing bun packages..."
	docker run --rm -v "$$(pwd):/app" --workdir="/app" $(BUN_IMAGE) bun i

bun-shell:
	@echo "Opening bun container shell..."
	docker compose exec bun sh

run: down
	@echo "Starting services..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) up -d --remove-orphans

down:
	@echo "Stopping services..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) down

check:
	@echo "Running linter..."
	docker run --rm -v "$$(pwd):/app" --workdir="/app" $(NODE_IMAGE) npm run check

tsc:
	@echo "Running Typescript..."
	docker run --rm -v "$$(pwd):/app" --workdir="/app" $(NODE_IMAGE) npm run tsc

check-fix:
	@echo "Running linter..."
	docker run --rm -v "$$(pwd):/app" --workdir="/app" $(NODE_IMAGE) npm run check:fix

test:
	@echo "Running tests..."
	docker run --rm -v "$$(pwd):/app" --workdir="/app" $(NODE_IMAGE) npm run test

ci:
	@echo "Running tests..."
	./bin/act
