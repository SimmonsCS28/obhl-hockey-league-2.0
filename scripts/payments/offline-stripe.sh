#!/usr/bin/env bash
# Always use a disposable project. No Stripe credentials or external payment endpoints.
set -euo pipefail
cd "$(dirname "$0")/../.."
project="obhl-stripe-fixture-$(openssl rand -hex 16)"
# Never reuse an operator's local or sandbox credentials for an offline test.
for name in PAYMENTS_DB_PASSWORD PAYMENTS_DEMO_PASSWORD JWT_SECRET INTERNAL_SERVICE_KEY; do
  value=$(openssl rand -hex 32)
  export "$name=$value"
done
unset value
signing=$(openssl rand -hex 32)
export PAYMENTS_SIGNING_SECRET="whsec_$signing"
unset signing
fixture() {
  docker compose -p "$project" --env-file /dev/null -f docker-compose.payments.yml \
    -f scripts/payments/fixture-compose.yml "$@"
}
trap 'fixture down -v' EXIT
fixture up -d --wait postgres
(
  cd backend/api-gateway
  method=reserveRetryRedirectVerifyReconcileAndBoundRecovery
  if [ -n "${OBHL_STRIPE_WALKTHROUGH:-}" ]; then method=walkthrough; fi
  OBHL_OFFLINE_STRIPE_TEST=true sh gradlew --no-daemon test --tests "*StripeGatewayTest.$method" --rerun-tasks
  # A skipped test would otherwise make the verification look green.
  python3 - <<'PY'
import xml.etree.ElementTree as ET
r = ET.parse("build/test-results/test/TEST-com.obhl.gateway.payments.StripeGatewayTest.xml").getroot()
assert int(r.attrib["tests"]) > 0 and r.attrib["skipped"] == "0"
PY
)
