PROJECT_NAME = cdt
STUDIO_PID_FILE = .prisma-studio.pid

.PHONY: install run down shell check format lint build typecheck db-generate db-push db-migrate db-seed

install:
	@echo "Installing npm packages..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) run --rm app npm ci

run: down
	@echo "Starting services..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) up -d --remove-orphans
	@echo "Starting Prisma Studio..."
	@npm run db:studio -- --port 5555 --browser none > /tmp/cdt-prisma-studio.log 2>&1 & echo $$! > $(STUDIO_PID_FILE)

down:
	@echo "Stopping services..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) down
	@if [ -f $(STUDIO_PID_FILE) ]; then \
		kill $$(cat $(STUDIO_PID_FILE)) 2>/dev/null || true; \
		rm -f $(STUDIO_PID_FILE); \
	fi

shell:
	@echo "Opening app container shell..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) exec app sh

check:
	@echo "Running checks..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) run --rm app npm run check

format:
	@echo "Formatting..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) run --rm app npm run format

lint:
	@echo "Running linter..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) run --rm app npm run lint

build:
	@echo "Building application..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) run --rm app npm run build

db-generate:
	@echo "Generating Prisma client..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) run --rm app npm run db:generate

db-push:
	@echo "Pushing database schema..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) run --rm app npm run db:push

db-migrate:
	@echo "Running Prisma migrations..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) run --rm app npm run db:migrate

db-seed:
	@echo "Seeding database..."
	docker compose --file './docker-compose.yml' --project-name $(PROJECT_NAME) run --rm app npm run db:seed

typecheck:
	@echo "Checking TypeScript..."
	npx tsc --noEmit
