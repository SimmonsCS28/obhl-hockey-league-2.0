# Monitoring on the existing league host

**Proposal for Cole · December 10, 2026 · no production changes**

Start with **one EC2 instance, two Compose projects and one independent uptime check**. Target $0 in new monthly infrastructure if the existing host has room and a suitable external check is available. Another 10 GB of gp3 would cost about $0.80/month. Reserve a second instance for a measured capacity problem or a requirement to keep collecting during a host failure.

Jordan expects at most four concurrent scorekeepers, mostly schedule browsing and search, and fewer than 500 simultaneous connections at peak. These are planning estimates. A connection can sit idle or carry many requests. Avoid sizing servers or setting a global rate limit from that count.

[Run the deployment rehearsal](monitoring-rehearsal.md) · [Local resource measurements](monitoring-footprint.md) · [Costs and assumptions](monitoring-costs.md) · [Game-night protection](game-night-protection.md) · [Dashboard and incident guide](observability.md)

![Two Compose projects on the existing EC2 host](demos/observability/deployment/topology.png)

## What Cole needs to decide

Keep the existing EC2 and Docker Compose deployment. The league needs one private scrape target. Compose already lets us stop monitoring without stopping score entry. Kubernetes would add a control plane to operate on the same machine, and a failure of that machine would still take down both projects.

For the pilot, confirm spare capacity during a game and a build, choose who gets alerts, and arrange an outside uptime check. Leave the hosted pilot off until those checks and approvals are in place. The rest of this guide covers installation, verification and rollback for the operator.

## Keep collection simple

* **Application project.** [Host nginx](../deploy/oldbuzzardhockey.nginx) handles HTTPS. The [existing Compose stack](../docker-compose.yml) serves React, the gateway, league, game, stats and PostgreSQL. Spring emits bounded request metrics and correlated JSON logs. Retain and rotate logs locally. Keep optional Home interaction counters off pending privacy approval.
* **Monitoring project on the same machine.** One Prometheus scrapes the gateway every 30 seconds and evaluates five rules. Grafana reads that store. Alertmanager groups notifications. The app never waits for this project to respond. No customer data, database credentials, Docker socket, public dashboard, central log archive or new cloud role is needed by these containers.
* **Outside the machine.** Use an approved independent HTTPS check for expected site content and a safe API response. Deliver failures and recoveries through a channel that survives host loss. Confirm who receives them. If no existing service is suitable, obtain a quote or identify another trusted machine before promising coverage. Without this check, host loss can silence every local alert.

### Where a sidecar helps

The application already exports Prometheus metrics directly. One scraper can serve the whole deployment. Running an OpenTelemetry agent beside every JVM would add four processes, their configuration and their upgrade lifecycle. Revisit an agent when there is a concrete need for tracing, redaction before export or multiple destinations.

Use a **single gateway proxy sidecar only if needed** to isolate the scrape endpoint. It would serve only a private metrics read. Keep the network restrictions below in either design. Keep the time series store, dashboards and alerts in their own project so a gateway rebuild does not replace them. The local drill exercises this independent lifecycle. It uses a synthetic network and does not deploy a proxy.

## What actually ships today

The [release workflow](../.github/workflows/deploy-production.yml) can run after a main push. It uses the production environment gate, OIDC and AWS Systems Manager to run the [host deployment script](../scripts/deploy/deploy.sh) in us-east-1. The [retired ECS/RDS dev stack](../terraform/environments/dev/DESTROYED_STACK_RECORD.md) is historical. GitHub Actions runs tests and ships application changes. The collectors stay on the EC2 host between releases.

This draft adds local tooling and CI. It leaves production startup, host nginx and the release workflow unchanged. There is no automatic installation on merge. Cole reviews the draft on GitHub. Obtain separate explicit authorization for merge, production inspection, deployment, enabling collection, external services or spending. Record the approved revision, operator, rollback owner and budget.

## 1. Check room on the host

The important overlap is an app build, PostgreSQL and game traffic sharing the machine. Post-deploy snapshots cannot establish peak headroom. After approval, compare a busy game window and a rebuild with their normal baselines. Check minimum available memory, CPU and burst credits, disk bytes and inodes, image growth, restarts, database pressure and game request latency. Use aggregate measurements. Keep sensitive host details out of public issues.

The three monitoring containers are capped at **576 MiB and 0.8 vCPU combined**. Those are ceilings. The [local sample](monitoring-footprint.md) gives a separate observation under gentle synthetic traffic. Allow room for the OS, builds, instrumentation and compaction. Keep at least 2 GiB working space beyond normal database and build growth. Stay below the deploy script’s 80% cleanup threshold. Retain up to seven days or 512 MB of Prometheus blocks. The write-ahead log, active data and image layers need additional space.

If there is insufficient headroom, keep the hosted pilot off. First reduce retention or pause the dashboard when idle if that addresses the measured bottleneck. Stop the trial for OOMs, repeated restarts, sustained throttling, unsafe disk pressure or degraded scoring. Move collection elsewhere only if the constraint persists or independent history becomes necessary.

## 2. Set up the private scrape path

The [runnable rehearsal](../deploy/observability/rehearsal.yaml) attaches Prometheus to a dedicated internal Docker bridge on an already instrumented app. Grafana and Alertmanager stay on the monitoring network. The rehearsal gateway binds metrics only to the scrape interface. Only the older combined demo uses a wildcard metrics listener. Neither setup isolates all ports. The collector can still reach the gateway API, and the gateway can reach the Prometheus UI. Never copy disposable database settings or the shared review login to production.

For the reviewed host configuration, choose the simplest option that passes the access checks.

1. Prefer direct scraping on a dedicated internal bridge with only the gateway and Prometheus attached. Bind the gateway management listener on 9101 specifically to its scrape interface. The rehearsal resolves a network-specific alias to select the bind address. Verify the resulting address after each restart. Use an explicit reserved private address if the host cannot resolve it reliably. No published management port. Restrict the scraper to the management listener. Check isolation again after replacement.
2. If that interface cannot be isolated, keep 9101 on gateway loopback. Attach a small path-restricted relay sidecar in the gateway network namespace. Bind its listener only on the scrape interface and allow only GET of `/actuator/prometheus`. Deny other paths and queries. Recreate the relay whenever the gateway is replaced, including during frontend reconciliation.
3. Verify a successful scrape and denied access from the public edge, unrelated app containers and other networks. In either design use interface-specific listeners or explicit network ACLs. A relay sharing the gateway namespace does not isolate the gateway API by itself. Deny collector access to the app API and database, including through host-published ports. Restrict the Prometheus UI to its monitoring network. Test both directions and host-port bypass after replacements. If the checks fail, stop. Do not fix connectivity by exposing management to the internet.

No additional EC2 instance, public IP, NAT gateway or inter-host TLS setup is required for this design. If placement changes later, use protected transport with verified peer identities and narrowly restricted ingress.

## 3. Install the monitoring project separately

Prepare a standalone, versioned production manifest in a later approved release. Use the existing Docker Engine and Compose installation. The example below describes that future release. Use the [local commands](monitoring-rehearsal.md) today.

| Input | Operator action |
| --- | --- |
| Reviewed release directory | Use a fixed monitoring project name across releases. Pin reviewed images, set restart policies and resource limits, rotate logs and keep the prior compatible release. Mount configuration read-only. |
| [Scrape configuration](../deploy/observability/prometheus.yml) and [rules](../deploy/observability/alerts.yml) | Keep job `gateway`, allowlists, scrape limits and `alerts:9093`. Set the private target to the approved alias and port. Join only Prometheus to the external app-owned scrape bridge. |
| [Grafana provisioning](../deploy/observability/grafana) and [panels](../deploy/observability/panels) | Preserve datasource UID and internal service names. Publish Grafana only to loopback. Require individual sign-in through approved private access such as Systems Manager port forwarding. Disable anonymous access and self-signup. Keep admin privileges restricted. |
| State and credentials | Use stable, restricted volumes on encrypted storage. Preserve metrics, dashboard state and silences across replacements. Supply secrets as protected runtime files. Decide whether losing local history after a disk failure is acceptable. Price and test backups if needed. |
| [Alert routing](../deploy/observability/alertmanager.yml) | The demo sends nothing externally. Approve a primary and backup, install a secret-backed receiver and verify actual delivery, acknowledgement and resolution before relying on it. |

Validate privately with Compose, promtool and amtool. With the same project name and manifest throughout, run `config -q`, `pull`, `up -d` and `ps`. Check at least two fresh scrapes, the sample budget, dashboard authentication, both dashboard definitions and populated gateway data. Confirm that replacing the collectors preserves a historical timestamp and value. Click panels may be empty while collection is off.

## 4. Integrate with the existing release path

* **Pin the approved revision.** The workflow fetches the bootstrap script from current main and the host script fetches main again. Address this in a separate release review before rollout. Pin both to the approved immutable SHA and stop on drift before executing or changing the app. The existing dry-run target option cannot pin a real deployment.
* **Make settings survive ordinary releases.** The host script uses plain Compose, stops for base Compose or migration changes and may only warn about deployment files. Preserve manual review. Put reviewed settings in the effective configuration on every build. Reconcile affected services explicitly when changing environment settings. Test a second routine release in isolation. Tag known-good images before cleanup. This feature adds no migration. Review existing Hibernate startup behavior, drift and backup recovery before restarting.
* **Turn on metrics first.** Append `observability` to active Spring profiles. Use `docker,observability` on game and stats to preserve settings and suppress SQL logging. Start with gateway and league. Match a synthetic request ID across both, verify health and private access, then extend to the other services. Keep `OBHL_INTERACTIONS_ENABLED=false`. Check gateway replacement and fresh scrapes after frontend deployment too.
* **Test incident response.** Verify a low-volume game operation failure warning, a missed scrape and recovery in isolation. Check the independent public probe separately. Never deliberately interrupt production for the drill. The normal frontend bundle check cannot establish monitoring health.
* **Add interaction counts last, if approved.** Follow the [edge checklist](game-night-protection.md) and the [privacy controls](observability.md). Add a default-off `VITE_OBHL_INTERACTIONS` build argument to Compose and the [frontend Dockerfile](../frontend/Dockerfile) before the Vite build. Keep local override files out of the build and preserve tracked production defaults. Enable the handler first. Verify one allowed action, DNT/GPC suppression, bounded rejection and absence of raw click data from retained logs. Runtime nginx variables cannot change a built bundle.

## 5. Roll back without disturbing games

1. If limits affect legitimate traffic, restore the previous reviewed edge configuration and verify durable scoring. If privacy is at issue, block interactions including aliases, turn off the handler, rebuild with clicks disabled and test cached clients.
2. If resource pressure appears, stop **only** the monitoring project. Preserve its volumes under the approved policy. Keep the independent probe running. On a configuration failure, restore the last compatible release and reconcile the monitoring project.
3. For full removal, restore the previous application settings, profiles and images with an approved forward revert. Remove any relay, private listener and bridge attachment. Check public health, saved game state, normal latency and closed scrape access. Never tear down the league project or erase its database and media.
4. Record what failed, retained data and deletion dates. Revisit separate hosting only with evidence and a new decision. No automatic purchase or deployment follows a failed trial.
