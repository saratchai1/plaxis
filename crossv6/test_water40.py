import unittest

import numpy as np

from crossv6.soil33 import wall
from general import solve
from general.flood import WallSystem, darcy


class Water(unittest.TestCase):
    def test_linear_field(self):
        a = WallSystem(wall())
        p = a.m.x @ np.array([0.12, -0.04]) * 9810
        np.testing.assert_allclose(
            darcy(a.m, a.s.k, p), -a.s.k * [0.12 * 9810, -0.04 * 9810], atol=1e-16
        )

    def test_bottom(self):
        m = wall()
        m["stages"] = m["stages"][:2]
        m["stages"][0]["bottomHead"] = 0
        m["stages"][1]["bottomHead"] = 0.05
        r = solve(m)
        xy = np.array(r["mesh"]["nodes"])
        for i, s in enumerate(r["states"][-4:], 1):
            p = np.asarray(s["excessPressure"])
            np.testing.assert_allclose(p[xy[:, 1] == -30], 9810 * 0.05 * i / 4)
            w = s["water"]
            self.assertAlmostEqual(
                w["change"], w["rightIn"] + w["bottomIn"] - w["leftOut"], places=9
            )
            self.assertLess(abs(w["cumulativeError"]), 1e-8)
            self.assertEqual(len(s["flux"]), 104)
