# Sick goalie replacement

A confirmed goalie or the coordinator can report a callout for one game. A local worker releases the eligible goalie pool and asks one person at a time. The game’s target rating determines the order. Same-league membership breaks rating-distance ties. The fixture includes a conflict, an opted-out person, and the original sick goalie to exercise exclusions.

The first eligible reply fills this game. Passing advances immediately. An unanswered invitation advances at its deadline. The worker stops offering at the game cutoff, sends a single escalation to the coordinator if the pool is exhausted, and preserves active requests and the simulated email outbox across process restarts. The real league’s Coordinator Console supplies the header, assignment rows, goalie pool styling, brand mark and banner. The shared Saira fonts are bundled for offline review.

[Watch the narrated walkthrough](evidence/review.mp4) · [Captions](evidence/review.srt) · [View the Goalie Coordinator Console on main](evidence/site-reference.png). The reference is from a local build of `0a4117e` with synthetic accounts and the year-round theme. [Browser style measurements](evidence/site-style-check.json).

## Run locally

From the repository root, with Java 21 and the existing Gradle wrapper:

```sh
bash backend/api-gateway/gradlew -p prototypes/goalie-replacement test run
```

Open <http://127.0.0.1:8768>. Select **Lee Banks** and choose **I can’t play this game**. Switch to **Robin Ellis** to see the pool and the first queued email. As **Taylor Reed**, pass on the offer. As **Blake Chen**, accept it. Robin’s game sheet now shows the confirmed replacement. Use the recipient’s **Download email** link to inspect the local MIME file.

| Variable | Default | Use |
| --- | --- | --- |
| `OBHL_GOALIE_PORT` | `8768` | Loopback listening port |
| `OBHL_GOALIE_DATA` | `build/demo-data` relative to the module | State, outbox and exclusive process lock |
| `OBHL_GOALIE_OFFER_SECONDS` | `120` | Time allowed for each reply |
| `OBHL_GOALIE_GAME_SECONDS` | Next evening at 8:15 PM Central | Override the new fixture’s time relative to first startup. Cutoff is one second before the start. |

For an expiry rehearsal, start with a fresh directory and a short timeout:

```sh
OBHL_GOALIE_DATA="$(mktemp -d)" OBHL_GOALIE_OFFER_SECONDS=4 \
  bash backend/api-gateway/gradlew -p prototypes/goalie-replacement run
```

## Evidence

[Browser walkthrough](evidence/goalie-walkthrough.mp4) · [Ranked pool](evidence/goalie-ranked.png) · [Recipient inbox](evidence/goalie-invitation.png) · [Confirmed game](evidence/goalie-confirmed.png) · [390px phone layout](evidence/goalie-phone.png)

The walkthrough uses the actual loopback HTTP server, a fresh on-disk fixture and Chrome. Gradle packages the existing frontend coordinator and global styles with its original brand assets. Scheduling, Goalie Management and My inbox are functional views in the local demo. The 15 tests cover domain rules and persistence, including the shipped league styles and assets, cross-account replies, duplicate delivery suppression, expiry, cutoff and escalation. To repeat the browser capture with Playwright installed, run `node prototypes/goalie-replacement/tests/walkthrough.cjs` against a running fresh server. At 1280 × 900 the header, logo, upper wordmark, banner title and role tab matched the existing coordinator screen in measured font family, size, weight, color and height. See the [captured shell measurements](evidence/shell-styles.json). The driver writes screenshots and a WebM. The attached MP4 is a transcode. A phone-sized browser viewport was used for the phone screenshot.

The staff pool shows the pending offer and the remaining eligible goalies in order. A pass or expiry removes that goalie from the pool for this request. The request history stays available. Once the spot is filled, closed or exhausted, staff can still open Goalie Management to see the outcome.

[Watch the offer queue and coordinator handoff](evidence/goalie-queue.mp4) · [Captions](evidence/goalie-queue.srt) · [After a pass](evidence/goalie-queue-after-pass.png) · [After all three pass](evidence/goalie-queue-exhausted.png)

To repeat the queue walkthrough, start the demo with a fresh data directory and the default offer window, then run `node prototypes/goalie-replacement/tests/offer-queue.cjs`. The driver uses local Chrome through Playwright. Set `OBHL_GOALIE_URL` for a different loopback port and `OBHL_VIDEO_DIR` for the output folder. The tests also cover expired offers across restart, a closed request with uncontacted goalies and the private views of individual recipients.

## Integration for Cole’s review

The local persona picker is a fixture tool. It operates only on loopback and issues a host-bound session cookie. Replace it with OBHL's authenticated account and coordinator permissions before connecting the flow to the game service. In this branch the sample game is populated from code, assignment and outbox rows are one atomic local snapshot, and the worker presents mailbox previews. There are no application database migrations or real email deliveries.

The production integration would consume a committed drop of a specific assigned goalie in CoordinatorService, load opted-in season substitutes and actual cross-role availability, and recalculate eligibility under a database transaction before accepting. Enforce unique active offers and assignments per vacancy and one delivery key per message, publish the accepted replacement to the game staff column, and route queued email through the approved mail configuration. Cole’s review gates these production actions. The shared goalie ranking and offer rules live in `src/main/java/com/obhl/gateway/substitutes/SubstituteWorkflow.java`.
