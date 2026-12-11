#!/usr/bin/env bash
# Only this run's random project can be started, inspected or torn down here.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [ "${GITHUB_ACTIONS:-}" != true ]; then
  echo 'CI only. Run smoke.py locally against your own fresh practice stack.' >&2
  exit 2
fi
project="obhl-pay-ci-$(openssl rand -hex 16)"
export PAYMENTS_CI_PROJECT="$project" COMPOSE_PROJECT_NAME="$project"
for name in PAYMENTS_DB_PASSWORD PAYMENTS_DEMO_PASSWORD PAYMENTS_SIGNING_SECRET JWT_SECRET INTERNAL_SERVICE_KEY; do
  value=$(openssl rand -hex 32)
  export "$name=$value"
done
unset value
dc() { docker compose -p "$project" --env-file /dev/null -f docker-compose.payments.yml "$@"; }
db() { dc exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U practice -d obhl_payments_demo "$@"; }
trap 'dc down -v' EXIT
dc up -d --build --wait --wait-timeout 180 gateway
python3 scripts/payments/smoke.py
dc stop gateway

# Exercise migration 003 against a populated volume, including a conflicting
# historical ledger. Only this disposable fixture ever removes the injected row.
schema=/schema/prototypes/payments
db -f "$schema/rollback_003.sql" -f "$schema/003_one_registration.sql"
db -f "$schema/rollback_003.sql"
db <<'SQL'
UPDATE payment_demo.offers SET kind='fee' WHERE code='winter';
INSERT INTO payment_demo.offers(code,season_id,label,kind,cents)
    SELECT 'replacement',season_id,label,'registration',cents FROM payment_demo.offers WHERE code='winter';
INSERT INTO payment_demo.attempts(id,user_id,offer,season_id,label,cents,currency,request_key,state,registration)
    SELECT gen_random_uuid(),user_id,'replacement',season_id,label,cents,currency,gen_random_uuid(),'pending','awaiting_payment'
    FROM payment_demo.attempts WHERE offer='winter' AND state='paid';
SQL
if error=$(db -f "$schema/003_one_registration.sql" 2>&1); then
  echo 'Migration accepted duplicate registrations' >&2
  exit 1
fi
[[ "$error" == *'Conflicting season registrations'* ]]
db <<'SQL'
DO $$ BEGIN
    IF (SELECT count(*) FROM payment_demo.attempts WHERE registration IS NOT NULL AND state IN ('pending','paid')) <> 2
        OR NOT EXISTS (SELECT FROM payment_demo.receipts)
        OR to_regclass('payment_demo.one_active_registration') IS NOT NULL THEN
        RAISE EXCEPTION 'Migration failure changed the fixture';
    END IF;
END $$;
DELETE FROM payment_demo.attempts WHERE offer='replacement';
DELETE FROM payment_demo.offers WHERE code='replacement';
UPDATE payment_demo.offers SET kind='registration' WHERE code='winter';
SQL
db -f "$schema/003_one_registration.sql" -f "$schema/rollback_003.sql" \
   -f "$schema/rollback_002.sql" -f "$schema/rollback.sql" \
   -f "$schema/001_payments.sql" -f "$schema/002_stripe_test.sql" \
   -f "$schema/003_one_registration.sql" -f "$schema/fixtures.sql"
echo 'PASS isolated migrations, duplicate rejection, intact history, rollback and fresh bootstrap'
