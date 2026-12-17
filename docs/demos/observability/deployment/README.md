# Deployment rehearsal and cost review

[Watch the narrated walkthrough](narrated.mp4) · [Read the captions](narrated.srt) · [See the command output](results.txt) · [Run the rehearsal](../../../monitoring-rehearsal.md)

The video uses timed screenshots from the December 10 local drill, the proposed topology and the offline calculator. The command panels format actual helper output plus Docker service and HTTP checks. The Grafana screenshot comes from the authenticated local dashboard. The narrator speaks with a locally generated blend of the Michael and Fenrir synthetic voices from [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M). No AWS resources were configured.

## Proposed hosting

Read the [release plan](../../../monitoring-deployment.md) and [pricing assumptions](../../../monitoring-costs.md). Open [index.html](index.html) from a local checkout in a browser to change host size, disk, egress, extras and labor. GitHub displays its source. The file needs no server, sign-in or network.

![Two Compose projects on the same league host](topology.png)

## What ran locally

The rehearsal used two Compose projects on a developer machine. The application already had the instrumentation and internal scrape network when the drill began. The three changes below sampled 90 successful gateway-to-league reads out of 90. Each also passed a separate HTTP check afterward. Sampling cannot exclude interruptions between requests. This does not time an application rollout or prove cross-host transport, production capacity, notification delivery or recovery after a host failure.

### 1. Attach collectors

The helper required a successful authenticated dashboard request, rejected anonymous access, exercised 11 dashboard queries and checked five loaded alert rules. From the application network the normal API responded while the management connection was refused. The private collector saw the zero baseline for failed game operations. One allowed action increased the schedule counter by one. At capture time the short-window rate panel had no data yet. The counter was the assertion.

![Attach output and service checks](attach.png)

![Authenticated Grafana showing one schedule action](dashboard.png)

### 2. Replace the monitoring containers

All three collector container IDs changed. The original timestamp and value survived on the persistent metrics volume. The gateway container and start time stayed the same.

![Replacement output and continuity checks](recreate.png)

### 3. Detach the monitoring project

The rehearsal removed its own disposable metrics volume, credentials and monitoring containers. The gateway answered another seasons request. Only then did we stop the synthetic app separately. A real rollback would preserve evidence under an approved retention policy.

![Rollback output with the application still running](rollback.png)

### 4. Check the budget before selecting a host

Default to the existing league host with enough spare capacity, one private scrape and independent outage detection. The second image illustrates why networking deserves a separate estimate only if a move to another host becomes necessary. Labor and unpriced services are excluded. See the [local footprint comparison](../../../monitoring-footprint.md) and [game-night protection plan](../../../game-night-protection.md).

![Existing host with no new infrastructure](costs.png)

![Fallback only, a separate small host with a new public NAT gateway](nat.png)

## Repeat the visual checks

Use Node 22, local Chrome and the [rehearsal prerequisites](../../../monitoring-rehearsal.md). Run from the repository root. The first command group tests layout and estimates at 390 and 1440 CSS pixels. It writes new images outside the checkout.

```sh
qa="$(mktemp -d)"
npm install --prefix "$qa" --no-audit --no-fund playwright@1.65.2
export NODE_PATH="$qa/node_modules"
media=docs/demos/observability/deployment
node "$media/review.cjs" "$qa"
```

To repeat the deployment capture, first build the two JARs as documented. Use an idle local Docker engine and a fresh demo. The capture runs **attach, recreate and rollback**, including removal of the temporary monitoring volume. It saves the output panels, a dashboard image and the transcript. Inspect all media before sharing. If interrupted, follow the [recovery steps](../../../monitoring-rehearsal.md) in that checkout.

```sh
python3 deploy/observability/demo.py app-up
node "$media/capture.cjs" "$qa/drill"
python3 deploy/observability/demo.py down
```
