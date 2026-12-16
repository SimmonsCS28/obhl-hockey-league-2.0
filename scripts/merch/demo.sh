#!/usr/bin/env bash
# Fresh, synthetic PostgreSQL cluster and local-only processes. Never reuse an app database.
set -euo pipefail
cd "$(dirname "$0")/../.."
for bin in initdb pg_ctl psql createdb curl openssl java npm; do command -v "$bin" >/dev/null || { echo "Missing $bin" >&2; exit 1; }; done
umask 077
work=$(mktemp -d /tmp/obhl-merch.XXXXXXXX)
echo "Disposable cluster and logs in $work"
cleanup() {
    if [[ -n ${web:-} ]]; then kill "$web" 2>/dev/null || true; fi
    if [[ -n ${api:-} ]]; then kill "$api" 2>/dev/null || true; fi
    if [[ -f "$work/db/postmaster.pid" ]]; then pg_ctl -D "$work/db" -m fast -w stop; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM
unset PGSERVICE PGHOSTADDR PGOPTIONS
export PGHOST=127.0.0.1 PGPORT=18432 PGUSER=merch_demo PGDATABASE=postgres
PGPASSWORD=$(openssl rand -hex 24)
export PGPASSWORD
printf '%s\n' "$PGPASSWORD" > "$work/password"
initdb -D "$work/db" -U "$PGUSER" --pwfile="$work/password" -A scram-sha-256 --encoding=UTF8 --locale=C > "$work/init.log"
pg_ctl -D "$work/db" -l "$work/postgres.log" -o "-h 127.0.0.1 -p 18432 -k $work" -w start
createdb obhl_merch_demo
export PGDATABASE=obhl_merch_demo
for file in database/migrations/*.sql database/prototypes/merch/up.sql; do
    psql -X -v ON_ERROR_STOP=1 -f "$file" >> "$work/migrations.log" 2>&1 || {
        echo "Failed $file. See $work/migrations.log" >&2; exit 1;
    }
done
DEMO_PASSWORD=$(openssl rand -hex 8)
export DEMO_PASSWORD
psql -X -v ON_ERROR_STOP=1 <<'SQL'
\getenv pass DEMO_PASSWORD
CREATE EXTENSION IF NOT EXISTS pgcrypto;
INSERT INTO users(username,email,first_name,password_hash)
SELECT name,name || '@example.invalid',label,crypt(:'pass',gen_salt('bf'))
FROM (VALUES ('skater','Sam'), ('counter','Kit')) AS demo(name,label);
INSERT INTO user_roles(user_id,role_id)
SELECT u.id,r.id FROM users u CROSS JOIN roles r WHERE u.username='counter' AND r.name='ADMIN';
SQL
export SPRING_DATASOURCE_URL=jdbc:postgresql://127.0.0.1:18432/obhl_merch_demo
export SPRING_DATASOURCE_USERNAME="$PGUSER" SPRING_DATASOURCE_PASSWORD="$PGPASSWORD"
export SPRING_PROFILES_ACTIVE=merch-demo SERVER_ADDRESS=127.0.0.1 SERVER_PORT=18400
export RESEND_API_KEY='' MEDIA_ROOT="$work/media" SPRING_JPA_SHOW_SQL=false
JWT_SECRET=$(openssl rand -hex 48)
INTERNAL_SERVICE_KEY=$(openssl rand -hex 32)
export JWT_SECRET INTERNAL_SERVICE_KEY
# No other services needed for store routes. Keep unrelated proxies on unused loopback ports.
export LEAGUE_SERVICE_URL=http://127.0.0.1:18401 GAME_SERVICE_URL=http://127.0.0.1:18402 STATS_SERVICE_URL=http://127.0.0.1:18403
(cd backend/api-gateway && bash gradlew --max-workers=2 bootJar)
"${JAVA_HOME:+$JAVA_HOME/bin/}java" -jar backend/api-gateway/build/libs/obhl-api-gateway-1.0.0.jar > "$work/gateway.log" 2>&1 &
api=$!
for _ in {1..90}; do
    kill -0 "$api" 2>/dev/null || { echo "Gateway failed. See $work/gateway.log"; exit 1; }
    if curl -fsS http://127.0.0.1:18400/api/v1/health >/dev/null 2>&1; then break; fi
    sleep 1
done
curl -fsS http://127.0.0.1:18400/api/v1/health >/dev/null
if [[ ${1:-} == --check ]]; then
    MERCH_DEMO_PASSWORD="$DEMO_PASSWORD" python3 scripts/merch/smoke.py
    kill "$api"
    wait "$api" || true
    unset api
    if psql -X -v ON_ERROR_STOP=1 -d postgres -f database/prototypes/merch/up.sql > "$work/guard.log" 2>&1; then
        echo "Database guard unexpectedly allowed postgres" >&2
        exit 1
    fi
    grep -q 'Use a disposable obhl_merch_demo database' "$work/guard.log"
    psql -X -v ON_ERROR_STOP=1 -f database/prototypes/merch/down.sql
    [[ $(psql -XAtc "SELECT to_regclass('merch_orders') IS NULL AND to_regclass('merch_lines') IS NULL") == t ]]
    psql -X -v ON_ERROR_STOP=1 -f database/prototypes/merch/up.sql
    echo "PASS disposable database guard, rollback and reapply"
    exit 0
fi
echo "Sign in as skater (member) or counter (admin) with the temporary password $DEMO_PASSWORD"
echo "Then visit http://127.0.0.1:18473/account/store"
unset DEMO_PASSWORD PGPASSWORD SPRING_DATASOURCE_PASSWORD JWT_SECRET INTERNAL_SERVICE_KEY
cd frontend
VITE_MERCH_DEMO=true OBHL_API_PROXY_TARGET=http://127.0.0.1:18400 node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 18473 --strictPort &
web=$!
wait "$web"
