"""Exercise a real scrape outage in the disposable local Compose demo only.

Run from deploy/observability after smoke.py. This interrupts the demo gateway
for about three minutes. The finally block starts it again, even on Ctrl+C.
"""
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import time
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import urlopen


def compose(*args):
    return subprocess.check_output(["docker", "compose", "-f", "compose.yaml", *args],
                                   text=True).strip()


def read(port, path):
    with urlopen(f"http://127.0.0.1:{port}{path}", timeout=4) as response:
        return json.load(response)


def healthy():
    query = urlencode({"query": 'up{job="gateway"}'})
    result = read(18290, "/api/v1/query?" + query)["data"]["result"]
    return len(result) == 1 and result[0]["value"][1] == "1"


def firing():
    alerts = read(18293, "/api/v2/alerts?active=true&silenced=false&inhibited=false")
    return any(a["labels"].get("alertname") == "GatewayScrapeMissing"
               and a["status"]["state"] == "active" for a in alerts)


def wait(message, condition, timeout=300):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            if condition():
                print(datetime.now(timezone.utc).isoformat(timespec="seconds"), message, flush=True)
                return
        except (URLError, TimeoutError, ConnectionError):
            pass
        time.sleep(3)
    raise RuntimeError("Timed out waiting for " + message)


def main():
    config = json.loads(compose("config", "--format", "json"))
    if config["name"] != "obhl-observe-demo" or Path.cwd().name != "observability":
        raise SystemExit("Run only in the disposable obhl-observe-demo project")
    gateway = compose("ps", "-q", "gateway")
    if not gateway:
        raise SystemExit("Start the local demo and run smoke.py first")
    labels = json.loads(subprocess.check_output(
        ["docker", "inspect", "--format", "{{json .Config.Labels}}", gateway], text=True))
    if Path(labels["com.docker.compose.project.working_dir"]).resolve() != Path.cwd().resolve():
        raise SystemExit("Gateway belongs to a different checkout")
    wait("Gateway scrape healthy and no active outage", lambda: healthy() and not firing(), 90)
    try:
        compose("stop", "gateway")
        wait("Prometheus lost the gateway target", lambda: not healthy(), 90)
        wait("Alertmanager received GatewayScrapeMissing", firing)
    finally:
        compose("start", "gateway")
    wait("Gateway scrape recovered", healthy, 150)
    wait("Alertmanager cleared GatewayScrapeMissing", lambda: not firing(), 180)


if __name__ == "__main__":
    main()
