#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
classes=$(mktemp -d "${TMPDIR:-/tmp}/obhl-attendance.XXXXXXXX")
trap 'rm -rf -- "$classes"' EXIT
javac --release 17 -d "$classes" src/main/java/com/obhl/attendance/*.java src/demo/java/com/obhl/attendance/demo/*.java
scripts/package-site.sh "$classes"
java -cp "$classes" com.obhl.attendance.demo.Main "${ATTENDANCE_PORT:-18761}" "${ATTENDANCE_DATA_DIR:-$PWD/.local-state}" "${ATTENDANCE_NOW:-}"
