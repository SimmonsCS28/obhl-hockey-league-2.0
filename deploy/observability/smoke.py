"""Exercise only the disposable Compose stack. Run from this directory."""
import json
from pathlib import Path
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from uuid import UUID, uuid4

if __package__:
    from .demo import COMPOSE, FILES, require_running_demo
else:
    from demo import COMPOSE, FILES, require_running_demo


def request(port, path, body=None, headers=None, expected=(200,)):
    req = Request(f"http://127.0.0.1:{port}{path}", data=body, headers=headers or {})
    try:
        response = urlopen(req, timeout=5)
    except HTTPError as exc:
        response = exc
    with response:
        assert response.status in expected, (path, response.status)
        return response.headers, response.read()


def eventually(check, seconds=120):
    deadline = time.monotonic() + seconds
    while True:
        try:
            value = check()
            if value:
                return value
        except (AssertionError, URLError, ConnectionError, TimeoutError):
            if time.monotonic() >= deadline:
                raise
        if time.monotonic() >= deadline:
            raise AssertionError(f"Timed out waiting for {check.__name__}")
        time.sleep(2)


def query(expr):
    result = json.loads(request(18290, "/api/v1/query?" + urlencode({"query": expr}))[1])
    assert result["status"] == "success", expr
    return result["data"]["result"]


def rows(service):
    logs = subprocess.check_output([*COMPOSE, "logs", "--no-color", "--no-log-prefix",
                                    "--tail=500", service], text=True)
    for line in logs.splitlines():
        if not line.startswith("{"):
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if event.get("logger_name") == "obhl.telemetry":
            yield event


def check_credentials():
    # Capture only in memory. Never include the inspected content or values in failures.
    values = [(Path(".demo-secrets") / name).read_bytes() for name in FILES]
    assert len(set(values)) == 3 and all(len(value) == 64 for value in values)
    containers = subprocess.check_output([*COMPOSE, "ps", "-q"], text=True).split()
    for command in ([*COMPOSE, "config"],
                    ["docker", "inspect", "--format", "{{json .Config.Env}}", *containers],
                    [*COMPOSE, "logs", "--no-color"]):
        output = subprocess.check_output(command, stderr=subprocess.STDOUT)
        if any(value in output for value in values):
            raise AssertionError("Generated demo credential appeared in configuration or logs")
    print("Generated credentials absent from rendered Compose, container configuration and demo logs.")


def main():
    require_running_demo()
    forged = str(uuid4())
    headers, _ = eventually(lambda: request(18200, "/api/v1/seasons", headers={"X-Request-ID": forged}))
    trace = headers["X-Request-ID"]
    assert UUID(trace).version == 4 and trace != forged
    request(18200, "/actuator/prometheus", headers={"Host": "gateway:9101"}, expected=(401, 403, 404))
    for service, message in [("gateway", "gateway_request"), ("league", "service_request")]:
        event = eventually(lambda: next((e for e in rows(service)
                                         if e.get("obhl_request_id") == trace and e["message"] == message), None))
        assert event["status"] == 200 and event["duration_ms"] >= 0
        print(service, message, trace, event["status"])
    print("Matched one real gateway → league request. Public scrape denied.")
    expr = 'obhl_interactions_total{action="choose_league"}'
    # A named TSDB volume can contain samples from a previous demo process.
    # Wait for a fresh scrape before taking the baseline and again after sending.
    started = time.time()
    eventually(lambda: query(f"timestamp({expr}) > {started}"))
    baseline = float(query(expr)[0]["value"][1])
    path = "/api/v1/telemetry/interaction"
    plain = {"Content-Type": "text/plain"}
    request(18200, path, b"synthetic@example.test", plain, (400,))
    request(18200, path, b"x" * 33, plain, (413,))
    request(18200, path, b"choose_league", {**plain, "Sec-GPC": "1"}, (204,))
    request(18200, path, b"choose_league", plain, (204,))
    sent = time.time()
    eventually(lambda: query(f"timestamp({expr}) > {sent}"))
    assert float(query(expr)[0]["value"][1]) == baseline + 1
    assert all("synthetic@example.test" not in json.dumps(e) for e in rows("gateway"))
    assert query('up{job="gateway"} == 1')
    assert query('obhl_duration_seconds_bucket{area="seasons",le=~"1|1[.]0"}')
    print("One accepted click reached Prometheus. Invalid, oversized and GPC submissions added none.")
    for path in sorted(Path("panels").glob("*.json")):
        dashboard = json.loads(request(18230, "/api/dashboards/uid/" + path.stem)[1])["dashboard"]
        for panel in dashboard["panels"]:
            query(panel["targets"][0]["expr"])
        print("Provisioned dashboard and valid queries:", dashboard["title"])
    request(18293, "/-/ready")
    check_credentials()


if __name__ == "__main__":
    main()
