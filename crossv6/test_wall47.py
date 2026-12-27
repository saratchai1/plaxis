"""Round 47 geometry, gate and held-out calibration invariants."""

import unittest
from copy import deepcopy
from unittest.mock import patch

import numpy as np

from crossv6.cu47 import evaluate, robust_endpoints, scores
from crossv6.soil33 import HOLES
from crossv6.wall47 import convergence, model
from general.flood import WallSystem


class Grading(unittest.TestCase):
    def test_domain_and_contact(self):
        m = model(8)
        system = WallSystem(m)
        x, y = system.m.x.T
        for z in (0, 0.7, *(l["bottom"] for l in m["layers"])):
            self.assertIn(-z, y)
        self.assertAlmostEqual(x.min(), -20)
        self.assertAlmostEqual(x.max(), 21.3)
        self.assertEqual(system.m.ne, 1008)
        self.assertAlmostEqual(system.base.wt.sum(), 1.3 + 2 * 0.7)
        # Independent rectangle minus embedded footing slot.
        nodes = system.m.X
        area = np.ptp(nodes[:, :, 0], axis=1) * np.ptp(nodes[:, :, 1], axis=1)
        self.assertTrue(np.all(area > 0))
        self.assertAlmostEqual(area.sum(), 41.3 * 30 - 1.3 * 0.7)

    def test_guards(self):
        for data in [
            {"faces": True, "below": 4},
            {"faces": 5, "below": 0},
            {"faces": 64, "below": 65},
        ]:
            m = model(8)
            m["mesh"]["grading"] = data
            with self.assertRaises(ValueError):
                WallSystem(m)
        for extra in [{"extension": 20}, {"splits": []}]:
            m = model(8)
            m["mesh"].update(extra)
            with self.assertRaises(ValueError):
                WallSystem(m)
        with self.assertRaisesRegex(ValueError, "mesh limit"):
            WallSystem(model(32, 8))

    def test_two_successive_and_matched(self):
        def row(n, value):
            m = model(n)
            m["stages"] = [{"duration": 1}]
            return {
                "model": m,
                "cells": n * 100,
                "checks": [
                    {
                        "stage": 0,
                        "time": 1,
                        "crestUx": value,
                        "settlement": 1,
                        "baseUplift": 1,
                    }
                ],
            }

        history = [row(4, 98), row(6, 100), row(8, 100)]
        self.assertFalse(convergence(history)["passed"])
        history[0]["checks"][0]["crestUx"] = 99
        self.assertFalse(convergence(history)["passed"])
        history[0]["checks"][0]["crestUx"] = 99.1
        self.assertTrue(convergence(history)["passed"])
        with self.assertRaises(ValueError):
            convergence(history[:2])
        for key, value in [("time", 2), ("stage", 1), ("crestUx", float("nan"))]:
            bad = deepcopy(history)
            bad[-1]["checks"][0][key] = value
            with self.assertRaises(ValueError):
                convergence(bad)
        history[-1]["model"]["wall"]["width"] = 1.8
        with self.assertRaises(ValueError):
            convergence(history)

    def test_static_trial(self):
        from general.wall_limit import bracket, check_factor

        system = WallSystem(model(4, 1))
        bounds = bracket(system, 1.4)
        for key, expected in [("lower", True), ("upper", False)]:
            trial = check_factor(system, 1.4, bounds[key])
            self.assertIs(trial["feasible"], expected)
            self.assertLess(trial["dualResidual"], 1e-6)
        with self.assertRaises(ValueError):
            check_factor(system, 1.4, float("nan"))


class Calibration(unittest.TestCase):
    def test_no_leakage(self):
        expected = robust_endpoints(3)
        changed = deepcopy(HOLES)
        changed[2][-1][:] = [999] * 3
        for record in changed:
            record[-1][1] = 1000
        with patch("crossv6.soil35.HOLES", changed):
            self.assertEqual(robust_endpoints(3), expected)

    def test_comparison(self):
        rows = evaluate()
        self.assertEqual(len({(r["hole"], r["pressure"]) for r in rows}), 15)
        result = scores(rows)
        for k in ("mae", "rmse", "interpolationMAE", "maximum"):
            self.assertLess(result["prediction"][k], result["baseline"][k])
