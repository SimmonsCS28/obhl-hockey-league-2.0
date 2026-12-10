import unittest
from unittest.mock import patch

from deploy.observability import footprint as f


class MonitoringFootprintTest(unittest.TestCase):
    def test_workload_is_bounded_to_known_local_reads(self):
        self.assertEqual(f.SECONDS, 90)
        self.assertEqual(len(f.PATHS), 10)
        self.assertEqual(sum(path is not None for path in f.PATHS), 9)
        self.assertEqual(set(f.PATHS), {None, "/api/v1/seasons", "/api/v1/seasons?status=active"})
        with patch.object(f.r, "request", return_value=b"[]") as request:
            f.read(f.SEASONS)
            request.assert_called_once_with(18200, "/api/v1/seasons")
            request.return_value = b'[{"unexpected": true}]'
            with self.assertRaises(RuntimeError):
                f.read(f.SEASONS)

    def test_convert_docker_stats_and_refuse_missing_samples(self):
        self.assertEqual(f.mib("1.5GiB"), 1536)
        self.assertEqual(f.mib("512KiB"), 0.5)
        self.assertEqual(f.mib("1048576B"), 1)
        with self.assertRaises(RuntimeError):
            f.mib("--")
        with patch.object(f.subprocess, "check_output", return_value="one 0.6% 128MiB / 2GiB"):
            self.assertEqual(f.stats({"one": "db"}), {"db": (0.6, 128)})
            with self.assertRaises(RuntimeError):
                f.stats({"one": "db", "two": "league"})

    def test_group_maximum_uses_simultaneous_totals(self):
        rows = [{"a": (3, 20), "b": (1, 5)}, {"a": (1, 5), "b": (3, 20)}]
        self.assertEqual(f.totals(rows, ["a", "b"]),
                         "CPU mean/max 4.00/4.00%, memory mean/max 25.0/25.0 MiB")

    def test_scrapes_must_be_healthy_and_cover_the_whole_window(self):
        def rows(*times):
            return [{"values": [(stamp, "1") for stamp in times]}]

        self.assertEqual(f.check_scrapes(rows(20, 50, 80), 90), 3)
        unhealthy = rows(20, 50, 80)
        unhealthy[0]["values"][1] = (50, "0")
        for invalid in ([], unhealthy, rows(20, 80), rows(0, 15, 80), rows(5, 20, 40)):
            with self.assertRaises(RuntimeError):
                f.check_scrapes(invalid, 90)

    def test_existing_rehearsal_is_left_alone(self):
        with patch.object(f.r, "local_only"), patch.object(f.r, "STATE") as state, \
                patch.object(f.r, "gateway") as gateway, patch.object(f.r, "rollback") as rollback, \
                patch("sys.argv", ["footprint.py"]):
            state.exists.return_value = True
            with self.assertRaises(RuntimeError):
                f.main()
            gateway.assert_not_called()
            rollback.assert_not_called()
