"""Synthetic contract fixtures. No real scores or agent calls."""
import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from competition import evaluate as ev


def configuration():
    return dict(image="sha256:" + "1" * 64, solver_sha256="2" * 64,
                tools=["run_analysis"], tasks=["fixture-a", "fixture-b"],
                repetitions=2, timeout_s=60, memory_mib=1024, seed=44,
                agents=[dict(name=name, model_id=name, model_version="test", reasoning="test")
                        for name in ["left", "right"]])


def fixture():
    config = configuration()
    rows = []
    for n, slug, _, agent in ev.schedule(config):
        score = 0.25 if agent["name"] == "left" else 0.5
        failed = (slug == "fixture-a" and agent["name"] == "right" and n == 0)
        rows.append(dict(repetition=n, id=slug, tier=slug[-1].upper(),
                         agent=agent["name"], seed=agent["seed"], input_hash=slug,
                         telemetry=dict(agent, tool_calls=1, solver_calls=1, convergence_failures=0),
                         status="TIMEOUT" if failed else "GRADED",
                         score=None if failed else score))
    return dict(config=config, rows=rows, commit=ev.bench.PIN, grader="official numeric --no-judge")


class CompetitionTests(unittest.TestCase):
    def test_complete_pairs_only(self):
        for field, bad in [("seed", -1), ("input_hash", "other"), ("tier", "C")]:
            data = fixture()
            data["rows"][0][field] = bad
            with self.assertRaises(ValueError):
                ev.report(data)
        data = fixture()
        removed = data["rows"].pop()
        with self.assertRaises(ValueError):
            ev.report(data)
        data["rows"].extend([removed, removed])
        with self.assertRaises(ValueError):
            ev.report(data)

    def test_scores_pairing_and_cluster_bootstrap(self):
        summary = ev.report(fixture())
        overall = summary["overall"]
        self.assertEqual(overall["agents"]["right"]["completion_rate"], .75)
        self.assertEqual(overall["agents"]["right"]["failures"], {"TIMEOUT": 1})
        self.assertEqual(overall["comparisons"][0]["mean_difference"], -.125)
        self.assertEqual(summary["A"]["comparisons"][0]["mean_difference"], 0)
        self.assertEqual(summary["B"]["comparisons"][0]["mean_difference"], -.25)
        self.assertIsNone(summary["B"]["comparisons"][0]["bootstrap_95"])
        self.assertEqual(ev.interval({"A": [-.2, .8]}, 33), [-.2, .8])

    def test_missing_grades(self):
        data = fixture()
        for r in data["rows"]:
            if r["agent"] == "left":
                r.update(status="UNSUPPORTED", score=None)
        summary = ev.report(data)["overall"]
        self.assertIsNone(summary["agents"]["left"]["score"])
        self.assertIsNone(summary["comparisons"][0]["mean_difference"])

    def test_fair_protocol(self):
        config = configuration()
        self.assertEqual(list(ev.schedule(config)), list(ev.schedule(copy.deepcopy(config))))
        for key, value in [("image", "mutable"), ("memory_mib", -1), ("timeout_s", True),
                           ("agents", [config["agents"][0]] * 2), ("key", "forbidden")]:
            with self.assertRaises(ValueError):
                ev.validate({**config, key: value})

    def test_telemetry_identity(self):
        agent = next(ev.schedule(configuration()))[-1]
        meta = dict(agent, tool_calls=2, solver_calls=1, convergence_failures=0)
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            path = directory / "agent.json"
            path.write_text(json.dumps(meta))
            self.assertIsNone(ev.telemetry(directory, agent)["tokens"])
            for k, v in [("seed", -1), ("model_id", "other"), ("solver_calls", False), ("tokens", -1)]:
                path.write_text(json.dumps({**meta, k: v}))
                with self.assertRaises(ValueError):
                    ev.telemetry(directory, agent)

    def test_offline_shared_runner_contract(self):
        c = configuration()
        inspected = [{"Id": c["image"], "Config": {"Labels": {"org.geoflow.solver.sha256": c["solver_sha256"]}}}]
        tasks = [dict(id=s, tier=s[-1].upper(), title=s) for s in c["tasks"]]
        calls = []

        def stage(repo, slug, public):
            public.mkdir()
            (public / "instruction.md").write_text("You have 30 minutes for this task.")
            return {"instruction.md": "test"}

        def run(cmd, output, timeout, memory, name):
            self.assertIn("--network=none", cmd)
            self.assertIn("--cpus=1", cmd)
            self.assertEqual(cmd[-4], c["image"])
            flag = cmd.index("--env")
            self.assertTrue(cmd[flag + 1].startswith("GEOFLOW_TRIAL="))
            calls.append(json.loads(cmd[flag + 1].split("=", 1)[1]))
            self.assertEqual((timeout, memory), (60, 1024))
            return dict(timeout=True, exit_code=1, runtime_s=timeout)

        with (tempfile.TemporaryDirectory() as tmp,
              patch.object(ev.bench, "catalog", return_value=tasks),
              patch.object(ev.bench, "prepare", side_effect=stage),
              patch.object(ev.subprocess, "check_output", return_value=json.dumps(inspected)),
              patch("os.getuid", return_value=2000),
              patch.object(ev.bench, "execute", side_effect=run)):
            trials = ev.execute(c, Path(tmp), Path(tmp) / "trial")
            self.assertEqual(calls, [agent for *_, agent in ev.schedule(c)])
            self.assertTrue(all(r["status"] == "TIMEOUT" for r in trials["rows"]))
            self.assertIsNone(ev.report(trials)["overall"]["agents"]["left"]["score"])
