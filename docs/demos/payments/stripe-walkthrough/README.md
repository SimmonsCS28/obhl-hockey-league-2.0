# A registration and an ice fee through the Stripe test adapter

[Watch with narration and captions](narrated.mp4) · [Timed transcript](narrated.srt) · [Original silent cut](walkthrough.mp4) · [Run it yourself](../../../stripe-walkthrough.md)

The December 10, 2026 Chrome recording uses synthetic accounts, a real local PostgreSQL ledger and a loopback substitute for Stripe. Sign-in is trimmed. The captioned version slows or holds frames and uses a locally generated blend of the Michael and Fenrir synthetic voices from [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M). No card data, external callback or money was involved. See [Stripe’s own demonstration](https://checkout.stripe.dev/) for the hosted interface.

| What to watch | Observed result |
| --- | --- |
| [Registration](offers.png) and [handoff](handoff.png) | The member starts a $225 reservation. The server determines the price. |
| [Local checkout](simulator.png) and [return](pending.png) | The simulated success returns to the account. The total stays at $0 while the signed event is held. |
| [Signed delivery](confirmed.png) | The gateway accepts the event and confirms the practice registration. The total becomes $225. |
| [Ice fee](fee.png), [decline](decline.png), [leave](cancelled.png) and [resume](resumed.png) | The same $18 attempt stays open. No duplicate payment appears. |
| [Missed delivery](missed.png) and [reconciliation](reconciled.png) | **Check status** retrieves the session independently. The $243 total persists after reload. |

## Where Stripe fits

In an approved sandbox, the [gateway adapter](../../../../backend/api-gateway/src/main/java/com/obhl/gateway/payments/StripeTestCheckout.java) uses Stripe’s [create](https://docs.stripe.com/api/checkout/sessions/create) and [retrieve](https://docs.stripe.com/api/checkout/sessions/retrieve) endpoints. In this recording a local service answers both requests and presents the substitute checkout page.

```mermaid
sequenceDiagram
    actor Member
    participant App as OBHL account
    participant API as League gateway
    participant Stripe as Stripe Checkout (local substitute here)
    Member->>App: Start registration
    App->>API: Offer and retry key
    API->>API: Verify eligibility, price and reserve
    API->>Stripe: POST /v1/checkout/sessions
    Stripe-->>API: Test session and checkout link
    App->>API: Request checkout for this reservation
    API-->>App: Validated checkout link
    App->>Stripe: Open checkout
    Stripe-->>App: Return to account, still pending
    alt Signed notification arrives
        Stripe->>API: checkout.session.completed
        API->>API: Verify signature and replay protection
    else Notification missed
        App->>API: Check status
    end
    API->>Stripe: GET /v1/checkout/sessions/{id}
    Stripe-->>API: Session, amount and payment state
    API->>API: Match reservation and record confirmed payment
    App->>API: Reload receipts
    API-->>App: Updated registration and paid total
```

## Repeat the checks

Run these one at a time from the branch root with the [walkthrough prerequisites](../../../stripe-walkthrough.md).

```sh
bash scripts/payments/offline-stripe.sh
bash scripts/payments/walkthrough.sh verify
```

The first exercises the provider contract, retries and recovery. The second drives Chrome through the sequence above. Omit `verify` to take the controls. Keep raw recordings private until you have removed sign-in and checked every frame for sensitive information.

An approved external sandbox is still required to validate the hosted form, actual provider API behavior and webhook delivery. The [activation and rollback guide](../../../stripe-test.md) covers that separate step. Live keys are rejected. No DaySmart or roster change occurs.
