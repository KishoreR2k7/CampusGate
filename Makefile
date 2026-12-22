.PHONY: up down logs reset-db seed e2e migrate prod-up prod-down shell-server shell-db

up:
	docker compose up --build -d

down:
	docker compose down

logs:
	docker compose logs -f

migrate:
	docker compose exec -T server npm run migrate

seed:
	docker compose exec -T server npm run seed

e2e:
	docker compose run --rm e2e

prod-up:
	docker compose -f docker-compose.prod.yml up --build -d

prod-down:
	docker compose -f docker-compose.prod.yml down

reset-db:
	docker compose down -v
	docker compose up -d postgres
	@echo "Waiting for PostgreSQL to become healthy..."
	@until [ "$$(docker inspect -f '{{.State.Health.Status}}' $$(docker compose ps -q postgres))" = "healthy" ]; do sleep 2; done
	@echo "Running optional SQL seed files..."
	@for f in db/seed/*.sql; do [ -f "$$f" ] || continue; docker compose exec -T postgres sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < "$$f"; done
	docker compose up -d

shell-server:
	docker compose exec server sh

shell-db:
	docker compose exec postgres sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'
