"""Adversarial and numerical checks at the trusted proxy boundary."""

import json
from io import BytesIO
from types import SimpleNamespace
import unittest
from general import solve
from tracks.trials import cases, extract, command, validate_rpc, summarize, read
from tracks.provenance import inspect_fields
from tracks.agent import propose
from tracks.grader import grade, official
from tracks.decks import load, folder


class Contracts(unittest.TestCase):
    def test_fresh_problems(self):
        for job, case in cases(6):
            m, path, sign = propose(job["statement"])
            res = solve(m)
            msg = dict(submit=1, outputs={"value": [path, sign]})
            out = extract(msg, {1: res}, ["value"], case)
            self.assertEqual(grade(case, out["value"])["score"], 1)
            self.assertEqual(
                inspect_fields(case, res), "FEM_INPUT_AND_EXTRACTION_CHECKED"
            )
            wrong = dict(case)
            wrong.update(q=999999999, k=1234)
            with self.assertRaises(ValueError):
                inspect_fields(wrong, res)
            for bad in (
                dict(msg, answer=3),
                dict(msg, outputs={"value": [["model", "units"], 1]}),
                dict(msg, outputs={"value": [path, 123.4]}),
            ):
                with self.assertRaises(ValueError):
                    extract(bad, {1: res}, job["keys"], case)
            with self.assertRaises(ValueError):
                extract(msg, {1: dict(res, converged=False)}, job["keys"], case)

    def test_no_mounts_or_network(self):
        cfg = dict(memoryMiB=512, cpus=1)
        cmd = command("sha256:" + "a" * 64, "x", cfg)
        for flag in [
            "--network=none",
            "--read-only",
            "--pull=never",
            "--cap-drop=ALL",
            "--user=65534:65534",
        ]:
            self.assertIn(flag, cmd)
        self.assertFalse(
            any("--mount" in v or "-v=" in v or "workspace" in v for v in cmd)
        )
        with self.assertRaises(ValueError):
            command("latest", "x", cfg)

    def test_replay_and_tool_block(self):
        msg = dict(
            jsonrpc="2.0",
            id=1,
            method="tools/call",
            params=dict(name="solve_model", arguments=dict(model={})),
        )
        seen = set()
        validate_rpc(msg, seen)
        for bad in (
            msg,
            dict(msg, id=True),
            dict(msg, id=2, method="resources/read"),
            dict(msg, id=2, params=dict(name="open_project", arguments={})),
        ):
            with self.assertRaises(ValueError):
                validate_rpc(bad, seen)

    def test_messages(self):
        for raw in [b'{"a":1,"a":2}', b'{"a":1e500}', b"[]", b"x" * 21]:
            with self.assertRaises(ValueError):
                read(SimpleNamespace(stdout=BytesIO(raw)), 20)

    def test_paired_stats(self):
        rows = [
            dict(
                tier="A",
                agent=name,
                inputDigest=str(i),
                score=s,
                status="GRADED" if s else "INVALID",
                calls=1,
                solverFailures=0,
                runtime=1,
            )
            for name, s in [("A", 1), ("B", 0)]
            for i in range(2)
        ]
        x = summarize(rows)
        self.assertEqual(x["paired"]["A minus B"]["ci95"], [1, 1])
        self.assertIsNone(x["byAgent"]["B/A"]["score"])
        self.assertEqual(x["byAgent"]["B/A"]["invalid"], 1)

    def test_public_grader_contract(self):
        # Dummy grading script tests the separate grade packet without reading any answer key.
        fixture = 'import json,sys\nassert "--no-judge" in sys.argv\nprint(json.dumps(dict(task="demo",numeric=.25)))\n'
        self.assertEqual(
            official({"grade.py": fixture, "reference.json": "{}"}, dict(task="demo")),
            {"score": 0.25},
        )

    def test_deck_integrity(self):
        pins = json.loads((folder / "public-hashes.json").read_text())
        self.assertEqual(len(pins), 54)
        self.assertEqual(set(load()), set(pins))
        for slug, deck in load().items():
            self.assertIn(slug, pins)
            self.assertNotIn(slug, json.dumps(deck["model"]))
            self.assertEqual(deck["model"]["units"], "SI")
            self.assertTrue(deck["extract"])
            self.assertGreater(deck["elements"], 0)
            self.assertGreater(deck["dofs"], 0)
