# Protect game night without blocking the rink

**Proposal for review.** No production rate limit, firewall change, CDN, external probe or new account is enabled by this branch.

The league expects up to four concurrent scorekeepers. Many spectators may share their public IP. The estimate of fewer than 500 peak connections does not identify a safe requests-per-second limit. A schedule page may sit idle. An unfinished game in the [public live view](../frontend/src/components/LiveScoreEntry.jsx) polls game and event data every ten seconds. Fifty active tabs can therefore average about ten reads per second before initial loads, retries and media. Polls can arrive together.

## Separate outage detection from abuse controls

| Signal | First action |
| --- | --- |
| A game update, validation or preview returns a server error | Check the stored game and event list before retrying. A lost response can follow a successful commit. Match the request ID in restricted logs. |
| Website or safe API read fails from outside | Check host health, TLS, nginx, gateway, database and recent releases. A local dashboard can disappear with the host. |
| Requests spike while latency, 429s or upstream errors rise | Compare route groups, a live game's normal polling cadence, deploy timing, resource pressure and upstream traffic. Increased interest alone is insufficient evidence of an attack. |
| Host or link saturates despite local limits | Escalate to the approved upstream provider and incident owner. An overloaded origin cannot absorb traffic that already filled its network path. Keep scoring recovery and member communication available. |

The [application rules](../deploy/observability/alerts.yml) cover gateway errors, slow responses, a missing scrape, sample growth and a low-volume game operation warning. They cannot see requests rejected before the gateway. The outside check and edge counts below still need an operator and approval. Keep counts bounded by route class and outcome. Avoid identifiers, IP labels, query strings and raw access logs in shared reports.

## Low-cost first steps

1. **Confirm the actual perimeter after authorization.** [Host nginx](../deploy/oldbuzzardhockey.nginx) routes three API prefixes to the same gateway. The checked-in [Compose file](../docker-compose.yml) publishes some app and database ports without a loopback restriction. This does not establish public reachability. Check actual listeners, security groups, host firewall, DNS and IPv6. Keep only necessary public HTTPS and redirect or certificate paths. Preserve authorized administration and backups. Limit internal services to loopback or private networks and test that alternate ports cannot bypass the edge.
2. **Use existing protection.** [AWS Shield Standard](https://aws.amazon.com/shield/pricing/) includes baseline protection against common network and transport floods at no additional subscription cost. It cannot decide which score updates are legitimate. Check what actually fronts the domain before relying on a particular service.
3. **Observe before enforcing.** Propose [nginx request limiting in dry-run mode](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html). Count would-be rejections during games, sign-in, refresh bursts and deploys. Use separate budgets for public reads, login/reset, optional telemetry and uploads. Include rewritten aliases. Derive rates and burst room from measurements. Trust a forwarded client address only from a verified proxy. Do not apply one blanket per-IP cap to the rink.
4. **Preserve scoring.** Keep scoring access checks, event changes, penalties, period updates and finalization outside the public browsing budget. Authenticate and authorize on the server. A header alone earns no exemption. If a write budget becomes necessary, scope it to the authenticated account and operation with concurrency controls. Return an explicit 429 with retry guidance where appropriate. Avoid blind retries of writes. A 429 from nginx never reaches Spring.
5. **Reduce unnecessary work.** Keep long caching for fingerprinted assets. For polling, consider pausing hidden tabs, staggering refreshes and avoiding overlapping requests. Keep API responses uncached until privacy and freshness are verified. Narrow the broad API upload allowance only after mapping highlights, photos and imports. Preserve those legitimate flows.
6. **Protect the optional click path.** Require the exact approved Origin, check browser fetch metadata, bound request size and aggregate rate, reject query strings and strip unnecessary credentials. Preserve content type and privacy signals. Minimize normal and rejection logs. Block equivalent paths through the games and stats aliases. Browser origin checks reduce accidental cross-site submissions but cannot authenticate arbitrary clients. Disable click collection before sacrificing game traffic.

## Acceptance before any enforcement

Use synthetic games in isolation. Do not run flood tests against the league. Rehearse four writers and several readers behind one simulated rink address. Exercise normal polling, focus changes, reconnect, login and a valid upload. Inject controlled 429, timeout and 5xx responses at a test boundary. Verify access checks, durable event IDs, period, penalties and final scores by reading them back independently. Require zero lost or duplicate updates. Confirm a blocked action is visible to the scorekeeper.

The current [score entry flow](../frontend/src/components/LiveScoreEntry.jsx) can show a local update after a failed save. Saving totals cannot reconstruct a missing event. The [API client](../frontend/src/services/api.js) can fall back to normal-looking penalty results when validation fails. Before limiting those operations, make unsaved state and unavailable validation explicit and address idempotent retry or reconciliation. This draft does not change that UI.

After approval, introduce one public route class at a time. Validate nginx configuration before reload. If legitimate access or saves suffer, revert the affected control to observation, restore the previous reviewed configuration, verify persisted game state and inform the operator. Do not widen public origin access as a workaround.

## When upstream filtering is worth revisiting

If repeated HTTP abuse or origin saturation is measured, evaluate an upstream CDN with request filtering, such as [CloudFront and AWS WAF](https://docs.aws.amazon.com/whitepapers/latest/aws-best-practices-ddos-resiliency/welcome.html). Price actual monthly requests, transfer and required features first. Preserve auth, cookies, query strings, write methods and upload behavior. Protect the origin from direct access and test rollback, certificate renewal and genuine scoring traffic before cutover. No dedicated monitoring host, telemetry sidecar or local rate limiter supplies that upstream capacity.
