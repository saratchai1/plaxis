"""Independent equilibrium, geometry and history checks."""

import math
import unittest
from types import SimpleNamespace

import numpy as np

from crossv6.slices48 import WATER, arc, ordinary, search
from crossv6.soil33 import wall
from general.flood import WallSystem
from general.wall_mechanism import interface, persistence
from general.wall_search import work_mode


class Contact(unittest.TestCase):
    def test_opposite_tractions(self):
        b = SimpleNamespace(
            b=1, w={"friction": 0.5}, initial=np.zeros(6), wt=np.full(6, 0.5)
        )
        s = {
            "contactNormal": [100, 100, 0, 0, 0, 0],
            "contactShear": [25, -25, 0, 0, 0, 0],
            "contactSlip": [0] * 6,
            "contactPressure": [0] * 6,
            "stemShear": 0,
        }
        result = interface(s, b, 2)
        self.assertEqual(result["shear"], 0)
        self.assertEqual(result["absoluteShear"], result["capacity"])
        self.assertEqual(result["limitWidth"], 1.0)
        with self.assertRaisesRegex(ValueError, "Contact bound"):
            interface(s, b, 3)
        s["stemShear"] = 10
        with self.assertRaisesRegex(ValueError, "Horizontal wall balance"):
            interface(s, b, 2)

    def test_negative_interface(self):
        C = np.array([[0.0, 4.0], [0.0, 0.0]])
        plate = np.eye(2) * 0.25
        r = work_mode(C + np.eye(2), parts=(C, plate))
        self.assertAlmostEqual(r["minWork"], -1.0)
        self.assertAlmostEqual(r["modalWork"]["interface"], -2.0)
        self.assertAlmostEqual(r["modalWork"]["soil"], 0.75)

    def test_persistent_points(self):
        m = WallSystem(wall()).m
        x = np.zeros((4, m.ne))
        x[0] = 1
        self.assertEqual(persistence(m, x, x, 1.3, 0.7, 0.75), [True, True, False])
        self.assertEqual(
            persistence(m, x, np.roll(x, 1, axis=0), 1.3, 0.7, 0.75), [False] * 3
        )

    def test_rejected_trial_not_plotted(self):
        from crossv6.report48 import section

        r = {
            "model": {
                "failureSearch": {"localization": 1e-4},
                "wall": {"width": 1.3, "depth": 0.7},
            },
            "mesh": {
                "elements": [[0, 1, 2, 3]],
                "nodes": [[0, -1], [1, -1], [1, -0.7], [0, -0.7]],
            },
            "failureSearch": {"trials": []},
        }
        trials = r["failureSearch"]["trials"]
        for i, flag in enumerate([True, False, True]):
            trials.append(
                {
                    "accepted": flag,
                    "factor": i + 1,
                    "localization": {"gaussShear": [[0.001 if flag else 0, 0, 0, 0]]},
                }
            )
        self.assertIn("#c84726", section(r))
        trials[-1]["accepted"] = False
        self.assertNotIn("<svg", section(r))


class Slices(unittest.TestCase):
    def test_single_slice(self):
        def trial(u):
            return ordinary(
                *(np.array([x]) for x in (100.0, u, 2.0, 0.6, 10.0, 0.5)), 5.0
            )

        self.assertAlmostEqual(trial(10), (25 + 80 * 0.8 * 0.5) / 65)
        self.assertIsNone(trial(60))

    def test_uniform_arc(self):
        # Symmetric soil weight cancels in moment. Stem weight at center.
        m = wall()
        w = m["wall"]
        w["unitWeight"] = m["layers"][0]["saturatedWeight"]
        for layer in m["layers"]:
            layer["material"].update(c=10000.0, phi=0.0)
        L = 4.0
        r = arc(m, L, L - w["width"], 0.5, 1024)
        radius = 5.0
        h = m["stages"][-1]["head"]
        moment = WATER * h * L**2 / 2 + WATER * h**2 / 2 * (3 - h / 3)
        exact = 10000 * 2 * radius**2 * math.asin(L / radius) / moment
        self.assertAlmostEqual(r["factor"] / exact, 1.0, places=5)

    def test_invalid_circle(self):
        m = wall()
        self.assertIsNone(arc(m, 0.25, 0.25, 0.25, 64))
        with self.assertRaises(ValueError):
            arc(m, 1, 1, 0, 64)
        m["stages"][-1]["insideHead"] = 1.0
        with self.assertRaises(ValueError):
            search(m, 80)
