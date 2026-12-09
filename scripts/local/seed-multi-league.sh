#!/usr/bin/env bash
set -euo pipefail
# Intentionally does not accept a database URL or a remote Docker context.
repo_root="$(cd "$(dirname "$0")/../.." && pwd)"
docker_bin="${OBHL_DOCKER_BIN:-docker}"
container="obhl-multileague-postgres"
[[ -z "${DOCKER_HOST:-}" || "$DOCKER_HOST" == unix://* ]] || { echo "Refusing remote DOCKER_HOST" >&2; exit 1; }
endpoint="$($docker_bin context inspect --format '{{.Endpoints.docker.Host}}')"
[[ "$endpoint" == unix://* || "$endpoint" == npipe:////./pipe/* ]] || { echo 'Refusing non-local Docker endpoint' >&2; exit 1; }
[[ "$($docker_bin inspect --format '{{index .Config.Labels "obhl.test"}}' "$container")" == multi-league ]] || { echo 'Local fixture container label missing' >&2; exit 1; }
{ printf "SET obhl.local_fixture = 'multi-league';\n"; cat "$repo_root/database/seeds/local_multi_league.sql"; } |
 "$docker_bin" exec -i "$container" psql -U obhl_admin -d obhl_db -v ON_ERROR_STOP=1
