"""Adaptive section, dual equilibrium and CU fitting guards."""

import unittest
from copy import deepcopy
from unittest.mock import patch

import numpy as np

from crossv6.soil33 import wall
from crossv6.soil35 import HOLES, cu, fit, plateau, samples, slope
from general import solve
from general.adaptive import mark
from general.flood import WallSystem


def example():
    m = wall()
    m["stages"] = m["stages"][:2]
    m["hydraulicTransfer"] = "consistent"
    return {
        "units": "SI",
        "analysis": "wall_adaptive",
        "section": m,
        "levels": 2,
        "fraction": 0.55,
    }


class Refinement(unittest.TestCase):
    def test_replay(self):
        m = example()
        before = deepcopy(m)
        r = solve(m)
        self.assertEqual(m, before)
        a, b = r["refinement"]
        self.assertGreater(b["elements"], a["elements"])
        repeat = solve(r["refinedSection"])
        self.assertEqual(repeat["sha256"], b["sha256"])
        self.assertEqual(r["states"], repeat["states"])
        self.assertIsNone(r["globalFS"])
        self.assertFalse(r["designApproval"])
        t = r["states"][-1]["staticReduction"]
        self.assertAlmostEqual(sum(t["cellActivity"]), 1, delta=1e-6)
        self.assertEqual(len(t["cellActivity"]), b["elements"])
        self.assertGreaterEqual(min(t["cellActivity"]), -1e-8)
        for row in t["trials"]:
            self.assertLess(row["dualResidual"], 1e-6)
            if row["factor"] == t["upper"]:
                self.assertGreater(row["dualPa"], 0)
            if row["factor"] == t["lower"]:
                self.assertLess(row["slackPa"], 0)

    def test_localization(self):
        mesh = WallSystem(wall()).m.summary()
        e = np.array(mesh["elements"])
        x, z = np.array(mesh["nodes"])[e].mean(axis=1).T
        for target in [(0.1625, -2.35), (-19, -0.1)]:
            weights = np.zeros(len(e))
            weights[np.argmin((x - target[0]) ** 2 + (z - target[1]) ** 2)] = 1
            split = mark(mesh, weights, 1.3, 0.7, 0.5)
            if target[0] > 0:
                self.assertEqual(
                    split, {"side": [], "rows": [0], "base": True, "faces": False}
                )
            else:
                self.assertEqual(
                    split, {"side": [3], "rows": [], "base": False, "faces": True}
                )

    def test_nested_geometry(self):
        m = wall()
        initial = WallSystem(m).m
        m["mesh"]["splits"] = [
            {"side": [0, 3], "rows": [0, 1, 7], "base": True, "faces": True}
        ]
        a = WallSystem(m)
        self.assertLessEqual(set(map(tuple, initial.x)), set(map(tuple, a.m.x)))
        depth = -a.m.X[:, :, 1].mean(axis=1)
        np.testing.assert_array_equal(
            a.m.m, np.searchsorted([s["bottom"] for s in m["layers"]], depth)
        )
        area = np.prod(np.ptp(a.m.X, axis=1), axis=1).sum()
        self.assertAlmostEqual(area, 41.3 * 30 - 1.3 * 0.7)
        self.assertAlmostEqual(a.base.wt.sum(), 1.3 + 2 * 0.7)

    def test_bad_options(self):
        for data in (
            {"levels": True},
            {"levels": 7},
            {"fraction": 1},
            {"fraction": 0},
        ):
            with self.assertRaises(ValueError):
                solve(dict(example(), **data))
        for ids in ([True], [0, 0], [-1], [4]):
            m = wall()
            m["mesh"]["splits"] = [
                {"side": ids, "rows": [], "base": False, "faces": False}
            ]
            with self.assertRaises(ValueError):
                solve(m)

    def test_cap_on_growth(self):
        m = wall()
        m["mesh"]["splits"] = [
            {"side": [], "rows": [], "base": True, "faces": True}
        ] * 6
        with self.assertRaisesRegex(ValueError, "mesh limit"):
            solve(m)


class Calibration(unittest.TestCase):
    def test_leave_out(self):
        train = samples(3)
        self.assertEqual(len(train), 12)
        new = deepcopy(HOLES)
        new[2][-1][:] = [1, 2, 3]
        with patch("crossv6.soil35.HOLES", new):
            self.assertEqual(samples(3), train)
            self.assertNotEqual(samples(1), train)

    def test_high_pressure(self):
        m = cu()
        a = m["material"]
        ref = plateau(a, 200)
        a["M"] = fit(samples(3))
        self.assertGreater(a["M"], slope(a))
        q = solve(m)["peakQ"] / 1000
        self.assertAlmostEqual(q, plateau(a, 200), places=4)
        self.assertLess(abs(q - 122), abs(ref - 122))
        self.assertEqual(cu()["material"]["M"], 1.4)
