import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from deploy.observability import demo, rehearsal


ROOT = Path(__file__).resolve().parents[2]


class ObservabilityTest(unittest.TestCase):
    def test_both_demo_projects_reject_remote_docker_endpoints(self):
        self.assertIs(demo.local_only, rehearsal.local_only)
        with patch.dict(os.environ, {"DOCKER_HOST": "tcp://example.invalid:2376"}, clear=True):
            with self.assertRaises(RuntimeError):
                demo.local_only()
            os.environ["DOCKER_HOST"] = "unix:///var/run/docker.sock"
            demo.local_only()
            os.environ["DOCKER_CONTEXT"] = "other"
            with patch.object(demo.subprocess, "check_output", return_value="ssh://example.invalid"):
                with self.assertRaises(RuntimeError):
                    demo.local_only()

    def test_rehearsal_cannot_manage_the_application_or_arbitrary_projects(self):
        for name in ("obhl-observe-demo", "main", "obhl-rehearsal-", "obhl-rehearsal-1234;exit"):
            with self.assertRaises(RuntimeError):
                rehearsal.compose(name)

    def test_rehearsal_rejects_public_ports_anonymous_login_and_broader_access(self):
        def fixture():
            return {
                "networks": {"application": {"name": rehearsal.BRIDGE, "external": True}},
                "services": {
                    "prometheus": {"networks": ["default", "application"]},
                    "alerts": {"networks": ["default"]},
                    "grafana": {
                        "networks": ["default"],
                        "ports": [{"host_ip": "127.0.0.1", "published": "18230", "target": 3000}],
                        "environment": {"GF_AUTH_ANONYMOUS_ENABLED": "false",
                                        "GF_SECURITY_ADMIN_PASSWORD__FILE": "/run/secrets/dashboard"},
                    },
                },
            }
        rehearsal.validate_config(fixture())
        for change in (
            lambda s: s["grafana"]["ports"][0].update(host_ip="0.0.0.0"),
            lambda s: s["grafana"]["environment"].update(GF_AUTH_ANONYMOUS_ENABLED="true"),
            lambda s: s["prometheus"].update(ports=[{"published": "9090", "target": 9090}]),
            lambda s: s["alerts"].update(networks=["default", "application"]),
            lambda s: s["alerts"].update(volumes=["/var/run/docker.sock:/var/run/docker.sock"]),
            lambda s: s["grafana"].update(privileged=True),
        ):
            config = fixture()
            change(config["services"])
            with self.assertRaises(RuntimeError):
                rehearsal.validate_config(config)

    def test_demo_credentials_are_private_distinct_and_rotated(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp) / "credentials"
            demo.generate(directory)
            self.assertEqual(directory.stat().st_mode & 0o777, 0o700)
            first = set()
            for name in demo.FILES:
                path = directory / name
                self.assertEqual(path.stat().st_mode & 0o777, 0o600)
                value = path.read_bytes()
                self.assertEqual(len(value), 64)
                first.add(value)
            self.assertEqual(len(first), 3)
            with self.assertRaises(FileExistsError):
                demo.generate(directory)
            demo.discard(directory)
            self.assertFalse(directory.exists())
            demo.generate(directory)
            self.assertTrue(first.isdisjoint((directory / name).read_bytes() for name in demo.FILES))
            demo.discard(directory)

    def test_cleanup_rejects_symlink_and_does_not_remove_unknown_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp) / "credentials"
            demo.generate(directory)
            link = Path(tmp) / "alias"
            link.symlink_to(directory)
            with self.assertRaises(SystemExit):
                demo.discard(link)
            self.assertTrue((directory / demo.FILES[0]).exists())
            extra = directory / "unrelated"
            extra.touch()
            with self.assertRaises(OSError):
                demo.discard(directory)
            self.assertTrue(extra.exists())

    def test_independent_service_build_contexts_use_same_filter(self):
        copies = []
        for service in ("league", "game", "stats"):
            source = ROOT / f"backend/{service}-service/src/main/java/com/obhl/{service}/observability/ServiceCorrelation.java"
            copies.append(source.read_text().split("\n", 1)[1])
        self.assertEqual(len(set(copies)), 1)

    def test_provisioned_dashboards_have_queries_and_valid_links(self):
        dashboards = ROOT / "deploy/observability/panels"
        for uid in ("gateway", "interactions"):
            doc = json.loads((dashboards / f"{uid}.json").read_text())
            self.assertEqual(doc["uid"], uid)
            self.assertTrue(doc["panels"])
            for panel in doc["panels"]:
                self.assertEqual(panel["datasource"]["uid"], "league")
                self.assertTrue(panel["targets"][0]["expr"])
            for link in doc["links"]:
                self.assertTrue((dashboards / (link["url"].split("/")[-1] + ".json")).is_file())
