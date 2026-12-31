"""Generate distinct credentials for one disposable payment database. Never print their values."""
import argparse
import os
from pathlib import Path
import secrets

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("mode", choices=["mock", "sandbox"])
args = parser.parse_args()
path = Path(__file__).with_name(".env" if args.mode == "mock" else "sandbox.env")
names = ("JWT_SECRET", "INTERNAL_SERVICE_KEY", "PAYMENTS_SIGNING_SECRET",
         "PAYMENTS_DB_PASSWORD", "PAYMENTS_DEMO_PASSWORD")
# Refuse to silently break access to an existing volume, even if two launchers race.
try:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
except FileExistsError:
    parser.error(f"{path.name} already exists. Keep it with its original volume.")
with os.fdopen(fd, "w") as output:
    for name in names:
        output.write(f"{name}={secrets.token_hex(32)}\n")
print(f"Created {path.name}. Find the synthetic login in PAYMENTS_DEMO_PASSWORD. Keep this file private.")
