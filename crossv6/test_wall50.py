import unittest

import numpy as np

from crossv6.wall50 import case, marked, sliding_check
from general.flood import WallSystem
from general.wall_collapse import consistent, screen
from mechanics.point import point, tensor
from mechanics.soil import Soil


class Cutoff(unittest.TestCase):
    def setUp(self):
        self.params = {"E": 4e6, "nu": 0.3, "c": 30000, "phi": 25}

    def law(self, t):
        return Soil("mohr_coulomb", dict(self.params, tensileStrength=t))

    def test_tip_and_unloading(self):
        for t in (0, float(30000 / np.tan(np.deg2rad(25)))):
            s = self.law(t)
            v = np.array([1.0, 1, 1, 0, 0, 0])
            a, h, _, C, _ = s.update(np.zeros(6), -0.02 * v)
            np.testing.assert_allclose(a, -t * v, atol=1e-7)
            np.testing.assert_allclose(C, 0, atol=1e-7)
            np.testing.assert_allclose(
                s.update(a, 0.001 * v, h)[0], (10000 - t) * v, atol=1e-7
            )

    def test_mixed_tangent(self):
        law = self.law(10000)
        e = np.array([-0.015, 0.02, 0.003, 0.004, 0, 0])

        def f(v):
            return law.update(np.zeros(6), v)

        a, _, _, C, _ = f(e)
        vals = np.linalg.eigvalsh(tensor(a))
        self.assertAlmostEqual(vals[0], -10000)
        self.assertAlmostEqual(
            (1 - law.sf) * vals[2] - (1 + law.sf) * vals[0], law.limit
        )
        fd = np.column_stack(
            [(f(e + d)[0] - f(e - d)[0]) / 2e-7 for d in np.eye(6) * 1e-7]
        )
        np.testing.assert_allclose(C, fd, atol=0.001)

    def test_limits(self):
        for value in (-1, 65000, float("nan")):
            with self.assertRaises(ValueError):
                self.law(value)
        self.assertIsNone(Soil("mohr_coulomb", self.params).tension)

    def test_point(self):
        m = {
            "kind": "mohr_coulomb",
            "nu": 0.3,
            "E": 4e6,
            "K0": 1,
            "vertical": 1e5,
            "cohesion": 30000,
            "phi": 25,
            "tensileStrength": 0,
            "stages": [{"strain": [-0.02] * 3 + [0] * 3, "repeat": 2}],
        }
        self.assertAlmostEqual(point(m)["history"][-1]["p"], 0)
        with self.assertRaises(ValueError):
            point(dict(m, hardening=1))

    def test_refinement(self):
        m = case(0.3, 1, 1)
        self.assertEqual(WallSystem(m).m.ne, 1238)
        self.assertFalse(marked({"model": m, "states": [{"cornerMaxPa": 0}]}))
        self.assertTrue(marked({"model": m, "states": [{"cornerMaxPa": 40000}]}))
        m["stages"][-1]["staticCheck"] = True
        with self.assertRaises(ValueError):
            WallSystem(m)

    def test_sliding(self):
        for mu in (0.3, 0.45):
            self.assertAlmostEqual(sliding_check(mu)["numerical"], mu * 6.5)

    def test_peak(self):
        rows = [
            {
                "accepted": True,
                "factor": 3 - i * i * 0.001,
                "settlement": i * 0.001,
                "exactWork": -1.0,
                "frictionUse": 0.4,
                "bands": [True] * 3,
                "residuals": [0],
            }
            for i in range(3)
        ]
        hit = screen(rows)
        self.assertEqual(hit["events"][0]["onset"], 3.0)
        self.assertTrue(consistent([hit] * 3))
        self.assertFalse(consistent([hit, hit, {"events": [{"onset": 3.1}]}]))
        self.assertFalse(screen(rows[:2] + [{"accepted": False}])["events"])
        for change in [
            {"factor": 4},
            {"bands": [True, False, True]},
            {"exactWork": 0.01},
            {"settlement": 0},
        ]:
            self.assertFalse(screen(rows[:2] + [dict(rows[2], **change)])["events"])
        with self.assertRaises(ValueError):
            screen([dict(rows[0], residuals=[0.001])])
