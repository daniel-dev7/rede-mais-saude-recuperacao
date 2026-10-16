#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
db_container="rede-cancelados-tests-$$-$RANDOM"
trap 'docker rm -fv "$db_container" >/dev/null 2>&1 || true' EXIT
# Senha fictícia, banco efêmero sem rede e sem portas expostas.
docker run -d --network none --memory 512m --cpus 1 --name "$db_container" \
  -e POSTGRES_PASSWORD=synthetic-test-only postgres:17 >/dev/null
db_ready=false
for attempt in {1..30}; do
  if docker exec "$db_container" pg_isready -U postgres >/dev/null 2>&1; then db_ready=true; break; fi
  sleep 1
done
if [[ "$db_ready" != true ]]; then echo 'PostgreSQL de testes não ficou pronto.' >&2; exit 1; fi
for sql_file in tests/helpers/cancelled-db-bootstrap.sql \
  supabase/migrations/20261016200000_imported_cancelled_appointments.sql \
  tests/cancelled-appointments-database.sql; do
  docker exec -i "$db_container" psql -U postgres -v ON_ERROR_STOP=1 < "$sql_file"
done
