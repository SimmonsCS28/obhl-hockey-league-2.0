#!/usr/bin/env bash
# Disposable CI runner only. Never reuse a developer's practice stack or credentials.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${GITHUB_ACTIONS:?Run smoke.py locally against your own fresh practice stack}"
umask 077
for key in JWT_SECRET INTERNAL_SERVICE_KEY PAYMENTS_SIGNING_SECRET; do
    printf '%s=%s\n' "$key" "$(openssl rand -hex 32)"
done > scripts/payments/.env
dc() { docker compose --env-file scripts/payments/.env -f docker-compose.payments.yml "$@"; }
trap 'dc down -v' EXIT
dc up -d --build --wait --wait-timeout 180 gateway
python3 scripts/payments/smoke.py
dc stop gateway
dc exec -T postgres psql -X -v ON_ERROR_STOP=1 -U practice -d obhl_payments_demo \
    -f /schema/prototypes/payments/rollback_002.sql \
    -f /schema/prototypes/payments/rollback.sql \
    -f /schema/prototypes/payments/001_payments.sql \
    -f /schema/prototypes/payments/002_stripe_test.sql \
    -f /schema/prototypes/payments/fixtures.sql
