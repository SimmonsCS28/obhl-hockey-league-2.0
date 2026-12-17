# Payment eligibility and interrupted checkout

This is a local rehearsal policy for Cole to review. No membership, roster or DaySmart record changes.

A member needs an active account, an explicit eligibility row for the original league season, an available offer, and an upcoming or active season. Reserving the offer fixes the season, fee type and amount. Later price edits leave the original amount intact. Reassigning the offer to another season or switching between registration and fee blocks further checkout on that reservation.

The gateway checks eligibility before creating or retrying a provider session and before returning a hosted checkout link. It checks again after the provider round trip. The mock provider checks under a database lock before simulating a payment. An interrupted mock reservation can resume directly from its existing controls. Its reservation ID retrieves or creates the same provider session before applying the simulated outcome.

A pending or confirmed registration belongs to the original member and season even if an operator changes its offer. The account hides a conflicting replacement and retains the original history. Direct requests for another registration in that season return a conflict. The database also enforces this rule. A failed or expired attempt permits a later registration. Separate fees keep their own offer-level guard.

## If access changes mid-checkout

* A closed season, paused offer or removed eligibility blocks a fresh checkout and further handoffs. A pending row remains visible in the owner's history. An already-open hosted link can still work until the provider closes it. An in-flight provider call can also finish after access changes. Stop distribution and have the approved operator locate and expire outstanding sessions through the provider if required. This prototype does not remotely revoke links.
* Signed callbacks and owner reconciliation still record a verified result for an existing session. A late verified payment can confirm a **practice** registration. Review it manually before considering any real eligibility decision or refund. Never erase a payment simply because eligibility changed.
* If the session ID was never attached, checking status may require retrying creation. That retry is blocked while ineligible. Keep the reservation intact and investigate the original provider reference. A matching signed terminal event can still recover the attachment. The retry time limit also remains in force.
* Restoring access allows a valid pending reservation to resume at its original price. A closed payment stays closed. The account must still be active to view history or request reconciliation.

## Reproduce the checks

Use the [fresh default mock stack](payments.md) with the Docker Compose CLI, project `obhl-payments-demo` and generated `scripts/payments/.env`. Run `python3 scripts/payments/smoke.py` from the repository root. Run it without other writers. This test temporarily replaces the registration offer, pauses the synthetic ice fee and clears one pending attachment in the disposable fixture. It checks replacement denial at both the API and database while pending and paid, recovery of the same session and repeated reconciliation. It requires a fresh practice ledger and never targets the sandbox overlay.

Run `bash scripts/payments/offline-stripe.sh` for the [loopback adapter checks](stripe-test.md). They pause an offer after a lost create response, close a season after attachment, revoke eligibility before signed delivery, and verify that the prior payment can still be recorded.
