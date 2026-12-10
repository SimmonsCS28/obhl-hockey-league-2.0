import json
from pathlib import Path
import tempfile
import unittest

from deploy.observability import demo


ROOT = Path(__file__).resolve().parents[2]


class ObservabilityTest(unittest.TestCase):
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
