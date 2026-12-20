"""Independent continuum and equilibrium checks for the SI layer solver."""

import unittest
import numpy as np
from scipy.optimize import brentq
from continuum.layers import solve

SOIL = dict(
    length=4.5,
    cells=60,
    E=24.0e6,
    nu=0.27,
    cohesion=8000,
    friction=0.51,
    unitWeight=19000,
)
SLOPE = dict(
    units="SI", analysis="layer", mode="slope", inclination=0.32, layers=[SOIL]
)
CLAY = dict(length=1.2, cells=100, E=12.0e6, nu=0.22, k=1.1e-8)
PLATE = dict(
    units="SI",
    analysis="layer",
    mode="plate",
    height=1.7,
    layers=[CLAY],
    stages=[
        dict(load=76000.0, seconds=3600, steps=180),
        dict(load=76000.0, seconds=35000, steps=700),
    ],
)


def series(time):
    # Incompressible Mandel series, first 50 modes at positive time.
    soil = CLAY
    nu = soil["nu"]
    E = soil["E"]
    a = (1 - nu) / (0.5 - nu)
    roots = np.array(
        [
            brentq(
                lambda x: np.tan(x) - a * x,
                j * np.pi + 1.0e-8,
                (j + 0.5) * np.pi - 1.0e-8,
            )
            for j in range(50)
        ]
    )
    c = soil["k"] * E * (1 - nu) / ((1 + nu) * (1 - 2 * nu) * 9810)
    f = (
        76000
        * np.sin(roots)
        / (roots - np.sin(roots) * np.cos(roots))
        * np.exp(-c * time * (roots / soil["length"]) ** 2)
    )
    p = f @ (1 - np.cos(roots))
    mean = f @ (np.sin(roots) / roots - np.cos(roots))
    strain = (1 - nu**2) / E * (76000 - mean * (1 - 2 * nu) / (1 - nu))
    return p, strain


class LayerTests(unittest.TestCase):
    def test_slope_gravity(self):
        for w in (0.0, 9800.0):
            r = solve({**SLOPE, "layers": [dict(SOIL, waterWeight=w)]})
            c = np.cos(0.32)
            depth = 4.5 * c
            self.assertAlmostEqual(r["baseNormal"], (19000 - w) * depth * c, places=5)
            self.assertAlmostEqual(
                r["baseShear"], 19000 * depth * np.sin(0.32), places=5
            )
            self.assertAlmostEqual(r["pressure"][-1], w * depth * c, places=5)
            self.assertAlmostEqual(
                r["shearDisplacement"][0],
                r["baseShear"] * depth * 1.27 / 24.0e6,
                places=10,
            )

    def test_slope_steady_flow(self):
        errors = []
        for n in (20, 80, 320):
            r = solve({**SLOPE, "layers": [dict(SOIL, cells=n)]})
            f = 8000 + r["baseNormal"] * np.tan(0.51)
            limit = np.sqrt((f / r["baseShear"]) ** 2 - np.tan(0.51) ** 2)
            errors.append(abs(r["factor"] - limit))
            self.assertEqual(r["criticalElement"], n - 1)
        self.assertLess(errors[-1], 0.001)
        self.assertLess(errors[-1], errors[0] / 14)

    def test_weak_band(self):
        weak = dict(SOIL, cells=3, length=0.08, cohesion=200, friction=0.12)
        r = solve({**SLOPE, "layers": [SOIL, weak, SOIL]})
        self.assertIn(r["criticalElement"], range(60, 63))
        self.assertLess(r["factor"], 1)

    def test_rigid_plate_series(self):
        stages = solve(PLATE)["states"]
        self.assertGreater(stages[0]["pressure"][0], 38000)
        for h in stages:
            p, strain = series(h["time"])
            self.assertLess(abs(h["pressure"][0] / p - 1), 0.002)
            self.assertLess(abs(h["strain"] / strain - 1), 0.001)
            self.assertEqual(h["pressure"][-1], 0.0)

    def test_plate_mass(self):
        r = solve(PLATE)
        s = r["states"][-1]
        width_change = s["lateralDisplacement"][-1] / CLAY["length"]
        self.assertAlmostEqual(
            sum(row["drainage"] for row in r["states"]),
            s["settlement"] - width_change * 1.7,
            places=10,
        )

    def test_mixed_material(self):
        m = {
            **PLATE,
            "layers": [
                CLAY,
                dict(CLAY, length=0.6, E=7.0e6, k=2.0e-9, alpha=0.8, storage=1.0e-8),
            ],
        }
        r = solve(m)
        self.assertLess(max(abs(h["imbalance"]) for h in r["states"]), 1.0e-9)

    def test_invalid(self):
        for m in (
            {**SLOPE, "inclination": 30},
            {**PLATE, "height": -5},
            {**PLATE, "layers": [dict(CLAY, nu=0.5)]},
            {**SLOPE, "task": "any"},
        ):
            with self.assertRaises(ValueError):
                solve(m)
