"""Compare two small, fixed windows on the local rehearsal app. See docs/monitoring-footprint.md."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPException
import json
import math
import re
import secrets
from statistics import mean, median
import subprocess
import time

if __package__:
    from . import rehearsal as r
else:
    import rehearsal as r


SECONDS = 90
# Four staggered pairs per ten seconds plus a schedule page's season lookup.
# The game/event service is absent, so both poll paths use the disposable league database.
SEASONS = "/api/v1/seasons"
PATHS = (SEASONS, SEASONS + "?status=active") * 4 + (SEASONS, None)
APP = ("gateway", "league", "db")
MONITORS = ("prometheus", "grafana", "alerts")


def mib(value):
    match = re.fullmatch(r"(\d+(?:\.\d+)?)([KMGT]?i?B)", value)
    r.require(match, "Unknown Docker memory unit")
    number, unit = match.groups()
    scale = 1024 if "i" in unit else 1000
    return float(number) * scale ** "BKMGT".index(unit[0]) / 1024 ** 2


def stats(ids):
    lines = subprocess.check_output(
        ["docker", "stats", "--no-stream", "--no-trunc", "--format",
         "{{.ID}} {{.CPUPerc}} {{.MemUsage}}", *ids], text=True, timeout=12)
    result = {}
    for line in lines.splitlines():
        cid, cpu, used, *_ = line.split()
        result[ids[cid]] = (float(cpu.rstrip("%")), mib(used))
    r.require(set(result) == set(ids.values()), "Missing container measurements")
    return result


def pause(until):
    time.sleep(max(0, until - time.monotonic()))


def sample(ids, start):
    samples = []
    for offset in range(0, SECONDS, 5):
        pause(start + offset)
        r.require(time.monotonic() < start + offset + 1, "Docker sampling fell behind")
        samples.append(stats(ids))
    return samples


def totals(samples, names):
    # Sum each simultaneous observation before taking maxima.
    rows = [tuple(map(sum, zip(*(row[name] for name in names)))) for row in samples]
    cpu, memory = zip(*rows)
    return f"CPU mean/max {mean(cpu):.2f}/{max(cpu):.2f}%, memory mean/max {mean(memory):.1f}/{max(memory):.1f} MiB"


def read(path):
    r.require(json.loads(r.request(18200, path)) == [], "Expected the disposable empty season list")


def measure(label, project=None):
    ids = {r.container(name, r.APP): name for name in APP}
    if project:
        ids.update({r.container(name, r.compose(project)): name for name in MONITORS})
    r.report(f"{label}: starting {SECONDS}s of fixed loopback reads")
    latency = []
    errors = missed = 0
    with ThreadPoolExecutor(max_workers=1) as pool:
        start = time.monotonic()
        epoch = time.time()
        samples = pool.submit(sample, ids, start)
        for offset in range(SECONDS):
            path = PATHS[offset % len(PATHS)]
            if not path:
                continue
            pause(start + offset)
            before = time.monotonic()
            if before - start - offset > 0.5:
                missed += 1  # Never issue a catch-up burst.
                continue
            try:
                read(path)
                latency.append((time.monotonic() - before) * 1000)
            except (RuntimeError, ValueError, OSError, HTTPException):
                errors += 1
        pause(start + SECONDS)
        samples = samples.result()
    r.report(f"{label}: {len(latency)} successful reads, {errors} errors, {missed} missed slots")
    if latency:
        p95 = sorted(latency)[math.ceil(0.95 * len(latency)) - 1]
        r.report(f"Latency ms: median {median(latency):.2f}, p95 {p95:.2f}, max {max(latency):.2f}")
    r.report(f"{len(samples)} Docker snapshots. App: {totals(samples, APP)}")
    if project:
        for name in MONITORS:
            r.report(f"{name}: {totals(samples, [name])}")
        r.report(f"Monitoring total: {totals(samples, MONITORS)}")
    r.require(latency and not errors and not missed, "Incomplete read window")
    return epoch + SECONDS


def check_scrapes(rows, end):
    r.require(len(rows) == 1, "Expected a single gateway scrape series")
    points = rows[0]["values"]
    r.require(len(points) >= SECONDS // 30 and all(float(v) == 1 for _, v in points),
              "Missing or unhealthy gateway scrapes")
    boundaries = [end - SECONDS] + [t for t, _ in points] + [end]
    r.require(all(0 <= b - a <= 35 for a, b in zip(boundaries, boundaries[1:])),
              "Stale or discontinuous scrape history")
    return len(points)


def main():
    argparse.ArgumentParser(description=__doc__).parse_args()
    r.local_only()
    r.require(not r.STATE.exists(), "Roll back the previous rehearsal first")
    identity = r.gateway()
    r.check_bridge(identity[0])
    r.wait(r.app_read, "the existing local demo")
    for path in PATHS:
        if path:
            read(path)
            time.sleep(1)
    measure("App only")
    project = "obhl-rehearsal-" + secrets.token_hex(8)
    try:
        r.attach(project)
        end = measure("With monitoring", project)
        up = 'up{job="gateway"}'
        # Wait for ingestion past the end, then read raw samples from the timed interval only.
        r.wait(lambda: r.scalar(f"timestamp({up})") > end, "a fresh post-window scrape", timeout=60)
        count = check_scrapes(r.query(f"{up}[{SECONDS}s]", end), end)
        state = r.load()
        at = state["stamp"] + 0.1
        r.require(r.scalar(f"timestamp({r.METRIC})", at) == state["stamp"]
                  and r.scalar(r.METRIC, at) == state["value"], "Original synthetic sample missing")
        r.require(r.gateway() == identity, "Gateway changed during the comparison")
        r.report(f"{count} healthy timed scrapes, a fresh subsequent scrape and the original click sample retained.")
    finally:
        if (r.STATE / "state.json").is_file() and r.load()["project"] == project:
            r.rollback()


if __name__ == "__main__":
    main()
