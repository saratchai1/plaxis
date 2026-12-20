"""Independent continuum checks of the equal-strain radial FE model."""

import unittest
import math
import numpy as np
from scipy.integrate import quad
from mechanics.radial import solve

BASE = dict(
    analysis="radial_consolidation",
    units="SI",
    length=8.0,
    waterWeight=9800.0,
    drainRadius=0.03,
    rings=[dict(radius=0.62, k=2.7e-9, modulus=3.5e6, segments=64)],
    stages=[dict(seconds=360000.0, steps=80, load=67000.0)],
)


def reference(model):
    # Exact resistance for uniform compression rate from radial continuity,
    # integrated independently over each material ring.
    a = model["drainRadius"]
    R = model["rings"][-1]["radius"]
    delta = R * R - a * a
    resistance = rigidity = 0.0
    for ring in model["rings"]:
        b = ring["radius"]
        resistance += (
            quad(lambda r: (R * R - r * r) ** 2 / r, a, b, epsabs=1e-13)[0] / ring["k"]
        )
        rigidity += ring["modulus"] * (b * b - a * a) / delta
        a = b
    tau = resistance * model["waterWeight"] / (2 * delta * rigidity)
    return tau, rigidity


def error(model):
    tau, _ = reference(model)
    h = solve(model)["history"][-1]
    return abs(h["degree"] + math.expm1(-h["time"] / tau))


class RadialTests(unittest.TestCase):
    def test_ideal_refinement(self):
        errors = []
        for n in (12, 24, 48, 96):
            m = {
                **BASE,
                "rings": [dict(BASE["rings"][0], segments=n)],
                "stages": [dict(BASE["stages"][0], steps=n * n)],
            }
            errors.append(error(m))
        self.assertLess(errors[1], errors[0] / 3)
        self.assertLess(errors[2], errors[1] / 3)
        self.assertLess(errors[3], errors[2] / 3)
        self.assertLess(errors[3], 0.0001)

    def test_spatial_refinement_at_fixed_time_step(self):
        tau, _ = reference(BASE)
        duration = BASE["stages"][0]["seconds"]
        steps = BASE["stages"][0]["steps"]
        target = 1 - (1 + duration / (tau * steps)) ** (-steps)
        previous = 1.0
        for n in (12, 24, 48):
            model = {**BASE, "rings": [dict(BASE["rings"][0], segments=n)]}
            current = abs(solve(model)["history"][-1]["degree"] - target)
            self.assertLess(current, previous / 3)
            previous = current

    def test_smear_and_rigid_plate(self):
        a = BASE["rings"][0]
        m = {
            **BASE,
            "rings": [dict(a, radius=0.08, k=3.7e-10, modulus=1.2e6, segments=24), a],
        }
        self.assertLess(error(m), 0.002)
        self.assertLess(
            solve(m)["history"][-1]["degree"], solve(BASE)["history"][-1]["degree"]
        )
        h = solve(m)["history"][-1]
        self.assertAlmostEqual(
            h["settlement"],
            h["degree"] * BASE["length"] * 67000 / reference(m)[1],
            places=8,
        )

    def test_conservation_and_vacuum(self):
        m = {
            **BASE,
            "stages": [
                *BASE["stages"],
                dict(load=0, drainPressure=-50000, steps=30, seconds=1.0e5),
            ],
        }
        r = solve(m)
        self.assertEqual(r["profiles"][-1]["pressure"][0], -50000)
        self.assertAlmostEqual(
            sum(t["drainage"] for t in r["history"]),
            r["history"][-1]["settlement"],
            places=10,
        )
        for t in r["history"]:
            self.assertLess(abs(t["equilibrium"]), 1.0e-6)
            self.assertLess(abs(t["imbalance"]), 1.0e-10)

    def test_storage_and_unloading(self):
        a = BASE["rings"][0]
        s = 1.0e-7
        m = {
            **BASE,
            "rings": [dict(a, alpha=0.8, storage=s)],
            "stages": [*BASE["stages"], dict(load=0, steps=80, seconds=2.0e6)],
        }
        r = solve(m)
        self.assertLess(r["history"][-1]["settlement"], r["history"][79]["settlement"])
        self.assertIsNone(r["history"][-1]["degree"])
        x = np.array(r["radius"])
        p = np.array(r["profiles"][-1]["pressure"])
        # Integrate linear pressures with independent Gaussian quadrature.
        mean = 0
        for weight in (0.5 - 0.5 / math.sqrt(3), 0.5 + 0.5 / math.sqrt(3)):
            xp = x[:-1] + weight * np.diff(x)
            pp = p[:-1] + weight * np.diff(p)
            mean += np.sum(np.diff(x) * xp * pp) / (x[-1] ** 2 - x[0] ** 2)
        mass = 0.8 * r["history"][-1]["settlement"] - s * mean * m["length"]
        self.assertAlmostEqual(
            mass, sum(t["drainage"] for t in r["history"]), places=10
        )

    def test_bad_model(self):
        for values in [
            dict(units="MPa"),
            dict(rings=[]),
            dict(drainRadius=0.8),
            dict(rings=[dict(BASE["rings"][0], k=0)]),
            dict(stages=[dict(load=7.0e3, seconds=0)]),
        ]:
            with self.assertRaises(ValueError):
                solve({**BASE, **values})
