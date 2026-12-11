#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
classes=$(mktemp -d "${TMPDIR:-/tmp}/obhl-attendance-test.XXXXXXXX")
trap 'rm -rf -- "$classes"' EXIT
javac --release 17 -d "$classes" src/main/java/com/obhl/attendance/*.java src/demo/java/com/obhl/attendance/demo/*.java src/test/java/com/obhl/attendance/*.java
cp src/demo/resources/attendance.css "$classes/"
java -cp "$classes" com.obhl.attendance.AttendanceTest
python3 scripts/test_http.py "$classes"
