# Registration and fees rehearsal

**Try it now.** [Open the interactive Stripe walkthrough](stripe-walkthrough.md) or [watch the recording](demos/payments/stripe-walkthrough/walkthrough.mp4). It runs without an account and uses a clearly labeled local checkout. The separate [official Stripe demo](https://checkout.stripe.dev/) shows the hosted design.

[Tracking issue #105](https://github.com/SimmonsCS28/obhl-hockey-league-2.0/issues/105) · [Offers](demos/payments/offers.png) · [Receipts](demos/payments/receipts.png) · [Phone width](demos/payments/mobile.png) · [Short recording](demos/payments/checkout.mp4)

A member signs in to the existing React app, opens **Account Settings → Registration & fees**, and tries a winter registration and an extra ice fee. All names, dates and USD prices in this exercise are examples. Both practice accounts are eligible for the two C League offers, once each. Confirmation exists only in the practice ledger. No membership, roster, staff payout, donation or external registration changes.

The default provider simulates Checkout locally with no account, keys from Stripe or outbound payment requests. A separate [Stripe sandbox adapter](stripe-test.md) can open hosted test Checkout after approval and explicit configuration. There is no live switch. Leave DaySmart and the existing registration import alone. Cole reviews this prototype via PR. A launch, deployment, external account, spending, migration or customer data access requires separate explicit approval.

## Run from a clean checkout

Use Docker with Compose v2, Node 22, npm and Python 3.9+. Run from the repository root. The first build downloads dependencies. Docker Desktop must be able to mount this checkout. If it rejects a hidden worktree path, use a fresh checkout under a Docker-shared directory. Use a private browser window and only the synthetic logins below. Ports 18300 and 18373 must be free. Start with a clean shell so exported credentials cannot override the Compose environment file.

```sh
git fetch origin
git switch codex/obhl-payments
# First run only. Keep the generated file local and reuse it on subsequent runs.
python3 scripts/payments/new-env.py mock
dc() { docker compose --env-file scripts/payments/.env -f docker-compose.payments.yml "$@"; }
dc up -d --build --wait
cd frontend
npm ci
VITE_PAYMENT_DEMO=true OBHL_API_PROXY_TARGET=http://127.0.0.1:18300 \
  npm run dev -- --host 127.0.0.1 --port 18373 --strictPort
```

Open [the local app](http://127.0.0.1:18373/rules), dismiss the optional donation prompt and sign in as **skater** using the generated `PAYMENTS_DEMO_PASSWORD` from `scripts/payments/.env`. On small screens use the menu. Open [Account Settings](http://127.0.0.1:18373/account) and follow the registration link. This isolated stack starts PostgreSQL 16, the gateway and league service. Unrelated dashboard widgets that need game or stats services can be unavailable.

1. Choose **Start registration** and **Simulate payment**. Reload to verify the confirmed practice registration.
2. Choose **Review fee**. Expand **Test a missing notification**, choose **Skip notification**, then **Check status**. The provider has already recorded payment. Reconciliation updates the ledger once. Repeating a delivery cannot double the total.
3. To explore a retry, choose **Decline** or **Expire** on a pending checkout before paying. The closed attempt stays in history. A new attempt gets a new reference.
4. Sign in separately as **teammate** to check isolation. Both synthetic users share this volume’s generated practice password. Reserve this second account for the HTTP smoke test if running it.

### Settings and isolation

See [the example](../scripts/payments/.env.example) and [the standalone Compose file](../docker-compose.payments.yml). Run this file by itself. Its own project and volume contain synthetic data. PostgreSQL has no host port. The only published container port binds to loopback. Email credentials are empty. No production settings or files are required. Keep the practice stack on a trusted workstation. Never expose the gateway, database or member logins through a tunnel. Read the password privately in an editor. Avoid shell tracing, Compose configuration dumps and recording the credentials file. Local Docker administrators can inspect container environment values.

The [generator](../scripts/payments/new-env.py) writes independent random values to a new, ignored file with owner-only permissions. It refuses to overwrite an existing file. Keep that file paired with its volume. Changing the file alone cannot rotate PostgreSQL credentials on a populated volume. If upgrading from an earlier demo with fixed credentials, stop it and keep any needed history offline. Move the old environment file to a private location, generate a new one and use a fresh volume. For example, export `COMPOSE_PROJECT_NAME=obhl-payments-private` in every shell running the replacement stack or smoke checks. Never reopen an old volume with shared demo logins for a sandbox trial.

| Setting | Effect |
| --- | --- |
| `SPRING_PROFILES_ACTIVE=payment-demo` and `OBHL_PAYMENTS_MODE=mock` | Both required for controllers, provider and signature-only callback. The provider also checks the database name. Compose sets both. |
| `PAYMENTS_DB_PASSWORD` | Private PostgreSQL password generated for this volume. |
| `PAYMENTS_DEMO_PASSWORD` | Generated member login. The fixture hashes it separately for each synthetic account with bcrypt. |
| `PAYMENTS_SIGNING_SECRET` | Exactly 64 lowercase hex characters for local HMAC tests. Never use a Stripe key. |
| `JWT_SECRET`, `INTERNAL_SERVICE_KEY` | Independent generated gateway credentials for this stack. |
| `VITE_PAYMENT_DEMO=true` | Shows the protected route and account link. The gateway independently enforces access. |
| `OBHL_API_PROXY_TARGET` | Vite forwards local API requests to the isolated gateway. |

### Stop, migrate and roll back

Stop Vite with Ctrl+C. In the repository root, define the same `dc` shell function as above. Run `dc down` to retain practice history. Remove the frontend flag and restart Vite to hide the route. The ordinary gateway has no payment beans or public callback exception.

On a fresh volume [initialization](../scripts/payments/init/init.sh) runs the regular schema followed by [the opt-in migration](../database/prototypes/payments/001_payments.sql), [durable checkout reservations](../database/prototypes/payments/002_stripe_test.sql), [one registration per member and season](../database/prototypes/payments/003_one_registration.sql) and [fixtures](../database/prototypes/payments/fixtures.sql). These files deliberately sit outside the shared deployment migrations. No production migration is proposed. The scripts refuse a database other than `obhl_payments_demo`. Initialization only runs on a fresh volume.

### Upgrade an existing 002 rehearsal volume

The gateway now checks for the 003 index before enabling payments. For an existing isolated 002 volume with private generated credentials, preserve a backup and the original environment files. Stop checkout, retain the volume and coordinate any outstanding test callbacks. From the repository root use the original project and its `dc` function. For a separately approved existing Stripe test volume substitute `stripe_demo` from the [activation guide](stripe-test.md) in every command. Keep the same provider and credentials.

```sh
dc stop gateway
dc up -d --wait postgres
dc exec -T postgres psql -X -v ON_ERROR_STOP=1 -U practice -d obhl_payments_demo \
  -f /schema/prototypes/payments/003_one_registration.sql
# Only after the migration succeeds
dc up -d --build --wait gateway
```

Migration 003 adds an index without editing attempts or receipts. Run it once. If any member already has multiple pending or paid registrations for one season, it aborts without changing the ledger. Keep checkout stopped. Have the approved operator reconcile the original references and review the conflicts before retrying. Never delete or relabel a purchase to force an upgrade. Preserve older 001-only or shared-login volumes offline and use a fresh project for rehearsal.

[Rollback 003](../database/prototypes/payments/rollback_003.sql) drops only the new index and refuses a Stripe-bound volume. For a mock volume, stop the gateway and run the same `psql` command with `rollback_003.sql` in place of `003_one_registration.sql`. Keep checkout stopped until the guard is restored. Reverting to an older build without this guard reopens the duplicate-registration risk.

[Rollback 002](../database/prototypes/payments/rollback_002.sql) restores the old mock session constraint only after every reservation has a session. It refuses Stripe-bound volumes.

### Reset a disposable mock fixture

For a clean retry, the following **erases practice payment history** and reapplies the schema. It preserves the synthetic accounts and league fixture and rehashes the generated member password. To discard the entire disposable stack instead, run `dc down -v` with this project only.

```sh
dc stop gateway
dc exec -T postgres psql -X -v ON_ERROR_STOP=1 -U practice -d obhl_payments_demo \
  -f /schema/prototypes/payments/rollback.sql \
  -f /schema/prototypes/payments/001_payments.sql \
  -f /schema/prototypes/payments/002_stripe_test.sql \
  -f /schema/prototypes/payments/003_one_registration.sql \
  -f /schema/prototypes/payments/fixtures.sql
dc up -d --wait gateway
```

## Trust boundaries and recovery

The repository already terminates JWT authentication at the Spring gateway and shares PostgreSQL across the league services. The prototype uses that boundary and the existing account shell. The normal deployment can rebuild the gateway and frontend after a push to main. Keep this PR in draft until reviewed and keep both switches off outside this isolated rehearsal.

* `GET /api/v1/payments` reads only the signed-in member's history. The signed immutable subject must still match the active username. The account screen pins the original login. Changing accounts in another tab clears the stale history and cancels outstanding requests. A guessed attempt ID returns 404 for another member, including on simulation and reconciliation.
* `POST /api/v1/payments` accepts one offer code and a UUID `Idempotency-Key`. The server resolves the open league session, amount in integer cents and fixed USD currency. It snapshots the amount, description and season. It rejects extra fields, including client prices and account IDs. Both listing and checkout require an explicit account and season eligibility row. Neither practice account can see or buy the seeded D League offer. The gateway [rechecks eligibility](payment-eligibility.md) before opening checkout. Owners can still reconcile an existing attached session. Actual eligibility policy and member-specific debt still need review.
* A per-user row lock serializes concurrent starts. Reusing a key with another offer returns 409. Retrying the same operation returns its existing attempt. Partial unique indexes prevent another pending or paid purchase of the same offer and another registration for the same season, even after a catalog change or a fresh request key. The mock provider uses the attempt UUID as the stable checkout reference.
* `POST /api/v1/payments/{id}/simulate/{paid|failed|expired}` is a practice control limited to the owner. It commits provider state separately, then feeds a signed synthetic event through the same verifier as the callback. With `?dropDelivery=true`, delivery is deliberately skipped. No redirect or browser assertion settles a payment.
* `POST /api/v1/payments/webhook` is the only signature-authenticated exception, active only in the demo. It bounds the body to 64 KiB and checks Stripe-style v1 HMAC over timestamp, dot and raw bytes, constant-time comparison and a five-minute clock window before parsing JSON. It rejects live events, inconsistent statuses and unknown types. The transaction locks the attempt, checks reference, session ID, amount, currency and independent provider state, then records the event ID and payload digest with the transition. Exact repeats return success. ID collisions, stale conflicting transitions and mismatched amounts cannot grant a registration. No raw payload or card details are stored.
* If a notification is lost, **Check status** calls `POST /api/v1/payments/{id}/reconcile`. It retrieves the durable provider snapshot and applies the same checks and transition in a transaction. A mismatch returns a conflict. Keep the registration pending and investigate the reference. Never mark paid from a screenshot. Recovery is manual and per member in this prototype.

| Provider result | Payment | Registration | Separate fee |
| --- | --- | --- | --- |
| Created or completed but unpaid | Pending | Awaiting payment | No registration |
| Verified paid completion or asynchronous success | Paid | Confirmed in practice | Paid receipt only |
| Asynchronous failure or expiry | Failed or expired | Cancelled in practice | Retry allowed |

The table includes mock-only asynchronous cases. The optional Stripe adapter accepts card completion and expiry. Terminal states cannot regress. A retry after failure or expiry creates another attempt. Refunds, disputes, partial payments, capacity holds, waitlists and actual roster placement are outside this model.

## Validation on December 10, 2026

Run these from the repository root. Use a fresh fixture for each complete pass. The HTTP and browser scripts use separate accounts. The HTTP test also requires Docker Compose and temporarily pauses a fee and replaces the synthetic registration offer in that disposable database. Run it without other writers. The existing required CI workflow runs gateway JUnit, frontend checks and the new [real PostgreSQL HTTP and rollback exercise](../scripts/payments/ci.sh) on an ephemeral runner. The CI script requires `GITHUB_ACTIONS=true`. It generates its own project and credentials, ignores the caller’s project and private environment file, and removes only its disposable volume. Run `python3 -m unittest discover -s scripts/tests -p test_payments_ci.py` to check its failure cleanup without starting Docker. The following results are local.

| Command or exercise | Observed result |
| --- | --- |
| `cd backend/api-gateway && sh gradlew --no-daemon --max-workers=2 test bootJar` in Java 21 | 138 ordinary tests passed. The two opt-in tests use a separate PostgreSQL fixture. Run `bash scripts/payments/offline-stripe.sh` and `bash scripts/payments/walkthrough.sh verify` separately. |
| `cd frontend && npm ci && npm run lint && npm test && npm run build` | 37 tests passed. Lint had 14 existing warnings and zero errors. Vite built with a large bundle warning. |
| `dc up -d --build --wait` and rollback sequence above | Gateway, league and PostgreSQL healthy. Fresh initialization, populated ledger rollback and reapplication exercised. |
| `python3 scripts/payments/smoke.py` | Real JWT login, stale identity and cross-league denial, registration cancellation, concurrent retries, replacement registration denial while pending and paid, foreign access denial, tamper and replay handling, provider mismatches, failed/expired retries and recovery passed. HMAC generated independently in Python. |
| `python3 -m unittest discover -s scripts/tests -v` | Seven tests passed, including rejection outside CI and cleanup after simulated startup failure with an unrelated project selected. |
| `GITHUB_ACTIONS=true bash scripts/payments/ci.sh` in a disposable test checkout | Fresh initialization passed. A replacement registration was blocked by both HTTP and database checks. Migration 003 preserved a populated ledger, refused deliberately conflicting history and passed rollback and reapplication. |
| [Browser exercise](../scripts/payments/browser.cjs) | Desktop Chrome sign-in, account navigation, registration, missed fee notification, reconciliation, reload and 390 px receipt layout. Third-party browser requests blocked. See linked images and video. |
| `VITE_PAYMENT_DEMO=true npm --prefix frontend run build`, then `NODE_PATH="$tools/node_modules" node scripts/payments/offer-prices.cjs` | Chrome at 390 px uses an authenticated synthetic account and local API responses. Both **Resume checkout** and **View receipt** show the saved registration description and $225 price after the catalog changes to $275, then $175. A previously expired fee and a new fee display current prices. The test follows both links and simulates one confirmation. |

The images and clip show the first passing run. After adding the per-season eligibility check, the same Chrome journey passed again alongside the cross-league denial test and populated rollback.

To reproduce the optional recording, install Google Chrome and run the following with Vite still running. The script writes its own screenshots and WebM to the output directory. The linked MP4 is a desktop excerpt slowed to two-thirds speed for readability. A resized desktop browser does not establish physical phone or assistive technology coverage.

```sh
tools=$(mktemp -d)
npm install --prefix "$tools" playwright@1.65.2
"$tools/node_modules/.bin/playwright" install ffmpeg
NODE_PATH="$tools/node_modules" node scripts/payments/browser.cjs "$tools/evidence"
```

## Decisions before any provider pilot

Cole must approve the scope via PR. Confirm who can collect league funds, the current registration system of record, fee ownership, eligibility, waivers, capacity rules, refund authority and how exceptions reach staff. Keep existing registration and imports unchanged until a separately reviewed cutover and rollback exist.

Use the [sandbox checklist](stripe-test.md) for optional future provider testing. Before real charges, design an independently reviewed production integration with durable background reconciliation, exception handling, restricted operator tooling, access and retention policies, account recovery and settlement reporting.

No actual Stripe account, Stripe delivery, settlement, DaySmart behavior, production capacity or live deployment was tested. This rehearsal cannot establish merchant ownership, compliance or launch readiness.

## Narrated walkthrough

[Watch the captioned walkthrough](demos/payments/narrated.mp4) · [Read the timed transcript](demos/payments/narrated.srt)

The walkthrough uses a locally generated blend of the Michael and Fenrir synthetic voices from [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M). The captions follow the narration. Some parts of the original recording play more slowly or pause so you can see the result. The original silent capture remains available above.
