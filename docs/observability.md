# Local observability and operating guide

This prototype is for review in [#104](https://github.com/SimmonsCS28/obhl-hockey-league-2.0/issues/104). Cole must approve decisions and release steps. The demo uses disposable data. Never point it at a real database. No schema migration, purchased service, public dashboard, or outbound notification is required.

## Deployment review

[Proposed infrastructure and rollout](monitoring-deployment.md) · [Monthly costs and calculator](monitoring-costs.md) · [Attach, replace and remove collectors](monitoring-rehearsal.md) · [Narrated deployment evidence](demos/observability/deployment/README.md)

The separate rehearsal requires authenticated dashboard access and tests replacement and rollback. The combined developer demo below starts everything together. Run one at a time. Both require a local Docker engine and a checkout it can mount.

## Reproduce from a clean checkout

Use Java 21, Python 3, Docker Compose v2 and an internet connection for the initial dependency and image downloads. Run these commands at the repository root.

```sh
git switch codex/obhl-observability
for service in api-gateway league-service game-service stats-service; do
  (cd "backend/$service" && bash ./gradlew --no-daemon --max-workers=2 test bootJar) || exit 1
done
python3 -m unittest discover -s scripts/tests -v
cd deploy/observability
bash check.sh
python3 demo.py up
python3 smoke.py
```

Each `demo.py up` generates independent 256-bit database, JWT and service credentials locally. The files live in the ignored, owner-only `.demo-secrets/` directory. Compose mounts only the files each service needs. PostgreSQL reads its password file and Spring imports the mounted configuration tree. Values stay out of Compose configuration, shell arguments and CI output. Local administrators and container operators can still read them. Never copy these files into a build, commit, screenshot or report. Use synthetic data only.

Use `python3 demo.py down` before a new run, including after interrupted startup. It stops the stack before deleting those files. A gateway stop/start during the outage drill keeps the same credentials. If upgrading an older demo, stop the old stack first. Discard its credentials and replace them anywhere they were independently reused.

Only the gateway and league JARs are needed for Compose. Build both **before** starting it. The league creates empty tables in a temporary PostgreSQL 16 instance. No host database, real account, seed dump, email provider, or separately running OBHL stack is used. Game and stats are intentionally absent. This is a telemetry harness and cannot exercise every page. Run smoke checks with the demo idle so the click delta is deterministic. Allow two minutes for startup and the first scrape.

| Local surface | What to verify |
| --- | --- |
| [Gateway](http://127.0.0.1:18200/api/v1/seasons) | Empty list and an opaque response ID. This exercises the real league proxy. |
| [Gateway dashboard](http://127.0.0.1:18230/d/gateway) | Scrape health, sample budget, JVM heap, DB pool, request classes, latency and errors |
| [Home dashboard](http://127.0.0.1:18230/d/interactions) | Accepted counts since restart, rates and throttling |
| [Prometheus](http://127.0.0.1:18290/targets) | One healthy private gateway target. Check the Alerts tab for pending rules. |
| [Alertmanager](http://127.0.0.1:18293/) | Local grouped alerts. No external receiver is configured. |

To generate more traffic locally, repeat the seasons request or send a fixed action. Wait one scrape for counts and at least two for rates.

```sh
curl -i http://127.0.0.1:18200/api/v1/seasons
curl -i -H 'Content-Type: text/plain' --data view_schedule http://127.0.0.1:18200/api/v1/telemetry/interaction
```

### Browser and evidence

In a second terminal at the repository root, use Node 22 and npm. The repository's regular lint, unit and build checks also cover this change.

```sh
cd frontend
npm ci
npm test
npm run lint
npm run build
VITE_OBHL_INTERACTIONS=true OBHL_API_PROXY_TARGET=http://127.0.0.1:18200 npm run dev -- --host 127.0.0.1 --port 18217 --strictPort
```

Open [Home](http://127.0.0.1:18217/). Choose your league sends one fixed action when privacy signals allow it. Unrelated content may be unavailable with only two services. For repeatable capture, install Playwright and Chromium in a temporary directory. From the repository root run the following while Vite and Compose are up.

```sh
qa="$(mktemp -d)"
npm install --prefix "$qa" playwright
"$qa/node_modules/.bin/playwright" install chromium
NODE_PATH="$qa/node_modules" node deploy/observability/capture.cjs "$qa/capture"
```

The browser fixture blocks off-host traffic and substitutes empty responses for unrelated Home data. It checks the real click request, the absence of credential and referrer headers, and the resulting Prometheus delta. The two recordings omit the wait between click and scrape. See [validation and media](demos/observability/README.md). CI runs the Java and frontend tests, checks dashboard structure and mirrored filters, validates Compose and alert rules, and exercises the two-service smoke path. Browser capture remains a local check.

## Why this fits the repository

The [host Nginx reference](../deploy/oldbuzzardhockey.nginx) sends static traffic to the frontend container. Its three API prefixes all reach the gateway. [Compose](../docker-compose.yml) runs four independent Spring services and shared PostgreSQL. Older direct-port notes differ. Verify the effective routes with Cole before rollout. Gateway metrics miss traffic that bypasses it and failures before it, including host TLS or the static maintenance page.

The [deployment workflow](../.github/workflows/deploy-production.yml), [runbook](deploy-pipeline-setup.md) and [Actions history](https://github.com/SimmonsCS28/obhl-hockey-league-2.0/actions/workflows/deploy-production.yml) describe an approval-controlled delivery path to a single host. CI runner resources say little about serving capacity during a rebuild. The deployment path separates application shipping from operator-managed SQL migrations. Review any future migration and its rollback separately. No live host inspection was performed. Keep the monitoring stack on a developer machine for review. Before any production trial, measure peak CPU, available RAM, disk growth and deploy overlap. Start with a second Compose project on the same host if it has room. A host outage also silences its alerts. Use an independent outside check. See the [synthetic footprint](monitoring-footprint.md) and [game-night protection plan](game-night-protection.md).

Use Spring Boot's existing logging and Actuator infrastructure plus the BOM-managed Micrometer Prometheus registry. One pull target covers the common entry point. Two provisioned Grafana views and Prometheus rules use the same data. Local rotated logs support request lookup. Deferring centralized log storage and distributed tracing saves disk, memory and an additional copy of potentially sensitive messages. This scope has no independent uptime probe, database query tracing, or per-service JVM dashboards.

### Switches and trust boundaries

| Setting | Behavior |
| --- | --- |
| `SPRING_PROFILES_ACTIVE=observability` | Append to any needed profiles on each participating service. Off by default. Enables JSON console logging and correlation. The gateway also exports selected metrics. |
| `MANAGEMENT_SERVER_ADDRESS`, `MANAGEMENT_SERVER_PORT` | Default profile listener is loopback on 9101. The isolated demo binds inside its container so Prometheus can reach it. No management port is published. Keep on a restricted network, never proxy it publicly. |
| `OBHL_INTERACTIONS_ENABLED=true` | Enables the exact POST handler only with the profile. Off by default outside the demo. See [demo example](../deploy/observability/.env.example). |
| `VITE_OBHL_INTERACTIONS=true` | Build-time browser opt-in. Restart Vite or rebuild after changing it. See [frontend example](../frontend/.env.example). The ordinary production build does not enable it. |
| `OBHL_API_PROXY_TARGET` | Local Vite proxy target. Use the demo gateway address above. |

The demo binds the web UIs to host loopback. Grafana allows anonymous viewing locally. Prometheus and Alertmanager have no login here. Do not expose or tunnel these ports to untrusted users. Before any wider trial, require authenticated operator access, least privilege, restricted scraper ingress and protected transport across machines. Review pinned images and dependency security before promotion. Never reuse demo credentials or the disposable schema setup.

The gateway replaces incoming IDs with a random UUIDv4, returns `X-Request-ID`, and forwards it through internal Feign and configured RestTemplate calls. Receiving services accept exactly one canonical lowercase v4 value or generate a replacement. IDs are diagnostic only. MDC is restored even on exceptions. Each independent service image has its own small receiving filter. The Python suite checks that these remain aligned without changing production Docker build contexts. This covers synchronous gateway hops. Background jobs, asynchronous completion and further service-to-service hops need separate instrumentation. Durations measure servlet dispatch time. Escaped exceptions count as 500.

The gateway's Apache-backed RestTemplate clients check scheme, host and effective port on each outgoing hop, including redirects. Only configured service origins receive the diagnostic ID. The Apache hook leaves multipart uploads streaming and records an internal completion event. Feign has a separate request-template hook. Its test covers replacement of a supplied ID. Cross-origin redirects through Feign remain unverified. Keep internal destinations fixed, avoid redirects and review forwarding of other headers before rollout.

For logs, select **only** the structured `obhl.telemetry` completion records and allowlist timestamp, service from the container identity, message type, request ID, coarse area, status and duration. Never forward the whole console. Legacy logs, exception traces, SQL, proxy output and host access logs can contain private fields. No log shipper is configured. The new logger omits bodies, headers, URLs, identities and per-click records. Existing Nginx access logs may still record IP, request and user agent. Before enabling collection, suppress or minimize access logging on the exact event path, review legacy logging and rotation, agree notice/consent and deletion policies with Cole, and test with synthetic canaries. No claim of complete application-wide redaction is made.

Home sends only `choose_league`, `view_schedule` or `view_standings` in a same-origin plain-text POST. No cookies, referrer, session IDs, persistence or retries. DNT and Global Privacy Control suppress counting. Unknown names, query strings, wrong content types and bodies above 32 bytes are rejected. One process admits at most 600 submissions per minute without IP tracking. Add edge rate and request-size limits before public exposure. These unauthenticated signals can be spoofed, dropped or throttled. They cannot measure unique people, payments or reliable conversion.

## Operating budgets and response

All budgets below are synthetic review limits. They require measurement before adoption.

* Scrape and evaluate every 30 seconds with a five-second timeout. Eleven fixed areas include the fallback. At most six response families and nine timer samples per area give at most 165 request samples, plus three actions, a throttle counter and a small JVM/pool set. Never label by path, ID, email, IP, user agent, exception text or league. Warn above 300 samples for five minutes. Fail a scrape above 400 samples, ten labels, 80 characters per label value or a 256 KB body.
* At 400 samples every 30 seconds expect at most 1.152 million target samples per day. Keep seven days or 512 MB of TSDB blocks, whichever expires first. WAL, head, temporary compaction and Docker images need extra space. Reserve at least 2 GiB locally and check actual growth. Rotated local logs use three 10 MB files per container. Size rotation gives no guaranteed time window. Alertmanager retains state for 24 hours. No remote write, log archive or database of clicks.
* Compose limits Prometheus and Grafana to 256 MiB and 0.35 CPU each, Alertmanager to 64 MiB and 0.1 CPU. Combined ceiling is 576 MiB and 0.8 CPU, excluding application and database. Check `docker stats --no-stream`, restart counts and disk use under peak traffic and builds. Stop the trial on OOM, persistent throttling, unsafe free space or application regression. OSS has no required subscription here. Storage, compute, network and operator time still have costs.

| Signal | First response |
| --- | --- |
| GameOperationFailed | One observed increase in server errors on a game operation is enough for a warning. Find the `game_operation_failed` event in restricted logs around the alert time. Follow its request ID and verify the stored event, period and score before retrying. Check upstream health. Escalate ongoing failures to the approved operator. |
| Scrape missing for two minutes | Inspect Targets, the private listener, Docker network and sample limits. Check gateway readiness separately. A successful scrape cannot prove public reachability. |
| Over 5% 5xx or over 5% slower than one second for five minutes | Both rules require at least 20 requests in the rolling five-minute window and exclude health and interaction traffic. Check affected areas, heap, pool and recent changes. Follow a response ID in restricted logs. Escalate sustained failures to the approved operator. |
| Sample warning, missing panels or stale counts | Check scrape errors, time range, datasource and process restarts. Inspect label sets. Remove the offending dimension before raising caps. For clicks verify both switches, privacy signals, 204 responses and throttling. |
| No notifications | Local-only routing is intentional. Before release Cole must name the on-call owner, approve a receiver and escalation policy, and witness firing, recovery and a separate outside-host failure test. Never commit receiver secrets. |

**Quiet games.** The existing percentage rules need at least 20 requests. A single additional counter, `obhl_game_operation_failures_total`, starts at zero and has no application labels. It counts 5xx responses or exceptions on POST, PUT, PATCH and DELETE under the gateway games area, including administrative changes, validation and preview requests. The signal does not prove a save failed. Filter restricted logs by time and the fixed event name `game_operation_failed` before following its request ID. A five-minute increase triggers a grouped warning without requiring other traffic. A first failure before the first scrape, a short-lived process, a rejected request at nginx, a 4xx, a client disconnect or an incorrect success can escape this signal. Clearing means the increase aged out. Verify saved state separately. No player, game or scorekeeper identifiers enter the metric.

Run `python3 outage.py` from the demo directory after smoke for an automated local stop, alert and recovery drill. For a manual drill, stop only the demo gateway with `docker compose stop gateway`. Allow two minutes plus scrape, evaluation and grouping delays. Verify GatewayScrapeMissing in both UIs. Optionally run the capture command with a trailing `--alert`. Restore with `docker compose start gateway`, wait for a healthy scrape and confirm resolution. The smoke script shows how to select matching gateway and league completion records without printing unrelated log lines.

### Stop and roll back

Stop Vite. In `deploy/observability`, use `python3 demo.py down`. This removes the generated credentials and discards the disposable database. The named metrics volume survives. Use `docker compose down -v` **only** to erase this demo's metrics too. Remove browser and server interaction switches, rebuild the frontend, remove the observability profile from participating services and restart via the approved procedure. Restore any prior access-log, routing and scrape configuration. Verify no click POSTs, no scrape listener, and normal API responses. There are no persistent application schema changes to reverse.
