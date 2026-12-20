"""Reference limits, full trajectory comparison and rejection tests."""

from copy import deepcopy
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from general import solve
from general.study import _compare


class Study(unittest.TestCase):
    def setUp(self):
        path = Path(__file__).parents[1] / "examples/v7-site.json"
        self.model = dict(json.loads(path.read_bytes()), analysis="site_study")

    def test_comparison_uses_doubled_time_history_and_preserves_request(self):
        original = deepcopy(self.model)
        run = solve(self.model)
        self.assertEqual(self.model, original)
        self.assertFalse(run["study"]["designApproved"])
        fine = deepcopy(run["model"])
        for stage in fine["stages"]:
            stage["steps"] *= 2
        ref = solve(fine)
        trial = run["study"]["time"]
        self.assertEqual(ref["sha256"], trial["sha256"])
        self.assertEqual(ref["history"][-1]["pressure"], trial["pressure"])
        self.assertEqual(run["mesh"], trial["mesh"])
        self.assertEqual(run["study"]["mesh"]["mesh"]["elements"], 2 * run["mesh"]["elements"])
        diffs = [abs(a["pressure"]-b["pressure"])
                 for a, b in zip(run["history"], ref["history"][1::2])]
        peak = trial["differences"]["pressure"]
        self.assertEqual(max(diffs), peak["maxAbs"])
        self.assertGreater(max(diffs), abs(peak["finalDelta"]))
        self.assertEqual(peak["atTime"], run["history"][diffs.index(max(diffs))]["time"])

    def test_zero_response_has_no_relative_error(self):
        for stage in self.model["stages"]:
            stage["surcharge"] = 0
        result = solve(self.model)
        for axis in ("mesh", "time"):
            for field in result["study"][axis]["differences"].values():
                self.assertIsNone(field["relativeToPeak"])
                self.assertEqual(field["maxAbs"], 0)

    def test_check_refined_budget_before_solve(self):
        for key, name in (("layers", "cells"), ("stages", "steps")):
            deck = deepcopy(self.model)
            deck[key][0][name] = 81 if name == "cells" else 501
            with patch("general.site.solve") as solver:
                with self.assertRaises(ValueError):
                    solve(deck)
                solver.assert_not_called()

    def test_alignment_and_partial_failures(self):
        original = solve(dict(self.model, analysis="site"))
        for quantity in ("time", "stage", "surcharge"):
            shifted = deepcopy(original)
            shifted["history"][0][quantity] += 1
            with self.assertRaises(ValueError):
                _compare(original, shifted, 1)
        with self.assertRaises(ValueError):
            _compare(original, dict(original, converged=False), 1)
        with self.assertRaises(ValueError):
            _compare(original, original, 2)
