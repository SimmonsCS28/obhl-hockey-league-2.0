"""Exercise payment cleanup with a fake Docker CLI, including a failed startup."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


class PaymentCleanupTest(unittest.TestCase):
    def test_cleanup_uses_only_the_fresh_project(self):
        script = Path(__file__).resolve().parents[1] / "payments/ci.sh"
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            log = root / "calls"
            docker = root / "docker"
            docker.write_text("""#!/bin/sh
printf '%s\\n' "$*" >> "$CALLS"
case " $* " in *" up "*) exit 13;; esac
""")
            docker.chmod(0o700)
            env = dict(os.environ, PATH=tmp + os.pathsep + os.environ["PATH"],
                       CALLS=str(log), COMPOSE_PROJECT_NAME="existing-practice")
            denied = subprocess.run(["bash", script], env=dict(env, GITHUB_ACTIONS="false"),
                                    capture_output=True)
            self.assertEqual(denied.returncode, 2)
            self.assertFalse(log.exists())
            projects = set()
            for _ in range(2):
                result = subprocess.run(["bash", script], env=dict(env, GITHUB_ACTIONS="true"),
                                        capture_output=True)
                self.assertEqual(result.returncode, 13)
                start, stop = (line.split() for line in log.read_text().splitlines())
                self.assertEqual(start[:2], ["compose", "-p"])
                self.assertRegex(start[2], r"^obhl-pay-ci-[0-9a-f]{32}$")
                self.assertEqual(start[3:5], ["--env-file", "/dev/null"])
                self.assertEqual(start[:7], stop[:7])
                self.assertEqual(stop[7:], ["down", "-v"])
                projects.add(start[2])
                log.unlink()
            self.assertEqual(len(projects), 2)
