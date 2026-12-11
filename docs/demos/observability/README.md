# Local validation · December 10, 2026

[Run the demo and repeat the checks](../../observability.md) · [Watch the 15-second walkthrough](walkthrough.mp4)

[Deployment rehearsal, costs and evidence](deployment/README.md) · [Proposed infrastructure](../../monitoring-deployment.md)

All evidence uses synthetic traffic. The recording joins two browser captures and omits the scrape wait. Home uses empty fixture responses for unrelated content. The click, gateway, Prometheus scrape and Grafana views are real. The gateway chart includes deliberately induced game-service errors and a historical scrape outage.

| Check | Observed result |
| --- | --- |
| Java 21, each service, `bash ./gradlew --no-daemon --max-workers=2 test bootJar` | Gateway 142, league 12, game 49, stats 4. All 207 passed with no skips across the recorded runs. |
| Frontend, Node 22 and 24 locally, `npm ci`, `npm test`, `npm run lint`, `npm run build` | 34 passed. Lint had 14 warnings and zero errors. Build passed with a large-chunk warning. CI uses its pinned Node version. |
| `python3 -m unittest discover -s scripts/tests -v` | Eighteen passed, including private file permissions, rotation, cleanup and parity across the three independent receiving filters. |
| `bash deploy/observability/check.sh` | Compose, Prometheus, five alert rules and Alertmanager configuration validated. Rule fixtures cover firing, recovery, suppression of noisy percentage alerts and a single observed game operation failure on a quiet rink. A counter reset alone does not fire that warning. |
| `python3 demo.py up` and `python3 smoke.py` in the demo directory | A real seasons read returned 200 with one matching gateway and league ID. A forged incoming ID was replaced. The public scrape was denied. Invalid, oversized and GPC submissions added no counts. Both provisioned dashboards accepted their queries. Generated credentials were absent from rendered Compose configuration, configured container environments and demo logs. |
| `node capture.cjs` with the documented local setup | Chrome followed Choose your league. The real POST returned 204 without Cookie, Authorization or Referer. The scraped counter rose from 1 to 2. Other graph traffic came from local scripts. |
| Manual outage drill | Stopped the demo gateway, observed the pending rule and active local Alertmanager alert, restored the gateway, verified `up=1` and an empty active alert list. No notification left the demo. The included `outage.py` automates the same drill. |

The browser and outage captures preceded the switch to per-run demo credentials and a defensive change that preserves application responses if meter recording fails. The updated two-service smoke check was repeated with the generated files. The Java suite checks this failure case. Local resource limits are trial budgets. See the [local resource comparison](../../monitoring-footprint.md) for the workload and its limitations. No peak-load, long-retention, external paging, live deployment or production privacy validation was performed. Only the league hop was exercised across running JVMs. Game and stats built and passed their tests. This evidence does not establish production readiness.

### Streaming uploads and request IDs

The gateway suite was rerun after changing RestTemplate correlation. [CorrelationTest](../../../backend/api-gateway/src/test/java/com/obhl/gateway/observability/CorrelationTest.java) uses loopback listeners and a small synthetic multipart file. The prior Spring hook buffered the outgoing body. The new test confirms the actual request supports streaming, arrives with one replacement ID and contains the fixture. This does not measure memory under large concurrent uploads.

A separate check reproduced a request ID crossing a redirect to a second port. With the Apache hook, both the shared and standalone clients still follow the ordinary redirect and the second listener receives no ID. The test also checks disabled instrumentation and Apache's refusal to follow a cross-origin redirect carrying Authorization. Feign uses a separate path and its redirect behavior was not tested.

### Quiet game validation

Run the gateway tests above for `TelemetryTest`. The filter test covers all four game write verbs, an exception and exclusions for reads, other resources, successful writes and 4xx responses. It verifies a zero baseline and no application labels on the added counter. The rule fixtures in `deploy/observability/alerts.test.yml` inject one increase and a separate reset. The independent rehearsal checks that the real gateway exports the zero baseline and that Prometheus loaded the rule. These are separate checks. No real game was changed and no external warning was delivered.

## Browser and monitoring evidence

![Synthetic Home with the instrumented league chooser](home.png)

![Grafana aggregate Home interaction counts](interactions.png)

![Gateway metrics, synthetic errors and historical alert](gateway.png)

![Local Alertmanager during the deliberate outage](alert.png)

## Narrated walkthrough

[Watch the captioned walkthrough](narrated.mp4) · [Read the timed transcript](narrated.srt)

The walkthrough uses a locally generated blend of the Michael and Fenrir synthetic voices from [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M). The captions follow the narration. Some parts of the original recording play more slowly or pause so you can see the result. The original silent capture remains available above.
