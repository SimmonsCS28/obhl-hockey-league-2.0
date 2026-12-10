import json
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[2]


class ObservabilityTest(unittest.TestCase):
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
