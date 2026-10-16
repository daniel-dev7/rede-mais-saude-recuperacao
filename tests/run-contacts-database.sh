#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
db_container="rede-contacts-tests-$$-$RANDOM"
trap 'docker rm -fv "$db_container" >/dev/null 2>&1 || true' EXIT
docker run -d --network none --memory 512m --cpus 1 --name "$db_container" -e POSTGRES_PASSWORD=synthetic-test-only postgres:17 >/dev/null
db_ready=false
for attempt in {1..30}; do
 if docker exec "$db_container" pg_isready -U postgres >/dev/null 2>&1; then db_ready=true; break; fi
 sleep 1
done
if [[ "$db_ready" != true ]]; then echo 'PostgreSQL de testes não ficou pronto.' >&2; exit 1; fi
docker cp supabase/migrations/20261016220000_unified_contacted_patients.sql "$db_container:/tmp/contacted-migration.sql" >/dev/null
for sql_file in tests/helpers/cancelled-db-bootstrap.sql tests/helpers/contacts-db-bootstrap.sql \
 supabase/migrations/20261013140000_quote_recovery.sql \
 supabase/migrations/20261013175649_quote_kanban_status.sql \
 supabase/migrations/20261015110728_imported_quotes.sql \
 supabase/migrations/20261016200000_imported_cancelled_appointments.sql \
 supabase/migrations/20261016220000_unified_contacted_patients.sql \
 supabase/migrations/20261016220000_unified_contacted_patients.sql \
 tests/contacted-migration-reexecution.sql tests/contacted-patients-database.sql; do
 docker exec -i "$db_container" psql -U postgres -v ON_ERROR_STOP=1 < "$sql_file"
done
