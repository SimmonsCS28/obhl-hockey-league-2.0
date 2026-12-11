# Optional Stripe sandbox Checkout

**Try it now.** [Open the interactive Stripe walkthrough](stripe-walkthrough.md) or [watch the recording](demos/payments/stripe-walkthrough/walkthrough.mp4). It runs without an account and uses a clearly labeled local checkout. The separate [official Stripe demo](https://checkout.stripe.dev/) shows the hosted design.

The [default rehearsal](payments.md) stays entirely local. This separate adapter can send synthetic checkout requests to an approved Stripe sandbox later. It supports one USD card payment per registration or fee. There is no live-payment switch. Resolving league ownership or an LLC does not by itself enable checkout.

**Evidence from December 10, 2026.** The actual Java HTTP adapter ran against a loopback server with synthetic credentials. The PostgreSQL, gateway, signature verification and browser were real. [This screenshot](demos/payments/stripe-fixture.png) shows that even a success return leaves registration pending until independently verified. Chrome intercepted navigation before any request reached Stripe. No Stripe account, network payment, hosted form, external callback, settlement or DaySmart change was exercised.

## Verify now without credentials

Run from the repository root with Java 21, Docker Compose v2, OpenSSL and Python 3. The script starts its own PostgreSQL on loopback port 18342 and runs the gateway on 18301. It generates a fresh database password, member password, JWT key, service key and offline signing secret per run. It removes its own volume on exit. Dependency downloads may need internet access.

```sh
bash scripts/payments/offline-stripe.sh
```

CI runs this separately from the default gateway tests. The [integration test](../backend/api-gateway/src/test/java/com/obhl/gateway/payments/StripeGatewayTest.java) replaces the network destination only inside JUnit. It checks the actual form, authorization, version, redirect, missing mock route, lost response and identical retry, signed delivery, duplicate delivery, retrieval disagreement, reconciliation, retry cutoff and late recovery. Additional gateway and browser utility tests reject live credentials, live results, redirects and untrusted destinations.

For the optional screenshot, run Vite in another terminal from `frontend` after `npm ci`:

```sh
VITE_PAYMENT_DEMO=true OBHL_API_PROXY_TARGET=http://127.0.0.1:18301 \
  npm run dev -- --host 127.0.0.1 --port 18374 --strictPort
```

With local Chrome installed, run the following from the repository root. Browser traffic is restricted to the local UI. The test intercepts the intended hosted URL and serves a synthetic confirmation inside the browser.

```sh
tools=$(mktemp -d)
npm install --prefix "$tools" playwright@1.65.2
NODE_PATH="$tools/node_modules" OBHL_CAPTURE_STRIPE_FIXTURE=true \
  OBHL_STRIPE_SCREENSHOT="$tools/stripe-fixture.png" bash scripts/payments/offline-stripe.sh
```

If resuming an existing 002 test ledger after separate approval, follow the [in-place upgrade instructions](payments.md#upgrade-an-existing-002-rehearsal-volume) first. Keep the existing project, key and volume. Startup requires the new season registration guard. Never use a new volume to bypass a conflicting registration or unresolved attempt.

## Activation checklist for a later approved pilot

1. Obtain Cole's PR approval and explicit permission for the external sandbox, credentials, outbound tests and callback infrastructure. Confirm ownership, the responsible entity, the operator and who can authorize refunds. Keep registration imports and DaySmart unchanged. Use a dedicated sandbox with synthetic records only.
2. Arrange a separately approved HTTPS relay for **only** `POST /api/v1/payments/webhook` to `http://127.0.0.1:18300/api/v1/payments/webhook`. Preserve the raw bytes and `Stripe-Signature`. Never expose the app, database or practice logins. Use a private, trusted workstation. Keep the generated practice logins and environment files private.
3. Configure a sandbox snapshot event destination for this account, without Connect. Subscribe only to `checkout.session.completed` and `checkout.session.expired`. Set its event API version to **2026-11-18.endive**. The adapter pins that same version on each request, taken from Stripe's official [create](https://docs.stripe.com/api/checkout/sessions/create) and [retrieve](https://docs.stripe.com/api/checkout/sessions/retrieve) examples checked on December 10. See [versioning](https://docs.stripe.com/api/versioning) and [signed webhooks](https://docs.stripe.com/webhooks). If the version is unavailable, stop and review compatibility before changing both sides.
4. Stop the mock stack with `dc down` to release port 18300. Start in a clean shell so exported credentials cannot override the files below. Generate a new set of local credentials specifically for the sandbox volume. Keep its ignored `scripts/payments/sandbox.env` separate from the mock environment and reuse it for this volume only. Copy the blank [sandbox example](../scripts/payments/stripe-test.env.example) to the ignored path below. Fill it locally with a dedicated `rk_test_` key permitted to create and retrieve Checkout Sessions, or an approved `sk_test_` key, plus the matching endpoint's `whsec_` signing secret. Never edit the tracked example with real values. Keep secrets out of Vite, screenshots, tickets, shell history and Compose output. Local Docker administrators can inspect container environment values.
5. Use the distinct Compose project below. It has a separate data volume. Do not reuse a mock database, share ports or point this at a league database.

```sh
# First setup only. Fill the new file in your local secret-aware editor before continuing.
python3 scripts/payments/new-env.py sandbox
(umask 077; set -C; cat scripts/payments/stripe-test.env.example > scripts/payments/stripe-test.env)

stripe_demo() {
  docker compose -p obhl-stripe-test --env-file scripts/payments/sandbox.env \
    --env-file scripts/payments/stripe-test.env -f docker-compose.payments.yml \
    -f docker-compose.stripe-test.yml "$@"
}
stripe_demo up -d --build --wait
cd frontend
npm ci
VITE_PAYMENT_DEMO=true OBHL_API_PROXY_TARGET=http://127.0.0.1:18300 \
  npm run dev -- --host 127.0.0.1 --port 18373 --strictPort
```

6. In a private browser window use the exact origin `http://127.0.0.1:18373`. Sign in as `skater` using `PAYMENTS_DEMO_PASSWORD` from the private sandbox environment file. Verify **Stripe test mode** appears and simulation controls are absent. Start a registration, open hosted test Checkout and use only [Stripe sandbox test data](https://docs.stripe.com/testing). Check cancellation and resumption, payment, signed delivery, duplicate delivery, missed delivery recovery, cross-account denial and expiry. Document actual provider evidence separately. Stop if the destination, account, mode, currency, amount or registration differs.

## Safety and recovery

* The normal app leaves all payment routes disabled. The overlay selects `payment-demo` plus `stripe-test`. The database must be `obhl_payments_demo`. A stored fingerprint binds it to one provider and key. Live, publishable and missing API keys fail startup. A webhook secret alone cannot distinguish sandbox from live. The event envelope, session object and independently retrieved session must all be in test mode.
* The [HTTP adapter](../backend/api-gateway/src/main/java/com/obhl/gateway/payments/StripeTestCheckout.java) uses the fixed Stripe API origin over HTTPS, never follows redirects and accepts only matching `cs_test_` sessions. It sends integer USD cents, quantity one, a synthetic label, a reference and random reservation metadata. Adaptive pricing is disabled. No member name, email or card is sent by the gateway. Hosted Checkout itself may collect test details. Only the exact Stripe Checkout host and matching test session path can open in the browser. Custom domains are unsupported.
* The server fixes both return URLs to the loopback account page. Returning, closing a tab or declining a card does not settle or cancel the reservation. Stripe can keep an unpaid session open for another try. **Check status** retrieves the existing session. Only independently verified payment confirms a practice registration. Expiry releases it for another attempt. Delayed methods, Connect, transfers, refunds and disputes are unsupported.
* PostgreSQL commits the reservation, server price and private random marker **before** the first outbound request. The UUID supplies the [Stripe idempotency key](https://docs.stripe.com/api/idempotent_requests). A retry sends identical parameters and a second active purchase is blocked. After a timeout, reload the account and resume that attempt. After 23 hours, creation stops because Stripe may prune idempotency records after 24 hours. Already-bound sessions can still be retrieved.
* For a lost response, a signed completion or expiry can bind the missing session even after the retry cutoff. The event, provider retrieval and stored reservation must agree on reference, private marker, amount, currency and test session identity. Each event ID and digest is recorded atomically with the transition. On conflict, leave the attempt pending. Locate the original session in the approved sandbox by reference, verify it, and redeliver its original event with a fresh signature. If there is no verified session or event, preserve the reservation for manual investigation. Do not delete the row or create a replacement to bypass the cutoff.
* Keep clocks synchronized. The verifier allows five minutes of timestamp skew. A wrong signing secret, changed bytes, version mismatch, unknown event type, stale delivery or non-test object fails closed. A provider outage may return an error and require a retry. There is no background reconciliation or operational alerting in this prototype.

## Stop and roll back

Stop Vite, suspend new tests, identify open sessions and preserve their references. Coordinate any pending sandbox deliveries before disabling the relay. From the repository root run `stripe_demo down` **without** `-v`. Preserve the volume and restrict access. Disable the test destination and revoke or rotate credentials with the authorized operator. A rotated API key requires a new isolated volume after reconciling the old one. Do not copy prior attempts to bypass that guard.

Return to the [ordinary mock Compose command](payments.md) without the overlay. To disable all payment routes use the ordinary league stack without the demo profile or UI flag. The migration rollback refuses Stripe-bound volumes. No production schema change is required.

Real charges would require a separately designed, approved and audited production path, including merchant ownership, fee policies, actual eligibility and roster authority, event processing and retry operations, settlement and refund controls, access reviews, privacy and retention decisions, and a DaySmart transition plan if applicable.
