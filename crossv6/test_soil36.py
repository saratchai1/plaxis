"""Footing mesh, nonlinear event and calibration checks."""

import json
import unittest
from copy import deepcopy
from unittest.mock import patch

import numpy as np

from crossv6.soil33 import HOLES, wall
from crossv6.soil36 import SEARCH, endpoints, lab, variants
from general import solve
from general.adaptive import footing_split
from general.flood import WallSystem
from general.wall_search import event_at, work_mode


class Footing(unittest.TestCase):
    def test_target(self):
        m = wall(side=5, base=6, vertical=2)
        m["mesh"]["splits"] = []
        nodes = set()
        for _ in range(7):
            a = WallSystem(m)
            self.assertLessEqual(nodes, set(map(tuple, a.m.x)))
            nodes = set(map(tuple, a.m.x))
            step = footing_split(a.m.summary(), 1.3, 0.7, 0.21)
            if not any(step.values()):
                break
            m["mesh"]["splits"].append(step)
        self.assertLessEqual(a.base.length, 0.21)
        z = np.unique(-a.m.x[:, 1])
        self.assertLessEqual(max(np.diff(z)[(z[:-1] >= 0.7) & (z[:-1] < 2.0)]), 0.21)
        self.assertEqual(a.base.b, 12)

    def test_plate(self):
        m = wall()
        a = WallSystem(m)
        w = m["wall"]
        w["baseEI"] = w["E"] * w["baseThickness"] ** 3 / 6
        b = WallSystem(m)
        np.testing.assert_allclose(b.base.beam, 2 * a.base.beam)
        np.testing.assert_allclose(b.base.gravity, a.base.gravity)
        np.testing.assert_allclose(
            a.base.K.toarray()[::3, ::3], b.base.K.toarray()[::3, ::3]
        )
        self.assertEqual(a.base.stem(1.4).tolist(), b.base.stem(1.4).tolist())

    def test_variants(self):
        cases = list(variants())
        self.assertEqual(len(cases), 9)
        ref = cases[0][2]["wall"]
        for k, _, m in cases[1:]:
            self.assertEqual([j for j in m["wall"] if m["wall"][j] != ref.get(j)], [k])

    def test_input(self):
        for v in [-1, True, 0]:
            with self.assertRaises(ValueError):
                solve(
                    {
                        "units": "SI",
                        "analysis": "wall_adaptive",
                        "section": wall(),
                        "levels": 2,
                        "fraction": 0.5,
                        "footingTarget": v,
                    }
                )
            m = wall()
            m["wall"]["baseEI"] = v
            with self.assertRaises(ValueError):
                solve(m)


class Events(unittest.TestCase):
    def test_indefinite(self):
        self.assertAlmostEqual(
            work_mode(np.array([[4.0, 6.0], [2.0, 1.0]]))["minWork"], -1.0
        )
        self.assertAlmostEqual(work_mode(np.diag([1e4, 1e-4]))["minWork"], 1.0)
        for normal, usage, work, event in [
            (0, None, 1, "base_detachment"),
            (1, 1, 1, "base_friction_limit"),
            (1, 0.25, -1, "negative_work"),
        ]:
            self.assertEqual(
                event_at(
                    {"baseNormal": normal, "frictionUse": usage, "minWork": work}, {}
                ),
                event,
            )

    def test_rejection(self):
        m = json.loads(SEARCH.read_text())
        m["stages"] = m["stages"][:2]
        m["failureSearch"].update(maximum=2.0, step=0.5, tolerance=0.05)
        ref = WallSystem.step

        def fail(self, h, g, dt, *args, **kwargs):
            if not dt:
                self.p[:] = 123
                raise ValueError("test cutback")
            return ref(self, h, g, dt, *args, **kwargs)

        with patch.object(WallSystem, "step", fail):
            r = solve(m)
        a = r["failureSearch"]
        self.assertEqual(a["status"], "unresolved")
        self.assertIsNone(a["interval"])
        self.assertEqual(a["lastAccepted"], 1)
        self.assertGreater(len(a["trials"]), 1)
        self.assertFalse(a["collapseConfirmed"])
        del m["failureSearch"]
        self.assertEqual(solve(m)["states"], r["states"])

    def test_continuation(self):
        m = json.loads(SEARCH.read_text())
        m["stages"] = m["stages"][:2]
        m["failureSearch"].update(maximum=1.5, step=0.5)
        m["reduction"] = [1.5]
        r = solve(m)
        t = r["failureSearch"]
        self.assertEqual(t["status"], "no_event")
        self.assertAlmostEqual(
            t["trials"][0]["crestUx"], r["strengthPath"][0]["crestUx"]
        )
        self.assertIsNone(r["globalFS"])

    def test_guards(self):
        for k, v in [("step", 0), ("maximum", 1), ("tolerance", 0.5), ("drift", True)]:
            m = json.loads(SEARCH.read_text())
            m["failureSearch"][k] = v
            with self.assertRaises(ValueError):
                solve(m)


class Intermediate(unittest.TestCase):
    def test_exclusions(self):
        original = endpoints(3)
        data = deepcopy(HOLES)
        for hole in data:
            hole[-1][1] = 12345
        data[2][-1][:] = [4, 5, 6]
        with patch("crossv6.soil35.HOLES", data):
            self.assertEqual(endpoints(3), original)

    def test_lab(self):
        rows = [r for r in lab() if r["p"] == 100]
        self.assertEqual(len(rows), 5)
        self.assertLess(sum(abs(r["new"] - r["plot"]) for r in rows) / 5, 2)
