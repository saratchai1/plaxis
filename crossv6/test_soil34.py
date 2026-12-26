"""Independent checks of preparation history and hydraulic work."""

import json
import unittest
from pathlib import Path

import numpy as np

from crossv6.soil34 import cu, drawdown
from general import solve
from general.flood import WallSystem


class Preparation(unittest.TestCase):
    def test_unload(self):
        m = cu()
        m["pressurePath"].append(dict(pressure=100000, steps=3, duration=600))
        r = solve(m)
        self.assertEqual(r["shearStartOCR"], 2)
        self.assertEqual(r["preparationSteps"], 15)
        self.assertAlmostEqual(r["shearPath"][-1]["axialStrain"], 0.1)
        self.assertAlmostEqual(r["states"][14]["capPressure"][0], 200000, places=3)
        # For this overconsolidated path MC is reached before cap yield.
        a = m["material"]
        phi = np.radians(a["phi"])
        limit = 6 * np.sin(phi) / (3 - np.sin(phi)) * (100000 + a["c"]/np.tan(phi))
        self.assertAlmostEqual(r["peakQ"], limit, places=3)

    def test_subdivision(self):
        m = cu()
        m["pressurePath"][0]["steps"] = 1
        a = solve(m)
        self.assertAlmostEqual(a["peakQ"], solve(cu())["peakQ"], places=3)
        self.assertEqual(a["shearStartOCR"], 1)
        self.assertFalse(a["designApproval"])

    def test_guards(self):
        for key, val in [("pressure", 0), ("duration", -1), ("steps", 100),
                         ("steps", True), ("ocr", 2)]:
            m = cu()
            m["pressurePath"][0][key] = val
            with self.assertRaises(ValueError):
                solve(m)


class Drawdown(unittest.TestCase):
    def test_equal_water(self):
        a = WallSystem(drawdown())
        b = a.base
        p = np.full(a.m.n, 9810.)
        r = -a.Q.T @ p - b.load(1, 0, 1)
        r[list(a.fixed)] = 0
        expected = np.zeros_like(r)
        expected[a.m.width:a.m.width+3] = [-6867, 0, 2403.45]
        expected[-3:] = [6867, 0, -2403.45]
        np.testing.assert_allclose(r, expected, atol=1e-8)
        out = b.outputs(np.zeros_like(r), 1, 0, 1, p)
        np.testing.assert_allclose(out["baseEndForces"], 0, atol=1e-9)

    def test_triangular_pressure(self):
        a = WallSystem(drawdown())
        b = a.base
        p = np.zeros(a.m.n)
        nodes = b.nodes[:b.b+1]
        p[nodes] = np.linspace(0, 12000, len(nodes))
        f = -(b.U.T @ p)[a.m.width:].reshape(-1, 3)
        self.assertAlmostEqual(f[:, 1].sum(), 6000 * 1.3)
        # Remove right wall pressure moment (shared bottom corner).
        y = b.w["depth"] / 2
        moment = f[:, 1] @ np.linspace(0, 1.3, len(nodes)) + f[:, 2].sum()
        self.assertAlmostEqual(moment - 12000*y*y/6, 4000 * 1.3**2)
        self.assertAlmostEqual(f[0, 2], 12000/b.b * b.length**2/30)

    def test_reversal(self):
        m = drawdown(side=4, vertical=1, n=2)
        r = solve(dict(m, staticCheck=True))
        s = r["states"][-1]
        self.assertAlmostEqual(s["stemShear"], -784.8)
        self.assertAlmostEqual(s["stemMoment"], -654.)
        self.assertTrue(all(a["converged"] for a in r["strengthPath"]))
        self.assertLess(abs(s["water"]["cumulativeError"]), 1e-8)
        self.assertLess(s["staticReduction"]["upper"]-s["staticReduction"]["lower"], .005)
        self.assertIsNone(r["globalFS"])

    def test_invalid_water(self):
        for h in (-1., 0.2, 2.):
            m = drawdown()
            m["stages"][0]["insideHead"] = h
            with self.assertRaises(ValueError):
                solve(m)
        with self.assertRaises(ValueError):
            solve(drawdown(transfer="other"))

    def test_examples(self):
        for name, model in [("cu-path", cu()), ("drawdown", drawdown())]:
            self.assertEqual(json.loads(Path(f"examples/v7-{name}.json").read_text()), model)
