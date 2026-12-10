#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
docker compose config -q
python3 rehearsal.py check
# Mount only public rule inputs, even when a demo is running.
files=()
for file in prometheus.yml alerts.yml alerts.test.yml alertmanager.yml; do
  files+=(-v "$PWD/$file:/checks/$file:ro")
done
docker run --rm --network none "${files[@]}" -w /checks --entrypoint /bin/promtool prom/prometheus:v3.5.0 check config prometheus.yml
docker run --rm --network none "${files[@]}" -w /checks --entrypoint /bin/promtool prom/prometheus:v3.5.0 test rules alerts.test.yml
docker run --rm --network none "${files[@]}" -w /checks --entrypoint /bin/amtool prom/alertmanager:v0.28.1 check-config alertmanager.yml
