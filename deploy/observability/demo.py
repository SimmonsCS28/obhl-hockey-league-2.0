"""Manage fresh credentials for the isolated Compose demo. Never print their values."""
import argparse
import json
import os
from pathlib import Path
import secrets
import subprocess


HERE = Path(__file__).resolve().parent
FILES = ("spring.datasource.password", "jwt.secret", "internal.service.key")
PROJECT = "obhl-observe-demo"


def local_only():
    # An explicit Docker context takes precedence over DOCKER_HOST.
    endpoint = os.environ.get("DOCKER_HOST") if not os.environ.get("DOCKER_CONTEXT") else None
    endpoint = endpoint or subprocess.check_output(
        ["docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
        cwd=HERE, text=True).strip()
    if not endpoint.startswith(("unix://", "npipe://")):
        raise RuntimeError("Use a local Docker socket only")


def generate(directory):
    # Refuse reuse, including symlinks. A failed start is recoverable with 'down'.
    directory.mkdir(mode=0o700)
    for name in FILES:
        path = directory / name
        path.touch(mode=0o600, exist_ok=False)
        path.write_text(secrets.token_hex(32), encoding="ascii")


def discard(directory):
    if directory.is_symlink():
        raise SystemExit("Refusing to follow a link to the demo secrets directory")
    if directory.exists():
        for name in FILES:
            (directory / name).unlink(missing_ok=True)
        directory.rmdir()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["up", "app-up", "down"])
    action = parser.parse_args().action
    local_only()
    compose = ["docker", "compose", "-f", "compose.yaml", "-p", PROJECT]
    containers = subprocess.check_output(
        [*compose, "ps", "-aq"], cwd=HERE, text=True).split()
    for container in containers:
        labels = json.loads(subprocess.check_output(
            ["docker", "inspect", "--format", "{{json .Config.Labels}}", container], text=True))
        if Path(labels["com.docker.compose.project.working_dir"]).resolve() != HERE:
            raise SystemExit("Another checkout owns this demo. Stop it from that checkout first.")
    directory = HERE / ".demo-secrets"
    if (HERE / ".rehearsal").exists():
        raise SystemExit("Detach the separate collectors with 'python3 rehearsal.py rollback' first.")
    if action in ("up", "app-up"):
        if containers or directory.exists():
            raise SystemExit("Run 'python3 demo.py down' before starting a fresh demo.")
        for service in ("api-gateway", "league-service"):
            jar = HERE.parents[1] / "backend" / service / "build/libs" / f"obhl-{service}-1.0.0.jar"
            if not jar.is_file():
                raise SystemExit(f"Build the {service} bootJar first.")
        generate(directory)
        services = ["gateway", "league"] if action == "app-up" else []
        # The independent project scrapes over a dedicated interface. Only the
        # combined developer demo scrapes through the default application network.
        bind = "gateway-metrics" if action == "app-up" else "0.0.0.0"
        subprocess.run([*compose, "up", "-d", *services], cwd=HERE, check=True,
                       env={**os.environ, "DEMO_MANAGEMENT_BIND": bind})
    else:
        # Keep the files if Docker cannot stop the stack. A retry can safely finish.
        subprocess.run([*compose, "down"], cwd=HERE, check=True)
        discard(directory)


if __name__ == "__main__":
    main()
