"""Engineering checks for SI staged Q4/Q4 strip placement."""

from math import log
import unittest

import numpy as np

from general import solve
from mechanics.fill import profile


def example():
    return dict(
        units="SI",
        analysis="fill",
        x=[0, 1, 2, 3, 4, 5, 6],
        waterDepth=0,
        fill=dict(weight=17500, cohesion=0, phi=28),
        layers=[
            dict(
                thickness=2,
                cells=4,
                dryWeight=16000,
                satWeight=19810,
                kx=1e-5,
                ky=2e-5,
                nu=0.2,
                cohesion=50e3,
                phi=20,
                kappa=0.02,
                K0=0.5,
                POP=0,
                **{"lambda": 0.1},
            )
        ],
        stages=[dict(width=6, thickness=0.2, seconds=1e9, steps=10)],
        observe=[0],
    )


class StripTests(unittest.TestCase):
    def test_drained_constrained_column(self):
        model = example()
        r = solve(model)
        row = r["history"][0]
        self.assertLess(abs(row["instantSettlement"]), 1e-11)
        # Each cell's constrained modulus follows directly from its specified
        # bulk and shear laws. One-dimensional long-time compression is qh/M.
        expected = 0.0
        for mid in [0.25, 0.75, 1.25, 1.75]:
            eff = 10000 * mid
            probe = max(eff, 10000)
            bulk = 2 / 3 * probe / (0.1 * log(1 + probe / eff))
            G = 1.5 * 0.6 / 1.2 * (2 / 3) * eff / 0.02
            expected += 3500 * 0.5 / (bulk + 4 * G / 3)
        self.assertAlmostEqual(row["settlement"], expected, places=9)
        self.assertAlmostEqual(row["outflowPerLength"], 6 * expected, places=9)
        self.assertLess(np.max(np.abs(r["frames"][0]["excessPressure"])), 1e-7)
        self.assertIsNone(row["stableScreen"])
        self.assertLess(r["maxVolumeErrorPerLength"], 1e-10)

    def test_layers_water_and_exact_strip_force(self):
        model = example()
        second = dict(model["layers"][0], dryWeight=15000, satWeight=18000, ky=1e-8)
        model["layers"].append(second)
        model["waterDepth"] = 1
        _, eff = profile(model["layers"], np.array([0.5, 1.5, 3.0]), 1.0)
        np.testing.assert_allclose(eff, [8000, 21000, 34190])
        model["stages"][0].update(width=2.25, seconds=2000)
        model["stages"].append(dict(width=1.4, thickness=0.4, steps=3, seconds=150))
        model["search"] = dict(entry=[0, 0.5], exit=[4, 5], sag=[1], samples=40)
        q = solve(model)
        self.assertTrue(q["scheduleComplete"])
        self.assertAlmostEqual(
            q["history"][1]["loadPerLength"], 17500 * (0.2 * 2.25 + 0.4 * 1.4)
        )
        self.assertEqual(q["history"][1]["elapsedSeconds"], 2150)
        self.assertLess(max(q["forceResidual"], q["fluidResidual"]), 1e-9)
        self.assertIsNone(q["screenBracket"])

    def test_no_postfailure_or_unforced_stability(self):
        m = example()
        m["search"] = dict(entry=[0], exit=[5], sag=[1], samples=40)
        with self.assertRaisesRegex(ValueError, "No driven"):
            solve(m)
        m["layers"][0].update(cohesion=0, phi=0)
        m["stages"][0].update(width=2.5)
        r = solve(m)
        self.assertEqual(r["screenBracket"], [0, 0.2])
        self.assertFalse(r["scheduleComplete"])
        self.assertNotIn("settlement", r["history"][0])
        self.assertEqual(r["frames"], [])
        self.assertIsNone(r["certifiedFS"])

    def test_invalid_data(self):
        for obj, key, value in [
            ("layers", "ky", -1),
            ("layers", "nu", 0.5),
            ("layers", "cells", False),
            ("layers", "POP", -1),
            ("stages", "steps", 0),
            ("stages", "seconds", float("nan")),
        ]:
            model = example()
            model[obj][0][key] = value
            with self.assertRaises(ValueError):
                solve(model)
        for extra in [
            dict(units="kPa"),
            dict(x=[0, 2, 1]),
            dict(observe=[-1]),
            dict(unknown=0),
        ]:
            with self.assertRaises(ValueError):
                solve(dict(example(), **extra))

    def test_constant_cohesion_moment(self):
        from math import asin

        m = example()
        m["layers"][0].update(phi=0)
        m["search"] = dict(entry=[0], exit=[5], sag=[1], samples=20)
        m["stages"][0]["width"] = 2.5
        r = solve(m)
        radius = 25 / 8 + 0.5
        resisting = 2 * asin(2.5 / radius) * radius**2 * 50000
        driving = 3500 * 2.5 * 1.25
        self.assertAlmostEqual(r["history"][0]["screen"], resisting / driving, places=9)

    def test_public_revision_guard(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from tracks.fill import prepare

        with TemporaryDirectory() as d:
            target = Path(d) / "environment" / "data"
            target.mkdir(parents=True)
            (target / "problem.json").write_text("{}")
            with self.assertRaisesRegex(ValueError, "revision"):
                prepare({"problemSha256": "0" * 64}, Path(d))
