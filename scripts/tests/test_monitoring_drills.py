import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch

from deploy.observability import demo, outage, smoke


class MonitoringDrillTest(unittest.TestCase):
    def test_remote_targets_are_refused_before_measurement_or_outage(self):
        remote = "ssh://review.invalid"
        configurations = [
            ({"DOCKER_HOST": remote}, None),
            ({"DOCKER_HOST": "npipe:////other-machine/pipe/docker_engine"}, None),
            ({"DOCKER_HOST": "unix:///local.sock", "DOCKER_CONTEXT": "selected"}, remote),
        ]
        for script in (smoke, outage):
            for env, context_endpoint in configurations:
                with self.subTest(script=script.__name__, env=env), patch.dict(os.environ, env, clear=True), \
                        patch.object(demo.subprocess, "check_output", return_value=context_endpoint) as commands, \
                        patch.object(script, "urlopen") as http:
                    with self.assertRaisesRegex(RuntimeError, "local Docker socket"):
                        script.main()
                    self.assertEqual(commands.call_count, int(context_endpoint is not None))
                    if context_endpoint is not None:
                        self.assertEqual(commands.call_args.args[0][:3], ["docker", "context", "inspect"])
                    http.assert_not_called()

    def test_local_named_pipe_is_supported(self):
        pipe = "npipe:////./pipe/docker_engine"
        with patch.dict(os.environ, {"DOCKER_HOST": pipe}, clear=True):
            self.assertEqual(demo.local_only(), pipe)

    def test_each_drill_refuses_foreign_checkout_before_inspecting_logs_or_stopping(self):
        foreign = json.dumps({"com.docker.compose.project.working_dir": "/other/synthetic/checkout"})
        for script in (smoke, outage):
            with self.subTest(script=script.__name__), patch.dict(os.environ, {"DOCKER_HOST": "unix:///local.sock"},
                                                                  clear=True), \
                    patch.object(Path, "cwd", return_value=demo.HERE), \
                    patch.object(demo.subprocess, "check_output", side_effect=["gateway", foreign]) as commands, \
                    patch.object(script, "urlopen") as http:
                with self.assertRaisesRegex(SystemExit, "Another checkout"):
                    script.main()
                self.assertEqual(commands.call_count, 2)
                self.assertEqual(commands.call_args_list[0].args[0], [*demo.COMPOSE, "ps", "-aq"])
                self.assertEqual(commands.call_args.args[0], ["docker", "inspect", "--format",
                                                              "{{json .Config.Labels}}", "gateway"])
                http.assert_not_called()

    def test_outage_restores_gateway_using_the_same_local_socket_on_alert_timeout(self):
        local = "unix:///synthetic.sock"
        original = {"DOCKER_HOST": "ssh://ignored.invalid", "DOCKER_CONTEXT": "local-context"}
        labels = json.dumps({"com.docker.compose.project.working_dir": str(demo.HERE)})
        actions = []

        def docker(cmd, **kwargs):
            if cmd[:3] == ["docker", "context", "inspect"]:
                self.assertEqual(os.environ["DOCKER_CONTEXT"], "local-context")
                return local
            self.assertEqual(os.environ["DOCKER_HOST"], local)
            self.assertNotIn("DOCKER_CONTEXT", os.environ)
            if cmd[:2] == ["docker", "inspect"]:
                return labels
            args = cmd[len(demo.COMPOSE):]
            self.assertEqual(cmd[:len(demo.COMPOSE)], list(demo.COMPOSE))
            if args in (["ps", "-aq"], ["ps", "-q", "gateway"]):
                return "gateway"
            actions.append(args)
            return ""

        with patch.dict(os.environ, original, clear=True), patch.object(Path, "cwd", return_value=demo.HERE), \
                patch.object(demo.subprocess, "check_output", side_effect=docker), \
                patch.object(outage, "wait", side_effect=[None, None, TimeoutError("alert timed out")]):
            with self.assertRaisesRegex(TimeoutError, "alert timed out"):
                outage.main()
        self.assertEqual(actions, [["stop", "gateway"], ["start", "gateway"]])
