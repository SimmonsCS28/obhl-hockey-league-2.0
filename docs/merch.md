# League store review

[Tracking issue #106](https://github.com/SimmonsCS28/obhl-hockey-league-2.0/issues/106) · Local prototype · Awaiting Cole’s PR approval

A member can try a two-item cart, see a simulated receipt in their account and follow a separate pickup queue. A global admin can prepare or close orders. The illustrations, prices, availability and rink pickup are examples for review. No vendor, payment provider, external account, card fields, shipping addresses or real inventory are connected.

## Run locally

Use a non-root macOS or Linux shell with Bash, Java 21, Node 22, npm, OpenSSL, curl and PostgreSQL 16 including pgcrypto. Put the PostgreSQL server tools on PATH. On Homebrew, use `export PATH="$(brew --prefix postgresql@16)/bin:$PATH"`. On Debian or Ubuntu with PostgreSQL installed, use `export PATH="$(pg_config --bindir):$PATH"`. Leave ports 18400, 18432 and 18473 free.

```sh
git fetch origin codex/obhl-merch
git switch codex/obhl-merch
(cd frontend && npm ci)
bash scripts/merch/demo.sh
```

Run in a clean checkout with no production settings. The first build downloads locked frontend packages and Gradle dependencies. The launcher creates a private temporary PostgreSQL cluster, applies the normal migrations and then the [demo schema](../database/prototypes/merch/up.sql), seeds two synthetic users and starts the gateway and Vite on loopback. It prints a new password each run. No Docker or existing database is needed. Use a fresh browser session after each restart.

1. Open [the local site](http://127.0.0.1:18473/), sign in as `skater` and follow **Account Settings → League store & pickup orders**. The signed-in footer also has a store link. [Open the store directly](http://127.0.0.1:18473/account/store) after login.
2. Add a large crewneck and a beanie. The mock total is $60. Change quantities or remove an item. The 2XL tee is an unavailable example. Select **Place mock order**. Find the order number in **My orders**.
3. In a separate private window sign in as `counter` with the same temporary password. Open **Pickup queue**, match the number and mark it ready. Reload the member page. Mark it collected at the counter and reload again. The payment stays mock paid throughout.
4. Try a decline. It stays in history, leaves the cart available to retry and never enters the pickup queue. A member may cancel their own queued order. After preparation only the counter can cancel, until collection.

Only the gateway and frontend run. Other screens and unrelated season calls can report unavailable services. The normal site chrome can load fonts and links, including the existing donation link. Stay on the local demo paths. The automated browser test blocks off-site requests.

### Configuration and shutdown

The normal app has no store route or API. The launcher sets the following values for its child processes. [Example environment](../scripts/merch/demo.env.example)

| Setting | Effect |
| --- | --- |
| `SPRING_PROFILES_ACTIVE=merch-demo` | Enables mock-only gateway beans. Startup checks the database name. |
| `VITE_MERCH_DEMO=true` | Enables account links and the protected store route at build or dev-server startup. |
| `OBHL_API_PROXY_TARGET=http://127.0.0.1:18400` | Sends Vite API requests to the local gateway. |
| `SPRING_DATASOURCE_*`, `JWT_SECRET`, `INTERNAL_SERVICE_KEY` | Generated for the temporary database and session. Never supply real secrets. |
| `RESEND_API_KEY` | Empty. No order email is sent. |

Press Ctrl+C in the launch terminal to stop all three processes. Each start uses a new database. The private temporary directory printed at startup retains synthetic data, local credentials and logs for debugging. Delete just that directory after shutdown when finished. If interrupted before cleanup, stop the identified cluster with `pg_ctl -D "$work/db" -m fast -w stop` after setting `work` to that exact directory.

For code rollback, remove the profile and frontend flag, restart the gateway and rebuild the frontend. No normal migration is installed. If retaining a disposable cluster, stop the app and apply [down.sql](../database/prototypes/merch/down.sql) with `psql -X -v ON_ERROR_STOP=1` connected to that cluster’s `obhl_merch_demo`. This permanently drops its two mock tables and receipts. Both SQL files refuse a differently named database. The name check is a guardrail. Always verify the target. Run `bash scripts/merch/demo.sh --check` to exercise rollback safely on a new cluster.

## Data and failure handling

The repository serves a React app via Nginx and runs a Spring gateway with PostgreSQL on the Compose host. The demo reuses the account shell, bearer authentication, JDBC transactions and database. It adds no always-on service or scheduled worker. It is league-wide and independent of season selection, registrations, shifts and fees.

- `GET /api/v1/merch/catalog` returns a fixed sample catalog. The gateway carries the signed account ID into every store operation and checks that it still matches the active login. Receipts and orders use that ID. If a username changes hands, the old session cannot act as the new owner. Queue access also requires the global ADMIN role on that same account. League administrators alone cannot read it.
- A store tab binds requests to the account and token it opened with. If another tab changes the login, the store hides receipts, pickup controls and the cart and requires a reload. It checks again immediately before sending, even if the browser delayed the storage notification. Leaving the page aborts outstanding requests and discards late responses. A request already accepted by the server may still finish for the original account. Check its history before retrying.
- `POST /api/v1/merch/orders` takes an attempt UUID, SKU and quantity lines and a mock decline toggle. Server prices in integer USD cents determine the total. The gateway rejects unavailable or duplicate variants, limits each variant to five and each cart to ten, and saves line names, sizes and prices with the order in one transaction. Extra client owner or price fields have no authority.
- The member row lock and unique member/attempt pair serialize retries. An identical retry returns the saved receipt. Reusing a key with different contents returns 409. The cart and retry key live in page memory. After a lost response, retry unchanged or check history before rebuilding a cart. A page reload starts a fresh cart.
- `GET /orders` under the same prefix returns the member’s latest 50 receipts. `POST /orders/{id}/cancel` checks ownership and current state in the update. An inaccessible or no longer cancellable order returns 404. The admin `GET /queue` lists up to 50 open receipts without contact details. `POST /queue/{id}/{READY|COLLECT|CANCEL}` rejects stale transitions with 409. After a member or counter update fails, the store reads the latest lists and keeps the current cart. The affected list shows the result or prompts the user to reload if the read also failed.

| Event | Order | Payment | Fulfillment |
| --- | --- | --- | --- |
| Mock checkout succeeds | Open | Mock paid | Queued |
| Mock checkout declines | Cancelled | Mock declined | Stopped |
| Counter prepares | Open | Mock paid | Ready |
| Counter hands over | Complete | Mock paid | Collected |
| Eligible cancellation | Cancelled | Mock void | Stopped |

No real payment or refund is represented. Sample availability is static. No stock is reserved or decremented. The short order number is a local convenience and insufficient for verifying a real pickup. Deleting a demo user cascades to their receipts. Real financial records need an approved retention policy.

## Fulfillment decision for Cole

Storefront and fulfillment are separate choices. A hosted storefront can use either a print partner or league stock. The prototype tests the account experience and staff effort before selecting either.

| Option | Costs and effort | Ownership and risk |
| --- | --- | --- |
| Link to a hosted store | Least integration work. Compare subscription, platform and processing fees, export access and branding limits. | Vendor handles the checkout UI. Confirm who is merchant of record, collects tax, supports returns and controls customer data. Order history needs a secure sync or a clearly labeled handoff. |
| Print on demand | No size inventory to buy upfront. Compare unit cost, shipping, samples, reprints and lead time. | A vendor receives the minimum delivery details. Confirm print rights, quality, defect policy, size exchanges and deletion terms. Delays can miss league events. |
| League stock or a prepaid batch with rink pickup | Bulk pricing may help at volume. Budget for minimums, storage, unsold sizes, packing, pickup shifts and exchanges. | League needs an inventory owner, atomic reservations, expiry, counts and a plan for unclaimed items. Pickup can avoid collecting addresses. |
| Custom OBHL storefront with a hosted payment page | Most control over account history and accessibility. Highest engineering and on-call effort for availability, webhooks, reconciliation and support. | OBHL owns order integrity and vendor handoff. Keep card entry with a provider. A fulfillment adapter can translate paid orders to a print partner or the local queue. |

For a small first run, ask for a hosted print-on-demand quote and a local batch quote before committing to custom operations. Compare the same size mix using net proceeds per delivered item after production, payment and platform fees, packing, shipping subsidy, returns allowance and allocated fixed costs. Track staff hours and unsold stock separately. If demand is uncertain and a vendor meets privacy, quality and margin requirements, a hosted pilot minimizes inventory exposure. If volunteers can cover pickup and confirmed volume clears a batch minimum, compare a limited preorder window. No supplier or price has been selected.

Before any launch, Cole needs to approve the designs and rights holder, merchant and payout owner, supported leagues, vendor terms, pricing, pickup versus shipping, taxes, support contacts, returns and who can see fulfillment data. A production design also needs the following work.

1. Keep one account navigation entry for purchases and fees. Share payment references only after the payments design is approved. Never let a merch refund alter registration eligibility. Keep separate orders, fulfillment transitions and permissions.
2. Replace the mock toggle with hosted checkout. Verify signed events, amount, currency and order identity. Deduplicate events, reconcile missed events and handle partial refunds and disputes. Use an idempotent dispatch queue only after confirmed payment. Reconcile vendor acceptance, tracking, failures and cancellations independently.
3. Add stock reservations or vendor availability checks, durable cart retry keys, audited staff actions, pagination and a secure pickup verification method. Handle split shipments and returns. Publish policies and minimize stored addresses, logs and access. Establish backups, retention, rate limits and operational alerts.

Cole’s explicit GitHub PR approval gates the design. Any merge, deployment, spending, external account, real purchase or use of customer data requires separate authorization.

## Verification and evidence

Local checks on December 10, 2026 used synthetic accounts and a clean PostgreSQL 16 cluster. Existing CI runs gateway JUnit tests, frontend lint, tests and build. The gateway CI job also runs the isolated PostgreSQL check on this branch. Check the PR for hosted results.

| Command from repository root | Local result |
| --- | --- |
| `(cd backend/api-gateway && bash gradlew --max-workers=2 test bootJar)` | 140 tests passed, including disabled routes, security, pricing and transitions. JAR built. |
| `(cd frontend && npm ci && npm run lint && npm test && npm run build && VITE_MERCH_DEMO=true npm run build)` | Node 22, 36 tests passed, 14 existing lint warnings, both builds passed with bundle-size warnings. |
| `bash scripts/merch/demo.sh --check` | Passed actual JWT login, cross-account denial, staff enforcement, server pricing, unavailable items, four concurrent retries, stale transitions, cancellation, wrong-database guard, rollback and reapply. Requires Python 3. |
| `node scripts/merch/browser.cjs` with setup below | Chrome exercised account navigation, cart, mock checkout, staff preparation and collection, member refresh and decline. Checked horizontal fit at 320, 390, 768 and 1440 CSS pixels. |

The [account reassignment test](../backend/api-gateway/src/test/java/com/obhl/gateway/service/MerchServiceTest.java) changes the login owner after authentication and before the store operation. It verifies that the stale session cannot read history, order, cancel or operate the pickup queue. The original receipt still belongs to the correct member. Run the gateway tests above to repeat this check. The disposable PostgreSQL exercise also passed after this change. The recordings show the earlier user interface and do not demonstrate this server check.

A separate Chrome regression reproduced a stale member tab placing a mock order under the next signed-in account before the fix. After the fix, `node scripts/merch/account-switch.cjs` passed with both normal and delayed storage notifications. No stale order request was sent. The old member history and admin pickup queue disappeared on account changes. The original screenshots and recording predate this guard. The normal checkout journey was rerun after the fix.

[Desktop cart](demos/merch/cart.png) · [Pickup queue](demos/merch/counter.png) · [Phone layout](demos/merch/mobile.png) · [Member history](demos/merch/history.png) · [Member recording, MP4](demos/merch/checkout.mp4)

To reproduce the browser check, start a fresh demo and use a second terminal with Chrome installed. The script signs in through the real local API and initializes the browser session with that response. A separate local check also passed sign-in through the login dialog and the signed-in footer link. The recording omits credential entry. It records the member window while a separate admin window advances pickup. The checked-in recording is trimmed and encoded from Playwright’s WebM.

```sh
tools=$(mktemp -d)
npm install --prefix "$tools" playwright@1.65.2
"$tools/node_modules/.bin/playwright" install ffmpeg
read -rs MERCH_DEMO_PASSWORD  # enter the temporary password and press Return
export MERCH_DEMO_PASSWORD
NODE_PATH="$tools/node_modules" MERCH_EVIDENCE="$tools/evidence" node scripts/merch/browser.cjs
NODE_PATH="$tools/node_modules" node scripts/merch/account-switch.cjs
unset MERCH_DEMO_PASSWORD
```

Evidence covers desktop Chrome and resized viewports. Physical phones, other browsers, load, recovery from a host outage, the full multi-service stack, external fulfillment and real financial operations remain unverified.

## Narrated walkthrough

[Watch the captioned walkthrough](demos/merch/narrated.mp4) · [Read the timed transcript](demos/merch/narrated.srt)

The walkthrough uses a locally generated blend of the Michael and Fenrir synthetic voices from [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M). The captions follow the narration. Some parts of the original recording play more slowly or pause so you can see the result. The original silent capture remains available above.

## Returning to the store with browser Back

The local Chrome check starts with a mock order awaiting pickup prep. After leaving the store and using Back with the same login, the restored page fetches the current order history and shows **Ready for pickup**. A login change still prompts an explicit account reload. Neither return submits an order. The test uses the built storefront and synthetic read-only responses.

[Store screenshot after Back](demos/merch/browser-back/restored.png) · [Browser recording](demos/merch/browser-back/back-navigation.mp4) · [Regression issue #126](https://github.com/SimmonsCS28/obhl-hockey-league-2.0/issues/126)

From the repository root, with the frontend dependencies, Chrome and Playwright installed as above, run the following commands. Pass an optional output directory to the browser check to save screenshots and a silent MP4 with ffmpeg.

```sh
VITE_MERCH_DEMO=true npm --prefix frontend run build
NODE_PATH="$tools/node_modules" node scripts/tests/account-back.cjs merch
```

The screenshots and video use the [OBHL Saira font bundle](https://github.com/SimmonsCS28/obhl-hockey-league-2.0/tree/5aa4f060f120a994ae2257facb804852107ac91a/prototypes/obhl-web-assets/fonts). To reproduce their typography while offline, set `OBHL_REVIEW_FONTS_DIR` to that local directory. CI runs the same navigation check with system fallback fonts.

## When another person updates a pickup

In a December 15 local rehearsal, a skater tried to cancel a beanie after the counter had prepared it in a separate session. The receipt refreshed to **Ready for pickup**, the cancellation button disappeared, and a tee stayed in the cart. A second counter saw the current action after trying to prepare the same beanie, then saw it leave the queue after collection. The gateway rejected the three outdated actions and the browser sent each only once. This used the local gateway, disposable PostgreSQL 16 and synthetic accounts.

[Watch the member’s 15-second walkthrough](demos/merch/pickup-conflict/member.mp4) · [Captions](demos/merch/pickup-conflict/member.srt) · [Phone receipt](demos/merch/pickup-conflict/pickup-status.png) · [Counter queue](demos/merch/pickup-conflict/counter-queue.png) · [Bug #130](https://github.com/SimmonsCS28/obhl-hockey-league-2.0/issues/130)

The frontend CI job repeats the three rejected actions in Chrome using a synthetic order. With the same frontend and browser dependencies as above, run:

```sh
VITE_MERCH_DEMO=true npm --prefix frontend run build
NODE_PATH="$tools/node_modules" node scripts/merch/pickup-conflict.cjs
```
