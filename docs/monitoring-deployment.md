# How OBHL could deploy monitoring

**Decision for Cole · December 10, 2026 · proposal only**

Start with the [local deployment rehearsal](monitoring-rehearsal.md). For a hosted pilot, prefer an existing trusted machine separate from the league host if it has private connectivity, a patch owner and measured spare capacity. Otherwise budget for a small separate EC2 instance. Only consider sharing the league host after measuring a busy game window and a deployment. Losing that host would take down both the league and its local alerts.

[Monthly estimates and assumptions](monitoring-costs.md) · [Interactive diagram and calculator](demos/observability/deployment/index.html) (open the checked-out HTML in a browser) · [Metrics, alerts and incident response](observability.md)

![Proposed deployment and access boundaries](demos/observability/deployment/topology.png)

## What exists and what this branch actually does

| Boundary | Today | Proposed pilot |
| --- | --- | --- |
| Release | [GitHub Actions](../.github/workflows/deploy-production.yml) gates the production job, uses OIDC and sends the [host deploy script](../scripts/deploy/deploy.sh) through Systems Manager in us-east-1. A main push can start this path. | Keep application delivery there. Review a separate versioned collector release with its own target and rollback. CI runners cannot host a continuously running monitor. |
| League | [Host nginx](../deploy/oldbuzzardhockey.nginx) routes the site to the frontend and three API prefixes to the gateway. [Compose](../docker-compose.yml) runs these with league, game, stats and PostgreSQL on EC2. The [old ECS/RDS dev environment](../terraform/environments/dev/DESTROYED_STACK_RECORD.md) was retired. | Enable structured logs and correlation on selected JVMs. Scrape only the gateway. Keep the database, media, authentication secrets and game traffic out of the monitoring project. |
| Monitoring | This PR adds an opt-in application profile, local dashboards, rules and a disposable rehearsal. Normal startup leaves them off. | Private Prometheus pulls metrics. Grafana reads Prometheus. Prometheus sends alerts to Alertmanager. A separate external check covers website and host loss. No public monitoring URL or central log archive. |

GitHub deployment history shows builds and serving workloads share the host. Post-build snapshots cannot establish peak headroom. Verify effective routing, network placement, capacity and release permissions with the operator. This review used repository files and GitHub Actions history without contacting the production host. There is no provisioning job or production overlay in this PR. Merging alone would neither install the stack nor authorize a rollout.

## 1. Approve a site and a budget

Cole reviews the PR on GitHub. Obtain separate explicit permission before merging, inspecting production, provisioning resources, enabling collection, spending or deploying. Record the approved revision, operator, cost ceiling, notification destination, escalation backup, privacy decision, maintenance window and rollback owner. Keep interactions off until separately approved.

At an authorized assessment, sample available memory, CPU and credits, disk bytes and inodes, image/build peaks, database growth, restarts and gateway latency through a busy game and a rebuild. Use aggregate measurements. Do not copy logs or league data into tickets.

* The three containers have combined ceilings of **576 MiB and 0.8 vCPU**. Budget separately for the OS, TLS relay, JVM instrumentation, image updates and compaction. On a shared host, a proposed minimum is the container ceiling plus 512 MiB spare **at the measured trough**, after allowing for those extras. Keep at least 2 GiB for metrics beyond normal build and database growth, and remain below the deploy script’s 80% cleanup threshold. Reject co-location if measurements are missing or the margin is uncertain.
* Trial acceptance criteria are zero new OOMs or restarts, no sustained CPU throttling, no missing scrapes, and no material regression against comparable traffic. As an initial stop rule, investigate and revert if matched-load p95 rises over 10% for two five-minute windows. Use repeatable synthetic requests if traffic is sparse. Record a baseline first.
* Set a spend alert below the approved ceiling and review actual charges and resource trends after day one and day seven. An alert does not cap billing.

## 2. Prepare the monitoring host separately

These are changes for a later reviewed release. **Never install the demo Compose file on the league host.** It creates disposable database state, uses synthetic settings and permits anonymous dashboard viewing. The rehearsal proves container lifecycle on one developer machine. It does not provision AWS, TLS, a receiver or a production identity.

1. For the separate EC2 option, inventory the VPC, subnet, private routes, DNS and management path. Propose an encrypted gp3 root disk, an x86 Linux image supported by the pinned containers, automatic security patch ownership, IMDSv2 and a narrowly scoped Systems Manager instance role. Prefer an existing managed private subnet with outbound package, registry and management access. A subnet with no such path needs a separate connectivity estimate. Avoid new NAT infrastructure just for this pilot.
2. Allow no public inbound ports. Permit only the monitoring security group to reach a **private TLS relay** on the league host, for example TCP 9443. Restrict management sessions to named operators and the monitoring target. Limit outbound access to management, approved update sources, DNS/time, the relay and the approved receiver. Use a separate target role for any future GitHub delivery. Never reuse the application deployment role to manage an additional host by default.
3. Install Docker Engine and Compose v2 through the approved host setup. Deliver a reviewed, checksummed release directory per revision. Copy only the monitoring definitions, provisioned dashboards, rules and environment-specific templates. Pin image digests after review. Keep the previously working release and preserve data volumes during changes. No Docker socket, database credentials or application checkout is needed on the collector.
4. Use a separate Compose project with a private network, bounded rotating logs and the [tested resource limits](../deploy/observability/compose.yaml). Persist Prometheus data, Alertmanager silences and Grafana state in restricted encrypted storage with the container UIDs as owners. Keep rules and dashboards versioned and mounted read-only. Decide whether losing seven days of metrics is acceptable. If snapshots are required, price them, set expiry and test restore. Check retention against actual disk use, including WAL and compaction.
5. Publish only Grafana to host loopback. Require authentication, individual viewer accounts and limited admin access. Use an authorized Systems Manager port-forwarding session to reach it. Disable anonymous access and self-signup. Keep Prometheus and Alertmanager private even from ordinary dashboard viewers. Supply TLS keys, bootstrap credentials and receiver tokens as restricted runtime files from the approved secret store. Replace demo credentials and rotate on access changes.

### What the operator would ship

Use the [rehearsal project](../deploy/observability/rehearsal.yaml) as a tested example of the lifecycle. Build a **standalone** release for a second host. Its manifest cannot extend the local demo or depend on a Docker network on a different machine.

| Release input | Destination and change |
| --- | --- |
| Reviewed standalone Compose manifest | Separate project with only `prometheus`, `alerts` and `grafana`. Assign stable external volumes for retained state. Set restart policies, limits and log rotation. Replace demo admin setup with managed credentials. |
| [Scrape configuration](../deploy/observability/prometheus.yml) and [rules](../deploy/observability/alerts.yml) | Read-only Prometheus configuration directory. Replace the target as below. Keep the local service address `alerts:9093` for rule delivery. |
| [Grafana provisioning](../deploy/observability/grafana) and [panels](../deploy/observability/panels) | Read-only provisioning and `/panels` mounts. Preserve the datasource UID and internal Prometheus URL. Use a separate writable Grafana data volume. |
| [Alert routing template](../deploy/observability/alertmanager.yml) | Mount a reviewed replacement with the real receiver **only** after delivery approval. Keep receiver credentials outside Git and job output. |

For a future operator release, validate the pinned configuration before switching the active release directory. Use a fixed project name across revisions. The intended Compose sequence is `config -q`, `pull`, `up -d`, then `ps` and the acceptance checks below. Run each with the same explicit project and manifest. On failure, select the last compatible release and reconcile again without deleting volumes. Check state-format compatibility before any downgrade. This sequence describes the future manifest. For runnable commands today use the [isolated rehearsal](monitoring-rehearsal.md).

## 3. Connect the app without opening a public scrape route

**Proposed two-host path.** Keep the management listener on loopback inside the gateway container at 9101. Add a minimal TLS reverse proxy sharing that network namespace, with a read-only configuration and a dedicated client CA. Declare the TLS port mapping on the gateway service that owns the network namespace, bound only to the host’s private address. Allow only authenticated GET requests for the exact metrics path, reject queries and every other route. Require both the security-group restriction and mutual TLS. Review Docker forwarding rules and verify denial from an unrelated container and an untrusted network. Coordinate relay restart when the gateway container is replaced. The public nginx virtual host must never proxy this port.

Replace the demo target in a separately reviewed copy of [prometheus.yml](../deploy/observability/prometheus.yml). Keep the existing job name, allowlist, interval, sample, label, body and timeout limits. The following fragment belongs inside the gateway scrape job. Use the approved private DNS name in both the server certificate SAN and target. Mount the CA and client identity read-only, test renewal and reload, and reject untrusted or expired certificates.

```yaml
scheme: https
metrics_path: /actuator/prometheus
static_configs:
  - targets: ["metrics.internal.example:9443"]
tls_config:
  ca_file: /run/monitoring/relay-ca.pem
  cert_file: /run/monitoring/scraper.pem
  key_file: /run/monitoring/scraper-key.pem
```

**Shared-host alternative.** Use a dedicated internal scrape network. Expose only a path-restricted relay on that network or bind management specifically to its private interface. Do not publish port 9101 or join the collector to the application database network. The rehearsal demonstrates network attachment locally. A wildcard listener on a multi-network gateway can also be reached from its other networks. Do not copy that binding into production.

## 4. Deliver in stages and stop on a failed check

| Stage | Change to prepare in a later approved PR | Evidence required before continuing |
| --- | --- | --- |
| Release plumbing | Keep effective settings in reviewed Compose configuration used on **every** rebuild. The host script runs plain Compose and stops for base Compose or migration changes. An ad hoc overlay can disappear on the next deploy. Plan the documented manual reconciliation with the operator. Do not bypass the stop or assume a docs-only or monitoring-only diff ships containers. | Review the exact diff and release SHA, validate rendered settings privately, tag the previous images before cleanup and save configuration and test a second routine deploy in isolation. This feature adds no migration. Check existing Hibernate schema-update settings, drift and the approved backup and restore plan before any restart. |
| Instrumentation | Append `observability` to existing Spring profiles. Put it last in the effective list. For game and stats use `docker,observability` so the Docker profile cannot re-enable SQL logging. Start with the gateway and league. Enable game and stats after verifying propagation. Leave `OBHL_INTERACTIONS_ENABLED=false`. Keep JSON logs local, restrict access and rotate them. | Exercise a synthetic read. Match its response ID across the two services without exporting raw logs. Confirm normal health and routes. Check log volume, redaction, existing log consumers and JVM overhead. |
| Collectors | Start the approved separate project. Use the same internal service names as the provisioned Grafana datasource and alert configuration, or update and test both. Validate rules with promtool, receiver routing with amtool and Compose privately. Start with delivery disabled during setup. | Require a healthy target for at least two scrapes, under 300 retained target samples, both dashboard definitions present and gateway panels populated by synthetic traffic, authentication enforced, wrong client certificate denied and no public scrape path. With clicks off, expect absent interaction series and rejected submissions. Test click deltas only at the optional stage. Recreate a collector and verify an older sample survives. |
| Alert delivery | Replace the local-only receiver with an approved, secret-backed destination. Assign a primary and backup, enable resolved notifications and set escalation timing. Arrange an independent probe outside both hosts that checks HTTPS, expected content and a safe API response. Monitor a missing heartbeat independently. | In isolation, break and restore scraping. Verify firing, receipt by a named person, acknowledgement and resolution. Test independent website and collector loss separately. Never deliberately stop production for this drill. Local Alertmanager state alone cannot confirm delivery. |
| Optional clicks | Approve notice and retention. Limit request size and rate at the edge. Minimize access and error logging across **all** paths that reach the handler, including rewritten API aliases. Enable the server first. The current [frontend Dockerfile](../frontend/Dockerfile) runs Vite at build time. Add an explicit default-off build argument wired through Compose before rebuilding with `VITE_OBHL_INTERACTIONS=true`. A runtime nginx environment change cannot alter an existing bundle. | Verify only the three allowed actions, no identifying labels, DNT/GPC suppression, bounded rejection and exactly one aggregate increment for a permitted synthetic action. Confirm no raw click data appears in retained logs. Check the deployed bundle and cached-client behavior. |

Before enabling the optional click stage, make these changes in the reviewed release.

* In host nginx, handle the exact `/api/v1/telemetry/interaction` POST separately. Require the exact approved Origin and reject cross-site Fetch Metadata. The current application CORS policy is permissive. A plain-text cross-site submission can consume the shared budget even if the response is unreadable. Preserve the content type and privacy headers, strip unnecessary credentials and internal headers, reject query parameters, cap bodies and limit the aggregate rate. Disable access logs there and test error logs on rejections. Keep upload limits unchanged on other paths. Block equivalent normalized paths through `/games-api/` and `/stats-api/`. Close direct public access to the application ports, including 8000. Check effective IPv4 and IPv6 bindings and test for bypass. Validate nginx configuration before a controlled reload.
* Exclude local overrides such as `.env.local` and `.env.*.local` from the frontend build context. Preserve the tracked production defaults. Test both enabled and disabled images. No secrets belong in Vite settings.
* The host script warns about deployment files and cannot infer a rebuild from an environment toggle alone. Include explicit reconciliation of affected services in the approved procedure. Check dependencies because bringing up the frontend can also recreate the gateway. Add explicit relay recreation to the release script whenever the gateway is replaced, including during frontend reconciliation. Verify the new namespace and a fresh scrape.

Use the existing production environment approval separately from PR approval. Before a hosted rollout, fix revision selection in a separate release review. The workflow fetches the bootstrap script from current main and the host script fetches main again. Require the approved immutable SHA for both, verify it before executing or changing the app, and stop on drift. The existing dry-run target option cannot pin a real deployment. A manual check before approval alone leaves a race. The application job’s frontend check does not verify the private monitoring stack. Record the checks above alongside the release. After a normal gateway rebuild, repeat target, authentication and public-denial checks.

## 5. Roll back independently

1. For privacy concerns, disable server collection immediately and block the interaction route at the edge, including aliases. Rebuild the frontend with collection off. Verify rejection for old cached clients and no new events from the replacement bundle.
2. If alerts misroute, inform the approved operator, keep independent coverage and restore the previous receiver configuration. If collectors cause pressure, stop only the monitoring project and revoke its relay access. Preserve volumes for the agreed retention window. Never run a project-wide teardown against the app.
3. Restore the previous reviewed settings and images, including all original Spring profiles. Use a reviewed forward revert for source changes so the host can fast-forward. Remove the relay, certificate grants and private ingress rule. Recheck public health, gateway-to-service reads, latency, closed scrape access and absence of new telemetry. This feature introduces no application tables. Verify existing schema integrity separately.
4. Record the reason, residual data, deletion date and next decision. If retiring paid infrastructure, separately authorize disposal of volumes, snapshots, addresses and other billable resources after preservation requirements are met. Stopping compute alone leaves storage charges.
