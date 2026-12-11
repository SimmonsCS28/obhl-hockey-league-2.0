"""Attach, replace and remove a private monitoring tier on the synthetic local app."""
import argparse
import base64
from contextlib import contextmanager
from http.client import HTTPException
import json
from pathlib import Path
import re
import secrets
import subprocess
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request


if __package__:
    from .demo import local_only
else:
    from demo import local_only


HERE = Path(__file__).resolve().parent
STATE = HERE / ".rehearsal"
BRIDGE = "obhl-observe-demo_scrape"
APP = ["docker", "compose", "-p", "obhl-observe-demo", "-f", "compose.yaml"]
METRIC = 'obhl_interactions_total{action="view_schedule"}'
PROXY = "/api/datasources/proxy/uid/league/api/v1/"
START = time.monotonic()


def report(message):
    print(f"[{time.monotonic() - START:5.1f}s] {message}", flush=True)


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def output(*args):
    return subprocess.check_output(args, cwd=HERE, text=True).strip()


def compose(project):
    require(re.fullmatch(r"obhl-rehearsal-[a-f0-9]{16}", project), "Invalid rehearsal project")
    return ["docker", "compose", "-p", project, "-f", "rehearsal.yaml"]


def validate_config(config):
    services = config["services"]
    require(set(services) == {"prometheus", "alerts", "grafana"}, "Unexpected monitoring services")
    for name, service in services.items():
        ports = [(p.get("host_ip"), str(p.get("published")), p["target"]) for p in service.get("ports", [])]
        require(ports == ([("127.0.0.1", "18230", 3000)] if name == "grafana" else []),
                "Only the loopback dashboard may be published")
        expected = {"default", "application"} if name == "prometheus" else {"default"}
        require(set(service["networks"]) == expected, "Unexpected monitoring network access")
        require(not service.get("privileged") and "docker.sock" not in json.dumps(service), "Unsafe container access")
    env = services["grafana"]["environment"]
    require(env["GF_AUTH_ANONYMOUS_ENABLED"] == "false" and
            env["GF_SECURITY_ADMIN_PASSWORD__FILE"] == "/run/secrets/dashboard", "Grafana must require login")
    network = config["networks"]["application"]
    require(network.get("external") and network["name"] == BRIDGE, "Wrong application network")


def container(service, args):
    ids = output(*args, "ps", "-q", service).split()
    require(len(ids) == 1, f"Expected one running {service} container")
    return ids[0]


def gateway():
    gateway_id = container("gateway", APP)
    data = json.loads(output("docker", "inspect", "--format",
                             "{{json .Config.Labels}}", gateway_id))
    require(Path(data["com.docker.compose.project.working_dir"]).resolve() == HERE,
            "Use the checkout that started the disposable application")
    require(set(output(*APP, "ps", "--services").split()) == {"db", "league", "gateway"},
            "Start only the synthetic application with python3 demo.py app-up")
    started = output("docker", "inspect", "--format", "{{.State.StartedAt}}", gateway_id)
    return gateway_id, started


def check_bridge(gateway_id, collector=None):
    network = json.loads(output("docker", "network", "inspect", BRIDGE))[0]
    require(network["Internal"] and network["Labels"]["com.docker.compose.project"] == "obhl-observe-demo",
            "Expected the private synthetic scrape network")
    expected = {gateway_id, collector} if collector else {gateway_id}
    require(set(network["Containers"]) == expected, "Unexpected scrape network members")


def check_owner(project):
    # Check stopped containers too. A partial start may have created only a network or volume.
    for cid in output(*compose(project), "ps", "-aq").split():
        labels = json.loads(output("docker", "inspect", "--format", "{{json .Config.Labels}}", cid))
        require(labels.get("com.docker.compose.project") == project and
                Path(labels["com.docker.compose.project.working_dir"]).resolve() == HERE,
                "Refusing to change another checkout's containers")
    for kind, suffix in (("network", "default"), ("volume", "metrics")):
        name = project + "_" + suffix
        if name in output("docker", kind, "ls", "--format", "{{.Name}}").splitlines():
            labels = json.loads(output("docker", kind, "inspect", "--format", "{{json .Labels}}", name))
            require((labels or {}).get("com.docker.compose.project") == project, "Foreign monitoring resource")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


# Never forward a dashboard login to a proxy or redirect target.
HTTP = build_opener(ProxyHandler({}), NoRedirect())


def request(port, path, *, auth=False, body=None, expected=200):
    headers = {}
    if auth:
        raw = b"reviewer:" + (STATE / "dashboard").read_bytes()
        headers["Authorization"] = "Basic " + base64.b64encode(raw).decode("ascii")
    if body is not None:
        headers["Content-Type"] = "text/plain"
    req = Request(f"http://127.0.0.1:{port}{path}", data=body, headers=headers)
    try:
        response = HTTP.open(req, timeout=5)
    except HTTPError as exc:
        response = exc
    with response:
        require(response.status == expected, f"Loopback HTTP {response.status}, expected {expected}")
        return response.read()


def wait(check, description, timeout=120):
    end = time.monotonic() + timeout
    while True:
        try:
            value = check()
            if value:
                return value
        except (RuntimeError, URLError, OSError, HTTPException):
            pass
        if time.monotonic() >= end:
            raise RuntimeError("Timed out waiting for " + description)
        time.sleep(1)


def app_read():
    request(18200, "/api/v1/seasons")
    return True


@contextmanager
def continuity():
    stop = threading.Event()
    readings = []
    def poll():
        while not stop.is_set():
            try:
                readings.append(app_read())
            except (RuntimeError, URLError, OSError, HTTPException):
                readings.append(False)
            stop.wait(1)
    thread = threading.Thread(target=poll)
    thread.start()
    try:
        yield
    finally:
        stop.set()
        thread.join()
    app_read()
    require(all(readings), "A gateway-to-league probe failed during the change")
    report(f"All {len(readings) + 1} gateway-to-league probes returned HTTP 200")


def api(path):
    return json.loads(request(18230, path, auth=True))


def query(expr, at=None):
    params = {"query": expr}
    if at is not None:
        params["time"] = at
    result = api(PROXY + "query?" + urlencode(params))
    require(result["status"] == "success", "Collector rejected the query")
    return result["data"]["result"]


def scalar(expr, at=None):
    rows = query(expr, at)
    require(len(rows) == 1, "Expected a single synthetic time series")
    return float(rows[0]["value"][1])


def check_listener():
    # From the existing app network, prove the gateway resolves and serves its
    # normal API, then require TCP refusal on its management port. A 401/404
    # would still mean a listener was reachable. No application data is printed.
    probe = [*APP, "exec", "-T", "db", "wget", "-T", "4", "-O", "/dev/null"]
    subprocess.run([*probe, "http://gateway:8000/api/v1/seasons"], cwd=HERE,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    blocked = subprocess.run([*probe, "http://gateway:9101/actuator/prometheus"],
                             cwd=HERE, capture_output=True, text=True)
    require(blocked.returncode != 0 and "connection refused" in blocked.stderr.lower(),
            "Expected management connection refusal from the application network")
    report("App network reached the league API but could not connect to the metrics port.")


def verify(project, after):
    check_bridge(gateway()[0], container("prometheus", compose(project)))
    wait(lambda: api("/api/user").get("login") == "reviewer", "authenticated Grafana")
    request(18230, "/api/dashboards/uid/gateway", expected=401)
    report("Anonymous dashboard access denied (401). Reviewer login accepted.")
    wait(lambda: scalar('timestamp(up{job="gateway"})') >= after and scalar('up{job="gateway"}') == 1,
         "a fresh healthy scrape")
    check_listener()
    count = 0
    for uid in ("gateway", "interactions"):
        dashboard = api("/api/dashboards/uid/" + uid)["dashboard"]
        require(dashboard["uid"] == uid and dashboard["panels"], "Missing provisioned dashboard")
        for panel in dashboard["panels"]:
            for target in panel["targets"]:
                query(target["expr"])
                count += 1
    rules = api(PROXY + "rules")["data"]["groups"]
    names = {rule["name"] for group in rules for rule in group["rules"]}
    require(names == {"GatewayScrapeMissing", "GatewayErrors", "GatewaySlow", "GatewaySeriesBudget",
                      "GameOperationFailed"}, "Missing or unexpected monitoring rules")
    require(scalar('obhl_game_operation_failures_total{job="gateway"}') == 0,
            "Expected a zero baseline for failed game operations on the idle demo")
    wait(lambda: api(PROXY + "alertmanagers")["data"]["activeAlertmanagers"], "local Alertmanager discovery")
    report(f"Private scrape healthy. Both provisioned dashboards, {count} queries and five rules verified.")


def save(state):
    temp = STATE / "next.json"
    temp.write_text(json.dumps(state), encoding="ascii")
    temp.replace(STATE / "state.json")


def load():
    require(STATE.is_dir() and not STATE.is_symlink(), "No local rehearsal to manage")
    state = json.loads((STATE / "state.json").read_text())
    check_owner(state["project"])
    return state


def attach(project):
    require(not STATE.exists(), "Roll back the previous rehearsal first")
    identity = gateway()
    check_bridge(identity[0])
    wait(app_read, "the existing gateway and league")
    report("Existing application returned HTTP 200. Only its gateway is on the private scrape bridge.")
    state = {"project": project, "gateway": identity}
    args = compose(project)
    validate_config(json.loads(output(*args, "config", "--format", "json")))
    STATE.mkdir(mode=0o700)
    save(state)
    # Grafana runs as UID 472. Only this file is mounted, read-only. The enclosing
    # directory is owner-only on the host, including on Linux without UID mapping.
    password = STATE / "dashboard"
    password.write_text(secrets.token_hex(32), encoding="ascii")
    password.chmod(0o444)
    with continuity():
        started = time.time()
        subprocess.run([*args, "up", "-d"], cwd=HERE, check=True)
        verify(project, started)
        previous = scalar(METRIC)
        request(18200, "/api/v1/telemetry/interaction", body=b"view_schedule", expected=204)
        sent = time.time()
        wait(lambda: scalar(f"timestamp({METRIC})") >= sent, "the synthetic interaction")
        stamp = scalar(f"timestamp({METRIC})")
        # Query just after the scrape to avoid fractional-second rounding at its boundary.
        value = scalar(METRIC, stamp + 0.1)
        require(value == previous + 1, "Expected exactly one new synthetic click. Keep the demo idle.")
        state.update(stamp=stamp, value=value)
        save(state)
        report(f"Synthetic schedule clicks increased from {previous:g} to {value:g}. Saved the exact scrape time.")
        require(gateway() == identity, "Gateway changed during attachment")
    report("Monitoring attached. Sign in locally at http://127.0.0.1:18230 as reviewer.")


def recreate():
    state = load()
    require("stamp" in state, "Incomplete attachment. Roll back and retry.")
    require(list(gateway()) == state["gateway"], "Application changed since attachment")
    project = state["project"]
    args = compose(project)
    previous = {s: container(s, args) for s in ("prometheus", "grafana", "alerts")}
    check_bridge(state["gateway"][0], previous["prometheus"])
    with continuity():
        started = time.time()
        subprocess.run([*args, "up", "-d", "--force-recreate"], cwd=HERE, check=True)
        require(all(container(s, args) != cid for s, cid in previous.items()), "Monitoring containers did not change")
        report("Replaced all three monitoring containers. Checking the original historical sample.")
        verify(project, started)
        stamp = state["stamp"]
        require(scalar(f"timestamp({METRIC})", stamp + 0.1) == stamp and scalar(METRIC, stamp + 0.1) == state["value"],
                "Historical scrape did not survive replacement")
        require(list(gateway()) == state["gateway"], "Application changed during replacement")
        report("The exact pre-replacement sample survived in the metrics volume. Gateway identity and start time match.")


def rollback():
    state = load()
    project = state["project"]
    args = compose(project)
    with continuity():
        # This uniquely named project and volume exist solely for the disposable drill.
        # Compose never owns the application's external scrape bridge.
        subprocess.run([*args, "down", "--volumes"], cwd=HERE, check=True)
        require(not output(*args, "ps", "-aq"), "Monitoring containers remain")
        require(project + "_metrics" not in output("docker", "volume", "ls", "--format", "{{.Name}}").splitlines(),
                "Disposable metrics volume remains")
        require(project + "_default" not in output("docker", "network", "ls", "--format", "{{.Name}}").splitlines(),
                "Disposable monitoring network remains")
        for name in ("dashboard", "next.json", "state.json"):
            (STATE / name).unlink(missing_ok=True)
        STATE.rmdir()
        require(list(gateway()) == state["gateway"], "Application is missing or changed. Monitoring removed.")
        check_bridge(state["gateway"][0])
    report("Removed the rehearsal tier, temporary metrics and login. The original gateway is still running.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["check", "attach", "recreate", "rollback", "run"])
    action = parser.parse_args().action
    local_only()
    project = "obhl-rehearsal-" + secrets.token_hex(8)
    if action == "check":
        validate_config(json.loads(output(*compose(project), "config", "--format", "json")))
        report("Only authenticated loopback Grafana is published. Only Prometheus joins the scrape bridge.")
        return
    if action == "run":
        require(not STATE.exists(), "Roll back the previous rehearsal first")
        try:
            attach(project)
            recreate()
        finally:
            if (STATE / "state.json").is_file() and load()["project"] == project:
                rollback()
    else:
        {"attach": lambda: attach(project), "recreate": recreate, "rollback": rollback}[action]()


if __name__ == "__main__":
    main()
