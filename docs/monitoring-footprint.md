# What did local monitoring cost during light reads?

This optional check measures a small, repeatable workload on one developer machine. In the [observed run](#one-observed-run), monitoring used about **129 MiB** on average and both windows completed all 81 reads. This check can catch missing scrapes, an unhealthy API or an unexpectedly large collector. It cannot size the league's host. Keep any hosting decision behind Cole's review of the [deployment proposal](monitoring-deployment.md).

## Repeat the comparison

Use the [two-project rehearsal prerequisites](monitoring-rehearsal.md) and a clean checkout Docker can mount. Stop any previous demo from its owning checkout. Allow about five minutes after builds. Leave the machine awake and avoid competing work, other demo traffic and dashboard refreshes.

```sh
# From the repository root
for service in api-gateway league-service; do
  (cd "backend/$service" && bash ./gradlew --no-daemon bootJar) || exit 1
done
python3 -B -m unittest discover -s scripts/tests -v
cd deploy/observability
python3 demo.py app-up
python3 -u footprint.py
python3 demo.py down
```

The [script](../deploy/observability/footprint.py) accepts no destination, rate or duration override. It checks the local Docker context, the running demo checkout and the private scrape bridge. It sends only fixed loopback requests, refuses redirects and expects empty synthetic lists. It refuses to take over an existing monitoring rehearsal. The attachment helper generates a temporary dashboard login and sends one synthetic click outside the measured windows.

The script attempts to roll back its own monitoring project even on failure. If interrupted, run `python3 rehearsal.py rollback` from the same directory if `.rehearsal/state.json` remains, then `python3 demo.py down`. The latter discards the disposable database. Never use broad Docker cleanup for this test.

## What the two windows compare

1. Warm the read path. Measure 90 seconds with just the instrumented gateway, league service and PostgreSQL.
2. Attach the independent monitoring project, verify dashboards and wait for its synthetic click to appear. Repeat the same 90 seconds on the same gateway.
3. Query raw Prometheus samples through authenticated Grafana. Require at least three healthy scrapes in the window, no gap above 35 seconds including the edges, a subsequent scrape and the original click's exact timestamp and value. Remove the monitoring project and check the gateway is still serving.

The [read-only game view](../frontend/src/components/LiveScoreEntry.jsx) polls game and event data every ten seconds while active. We borrow that cadence for four staggered pairs of reads per ten seconds. A ninth request stands in for a season lookup while [browsing the schedule](../frontend/src/components/SchedulePage.jsx). One second stays idle. That gives 81 requests in each window, at most one in flight. Late slots are counted as failures and skipped without catch-up.

Both reads use real gateway, league and database code. They alternate the season list and the list filtered by active status. The extra lookup uses the unfiltered list. These are cheap stand-ins. The demo omits the game service and a full league schema. An exploratory teams request returned HTTP 500 because the demo has no teams table. We recreated the disposable app before measurement. This leaves game and event queries, full schedule rendering, score writes and write contention untested.

## One observed run

The [December 10, 2026 command output](demos/observability/deployment/footprint.txt) covers the five-rule configuration with the management listener bound to the private scrape interface. The local Mac ran Docker Engine 27.4.0 in an arm64 Linux VM with 10 logical CPUs and about 7.65 GiB. These numbers describe that VM alone.

| Read window | HTTP 200 and empty list | Errors / missed slots | Median ms | p95 ms | Maximum ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| App only | 81 / 81 | 0 / 0 | 29.37 | 34.19 | 36.05 |
| With monitoring | 81 / 81 | 0 / 0 | 27.90 | 33.43 | 55.83 |

Elapsed time includes the local client, a new loopback connection, reading and checking the response. The p95 uses the nearest rank of successful reads. Any failed or skipped read fails the comparison.

| Container group | CPU mean / highest sample | MiB mean / highest sample |
| --- | ---: | ---: |
| App before attachment | 5.47% / 8.16% | 905.2 / 908.3 |
| App with monitoring | 4.77% / 11.06% | 915.2 / 916.4 |
| Prometheus | 0.03% / 0.49% | 20.8 / 20.9 |
| Grafana | 0.68% / 3.85% | 94.2 / 96.8 |
| Alertmanager | 0.24% / 4.26% | 13.9 / 14.1 |
| **Monitoring total** | **0.94% / 5.05%** | **128.9 / 131.6** |

Each window has 18 `docker stats --no-stream` snapshots scheduled five seconds apart. CPU uses Docker's scale where 100% is one logical CPU. Memory uses Docker's reported usage. Group totals sum containers in each snapshot before computing the mean and maximum. The snapshots can miss short peaks, and the CPU mean samples short intervals. Neither measure captures all VM overhead or the cost of the host-side client.

Five-second sampling can systematically miss work on a 30-second scrape cycle. Totals use the unrounded group measurements. Individual maxima can occur at different times.

The run took 294.2 seconds including attachment and rollback. All three timed scrapes were healthy. A later scrape arrived, and the exact earlier click sample remained queryable. The gateway identity and start time matched. Rollback removed the rehearsal tier and its temporary volume, then we stopped the app separately.

## How to use this result

Both windows already enable structured logging, correlation and instrumentation. They isolate adding the monitoring containers and scraping only approximately. The second window benefits from additional JVM warm-up and can see different garbage collection, cache use and background activity. Dashboard users were idle. The observation excludes startup, builds, compaction over a full retention period, browser assets and edge TLS. Avoid attributing a small latency or app-memory difference to monitoring alone.

Five hundred open connections do not specify requests per second. Some may be idle. Active tabs may poll, reload assets or submit writes at very different rates. This check has no simultaneous users and makes no claim about 500 connections, peak traffic or safe capacity.

Before considering shared hosting, use approved aggregate traffic measurements to model active tabs, calls per poll, payload sizes, bursts and score writes separately. In an approved representative environment, repeat across game traffic and deployment overlap. Include pool waits, tail latency, errors, memory pressure, CPU throttling, disk growth and missed scrapes. Compare against the [operating budgets](observability.md#operating-budgets-and-response), including the 576 MiB and 0.8 CPU combined monitoring limits. Leave room for the rest of the app and the operating system. Leave the hosted pilot off until those checks establish enough headroom.
