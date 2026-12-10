#!/usr/bin/env bash
# Always use a disposable project. No Stripe credentials or external payment endpoints.
set -euo pipefail
cd "$(dirname "$0")/../.."
project="obhl-stripe-fixture-$$"
fixture() {
  JWT_SECRET=unused INTERNAL_SERVICE_KEY=unused PAYMENTS_SIGNING_SECRET=unused docker compose -p "$project" --env-file /dev/null -f docker-compose.payments.yml \
    -f scripts/payments/fixture-compose.yml "$@"
}
trap 'fixture down -v' EXIT
fixture up -d --wait postgres
(
  cd backend/api-gateway
  OBHL_OFFLINE_STRIPE_TEST=true sh gradlew --no-daemon test --tests '*StripeGatewayTest' --rerun-tasks
  # A skipped test would otherwise make the verification look green.
  python3 - <<'PY'
import xml.etree.ElementTree as ET
r = ET.parse("build/test-results/test/TEST-com.obhl.gateway.payments.StripeGatewayTest.xml").getroot()
assert int(r.attrib["tests"]) > 0 and r.attrib["skipped"] == "0"
PY
)
