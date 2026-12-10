# Local validation · December 10, 2026

[Run the demo and repeat the checks](../../observability.md) · [Watch the 15-second walkthrough](walkthrough.mp4)

[Deployment rehearsal, costs and evidence](deployment/README.md) · [Proposed infrastructure](../../monitoring-deployment.md)

All evidence uses synthetic traffic. The recording joins two browser captures and omits the scrape wait. Home uses empty fixture responses for unrelated content. The click, gateway, Prometheus scrape and Grafana views are real. The gateway chart includes deliberately induced game-service errors and a historical scrape outage.

| Check | Observed result |
| --- | --- |
| Java 21, each service, `bash ./gradlew --no-daemon --max-workers=2 test bootJar` | Gateway 138, league 12, game 49, stats 4. All 203 passed with no skips. |
| Frontend, Node 24 locally, `npm ci`, `npm test`, `npm run lint`, `npm run build` | 34 passed. Lint had 14 warnings and zero errors. Build passed with a large-chunk warning. CI uses its pinned Node version. |
| `python3 -m unittest discover -s scripts/tests -v` | Thirteen passed, including private file permissions, rotation, cleanup and parity across the three independent receiving filters. |
| `bash deploy/observability/check.sh` | Compose, Prometheus, four alert rules and Alertmanager configuration validated. Rule fixtures covered firing, recovery and low-volume suppression. |
| `python3 demo.py up` and `python3 smoke.py` in the demo directory | A real seasons read returned 200 with one matching gateway and league ID. A forged incoming ID was replaced. The public scrape was denied. Invalid, oversized and GPC submissions added no counts. Both provisioned dashboards accepted their queries. Generated credentials were absent from rendered Compose configuration, configured container environments and demo logs. |
| `node capture.cjs` with the documented local setup | Chrome followed Choose your league. The real POST returned 204 without Cookie, Authorization or Referer. The scraped counter rose from 1 to 2. Other graph traffic came from local scripts. |
| Manual outage drill | Stopped the demo gateway, observed the pending rule and active local Alertmanager alert, restored the gateway, verified `up=1` and an empty active alert list. No notification left the demo. The included `outage.py` automates the same drill. |

The browser and outage captures preceded the switch to per-run demo credentials and a defensive change that preserves application responses if meter recording fails. The updated two-service smoke check was repeated with the generated files. The Java suite checks this failure case. Local resource limits are trial budgets. A single low-load sample showed all three monitoring containers below their limits. No peak-load, long-retention, external paging, live deployment or production privacy validation was performed. Only the league hop was exercised across running JVMs. Game and stats built and passed their tests. This evidence does not establish production readiness.

## Browser and monitoring evidence

![Synthetic Home with the instrumented league chooser](home.png)

![Grafana aggregate Home interaction counts](interactions.png)

![Gateway metrics, synthetic errors and historical alert](gateway.png)

![Local Alertmanager during the deliberate outage](alert.png)

## Narrated walkthrough

[Watch the captioned walkthrough](narrated.mp4) · [Read the timed transcript](narrated.srt)

The rink announcer is a synthetic Codex voice generated locally with eSpeak NG. This cut slows the same browser footage and holds the final frame for narration. The original silent capture remains available above.
