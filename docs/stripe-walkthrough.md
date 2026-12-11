# Try the Stripe Checkout handoff locally

[Watch the narrated walkthrough](demos/payments/stripe-walkthrough/narrated.mp4) · [See screenshots and the request sequence](demos/payments/stripe-walkthrough/README.md) · [Watch the silent recording](demos/payments/stripe-walkthrough/walkthrough.mp4) · [See the local checkout](demos/payments/stripe-walkthrough/simulator.png) · [Review the registration receipt](demos/payments/stripe-walkthrough/confirmed.png)

**Want to see Stripe’s hosted design?** Open [Stripe’s official Checkout demo](https://checkout.stripe.dev/) separately. That external site is independent of OBHL. The walkthrough below runs the league app and its Stripe test adapter against a local simulator with no card fields. It cannot demonstrate Stripe’s hosted page, card authentication or settlement.

## Open the interactive walkthrough

Start Docker and install Compose v2, Java 21, Node 22 with npm, Python 3.9+, OpenSSL and Google Chrome. Use a checkout in a directory Docker Desktop can mount. Free loopback ports 18301, 18342 and 18373. Stop any other payments demo using those ports. From this repository run

```sh
git fetch origin
git switch codex/obhl-payments
bash scripts/payments/walkthrough.sh
```

First use can download build dependencies, browser tooling and a PostgreSQL image. The command generates disposable credentials, creates synthetic records and opens a dedicated Chrome window signed in as **skater**. Use that window throughout. No Stripe credentials, account setup, card numbers or webhook relay are needed. Leave the terminal running.

1. Choose **Start registration** for the [$225 practice season](demos/payments/stripe-walkthrough/offers.png). OBHL reserves the amount on the server. Choose [Open Stripe test checkout](demos/payments/stripe-walkthrough/handoff.png).
2. On the separate **Offline simulation** page choose **Simulate successful payment**. The [return to OBHL](demos/payments/stripe-walkthrough/pending.png) still shows a pending registration and $0 paid. The return URL cannot confirm payment.
3. Choose **Deliver signed event** in the teal strip. The local provider signs the delivery. The gateway verifies it and retrieves the session independently. Check for HTTP 204, a [confirmed registration](demos/payments/stripe-walkthrough/confirmed.png) and $225 paid. Repeat delivery to exercise deduplication.
4. Choose [Review fee](demos/payments/stripe-walkthrough/fee.png) for the $18 practice fee and open checkout. Try [Decline](demos/payments/stripe-walkthrough/decline.png), then [Cancel and return to OBHL](demos/payments/stripe-walkthrough/cancelled.png). The attempt stays open. [Resume the same checkout](demos/payments/stripe-walkthrough/resumed.png) and simulate success.
5. This time [leave delivery paused](demos/payments/stripe-walkthrough/missed.png). Choose **Check status**. OBHL retrieves the provider result and saves the [combined $243 history](demos/payments/stripe-walkthrough/reconciled.png). Reload to verify both receipts persist.

The strip belongs to the test driver and targets the most recently opened session. Use **Check status** for another attempt. In a fresh run you can also expire an open session and deliver its event or check status. Expiry releases the reservation. See [eligibility and recovery](payment-eligibility.md).

Close the dedicated window to stop. On normal exit the launcher removes only its own temporary Compose project and database volume. If interrupted, identify the exact `obhl-stripe-fixture-<random suffix>` project shown at startup with `docker compose ls -a`. Stop only that project’s leftover container and remove only its disposable practice volume. The ordinary mock and optional sandbox volumes are separate.

## What runs and what was checked

The regular app keeps payments disabled. This launcher uses the [JUnit gateway fixture](../backend/api-gateway/src/test/java/com/obhl/gateway/payments/StripeGatewayTest.java), PostgreSQL, member authentication, the HTTP adapter and the normal ledger. A loopback service answers session creation and retrieval. A second loopback page handles the simulated checkout. The [browser harness](../scripts/payments/walkthrough.cjs) replaces the final navigation module in its own Vite process. It validates the test destination through the shared app check, then uses only the session identifier for a local handoff. A tab without the driver cannot open checkout. The dedicated browser also blocks nonlocal requests. There is no configurable external destination in the fixture.

Reproduce the automated checks from the repository root, one at a time.

```sh
bash scripts/payments/offline-stripe.sh
bash scripts/payments/walkthrough.sh verify
OBHL_WALKTHROUGH_OUTPUT="$(mktemp -d)" bash scripts/payments/walkthrough.sh record
```

The first command exercises the HTTP contract, retry limits, signature verification and recovery. The second drives Chrome without a visible window. It also checks replay, expiry, blocked handoff in a tab without the driver and an account switch while a checkout response is delayed. CI runs both. The optional third saves screenshots, a raw WebM and timing cues in the printed directory. Keep raw login footage private. The linked December 10, 2026 evidence comes from the recorded automated browser run, with sign-in trimmed from the MP4. The visible window uses the same driver. Manual operation on other machines remains unverified.

### Local results, December 10, 2026

Both isolated test commands passed against PostgreSQL 16. The browser assertions covered the $0 pending return, one confirmed registration, duplicate delivery, expiry, decline, cancellation, resumption of the same session, missed delivery and the $243 total after reload. The ordinary-tab and cross-account checks also passed. The recording follows the shorter member journey and omits those additional checks.

The [full validation notes](payments.md) cover the ordinary gateway suite, frontend checks, mock smoke test and rollback. The linked recording was captured during development. The browser verification was rerun after the account and eligibility checks were finalized.

These checks do not validate an external Stripe account, current hosted rendering, real callback delivery, real funds or a roster change. For mock-only testing see [the practice stack](payments.md). For later, separately approved external testing see [the sandbox activation and rollback checklist](stripe-test.md). Cole’s PR review and the separate approvals in that checklist still apply.


### Returning with browser Back

The account stops outstanding requests when a browser document is left. If Chrome restores that document from its back-forward cache, the payments page compares the current sign-in with its original snapshot. An unchanged account reloads and reads current history. A changed account stays blocked until the member chooses **Reload account**. Checkout commands are never automatically replayed. [Issue #126](https://github.com/SimmonsCS28/obhl-hockey-league-2.0/issues/126)

A separate December 11 browser test used the built frontend, two local synthetic identities and fixture history. The first read showed a pending registration. Back fetched the updated confirmed receipt for the same member. A second Back with a different sign-in showed the account-change notice and sent no replacement-account request. The test recorded zero writes. This fixture exercises browser history and identity handling. The offline gateway walkthrough above exercises actual signature verification and reconciliation.

[Pending registration](demos/payments/browser-back/before.png) · [Restored history](demos/payments/browser-back/restored.png) · [Changed account](demos/payments/browser-back/changed-account.png) · [Silent browser recording](demos/payments/browser-back/back-navigation.mp4)

With Node 22, Chrome, frontend dependencies and a locally resolvable `playwright@1.65.2`, run the following from the repository root.

```sh
VITE_PAYMENT_DEMO=true npm --prefix frontend run build
node scripts/tests/account-back.cjs payments
```

An optional final argument selects an output directory for screenshots and video. Recording additionally requires Playwright's video encoder and `ffmpeg` on PATH.

For website-font evidence, set `OBHL_REVIEW_FONTS_DIR` to the reviewed `prototypes/obhl-web-assets/fonts` directory from the attendance branch. The fixture serves the bundled fonts locally and verifies that both Saira and Saira Condensed loaded. Ordinary regression runs can use browser fallback fonts.
