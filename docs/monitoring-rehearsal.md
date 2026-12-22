# Attach and roll back monitoring on a running local app

This drill is a local review of [#104](https://github.com/SimmonsCS28/obhl-hockey-league-2.0/issues/104). It uses disposable synthetic data and two independent Compose projects. Cole's approval is still required for decisions and any real rollout. No production workflow, host, account, database or external alert destination participates.

The first project runs PostgreSQL, league and gateway. Start it once with the observability profile enabled. The gateway already has a private management listener and a separate internal scrape bridge. The second project joins **only Prometheus** to that bridge. Grafana and Alertmanager stay on the monitoring network. The collector never joins the application database network. No container mounts the Docker socket. The host-side operator uses the local Docker CLI.

In this rehearsal Spring resolves the dedicated Docker alias `gateway-metrics` at startup and binds the management listener to that interface. The helper verifies a real scrape from the monitoring network. From a database-network peer it also checks that the normal API responds and the management connection is refused. The collector can still reach the gateway API on 8000 and the gateway can reach Prometheus on 9090. A hosted rollout must restrict that access and verify isolation after every rebuild. The combined developer demo uses a broader listener to support its single network layout.

Only [Grafana](http://127.0.0.1:18230) is published by the monitoring project, on loopback with authentication. The existing demo API remains on loopback port 18200. Neither Prometheus, Alertmanager nor the management listener gets a host port. The [combined development demo](observability.md) has different access settings. Stop that demo from its own checkout before beginning this drill.

[Proposed hosted rollout](monitoring-deployment.md) · [Resource comparison](monitoring-footprint.md) · [Monthly costs](monitoring-costs.md) · [Screenshots, narrated walkthrough and observed results](demos/observability/deployment/README.md)

## Run the rehearsal

Use Java 21, Python 3.9+, a local Docker engine and Compose v2.24.4 or newer with support for `!reset`. Allow initial dependency and image downloads. Use a checkout Docker can mount. Keep the app idle while the script checks the exact click increment.

```sh
# From the repository root
for service in api-gateway league-service; do
  (cd "backend/$service" && bash ./gradlew --no-daemon bootJar) || exit 1
done
python3 -m unittest discover -s scripts/tests -v
cd deploy/observability
bash check.sh
python3 demo.py app-up
python3 -u rehearsal.py attach
```

The attach step waits for an actual gateway-to-league read, checks the existing network membership and starts a randomly named monitoring project. It verifies anonymous access returns 401, authenticates as the local reviewer, checks both provisioned dashboards and executes their queries through Grafana. It also checks five alert rules, the zero baseline for failed game operations and local Alertmanager discovery. Finally it sends one synthetic schedule click and records its value and exact Prometheus scrape timestamp. Expect about two scrape intervals plus startup.

Open [Home interactions](http://127.0.0.1:18230/d/interactions) and [Gateway health](http://127.0.0.1:18230/d/gateway). Sign in as `reviewer` using the generated password from `.rehearsal/dashboard`. Read it privately. Never print it in a shared terminal or include it in evidence. This disposable account initializes Grafana as an administrator. The host directory is owner-only and ignored by Git. Only the password file is mounted read-only into Grafana, with read permission for the container's separate Linux UID. Local administrators and Docker operators can still read it. The script bypasses HTTP proxies, refuses redirects, and keeps credentials out of command arguments and normal output.

```sh
python3 -u rehearsal.py recreate
```

All three monitoring containers must change identity. The script waits for a new successful scrape and checks the dashboards again. It queries the **old timestamp** and requires the same sample time and value. A fresh reading of the same in-memory counter alone could pass without persistent storage. Prometheus retains its named volume during replacement. Grafana reprovisions dashboards from versioned files. Log in again after replacement. Unprovisioned UI edits and local alert silences have no durability guarantee.

```sh
python3 -u rehearsal.py rollback
curl -fsS http://127.0.0.1:18200/api/v1/seasons
```

Rollback deletes this drill's monitoring containers, private monitoring network, temporary metrics volume and login. It leaves the app, database and app-owned scrape bridge in place. The script compares the gateway container identity and start timestamp and verifies that only the gateway remains on the bridge. Each change samples a real seasons read about once a second and fails if a sampled request fails. This is continuity evidence at that resolution. It cannot rule out shorter interruptions.

When finished with the synthetic application, separately stop it and discard its temporary database and credentials.

```sh
python3 demo.py down
```

For unattended validation, use `python3 -u rehearsal.py run` **instead of** the three individual rehearsal commands after `app-up`. It attempts rollback on failure. The gateway CI job exercises this path after the original combined demo smoke test.

## Troubleshooting and rollout boundaries

* If attachment or replacement fails, use `python3 rehearsal.py rollback` from the same checkout before retrying. Keep the private state directory until cleanup completes. The helper checks the project name and ownership before removal. Avoid blanket Docker cleanup. A missing or changed gateway fails the continuity check even if the monitoring resources were removed.
* If authentication fails, verify the current run's login file and sign in again. If a scrape fails, check the existing bridge, management listener and clock alignment. Allow a 30-second scrape interval. If historical data is missing, inspect the monitoring volume attachment. Never substitute a fresh value as proof.
* This drill assumes the application was instrumented and the scrape bridge provisioned **before** attachment. It does not prove that enabling instrumentation, changing host networking or rebuilding the app can happen without downtime. Removing collectors leaves the app's instrumentation enabled. Disabling it separately requires the [application rollback procedure](observability.md#stop-and-roll-back).
* For an approved pilot, keep the collector off the database network. Provide an isolated management path, authenticated and encrypted across machines, and restrict ingress to the collector. Give people individual least-privilege dashboard access. Retain production evidence under an approved policy. Never apply the demo's volume deletion or shared review login to a real deployment.
* Review the [resource limits, retention and alert responses](observability.md#operating-budgets-and-response) against measured peak and deployment load. Test an independent outside-host failure signal and an approved notification receiver. A local same-host drill cannot validate remote delivery, real capacity, privacy compliance, backup restoration or host failure recovery.
