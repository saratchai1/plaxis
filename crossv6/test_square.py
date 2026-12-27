"""Regression and failure checks for the isolated square footing study."""

import unittest

import numpy as np

from crossv6.square_contact import friction, level, square
from crossv6.square_reference import reference
from general import solve


class SquareStudy(unittest.TestCase):
    def test_independent_assembly_and_slip(self):
        row = level(2)
        self.assertGreater(row["mu01"]["slidingQuarterNodes"], 0)
        self.assertAlmostEqual(row["mu01"]["maxShearRatio"], 0.1, places=7)
        self.assertAlmostEqual(row["smooth_N"], 131646.798, places=2)

    def test_zero_friction_matches_unilateral(self):
        model = square(3)
        smooth = solve(model)["states"][0]["contact"]
        self.assertAlmostEqual(
            friction(model, 0)["force_N"], 4 * smooth["resultant"], places=6
        )

    def test_stick_limit(self):
        model = square(2)
        rough = friction(model, None)
        result = friction(model, 1.0)
        self.assertEqual(result["slidingQuarterNodes"], 0)
        self.assertLess(abs(result["force_N"] / rough["force_N"] - 1), 1e-8)

    def test_reject_nonphysical_inputs(self):
        for mu in (-1, np.nan, np.inf):
            with self.assertRaises(ValueError):
                friction(square(2), mu)
        for n in (0, True, 10):
            with self.assertRaises(ValueError):
                square(n)

    def test_fail_closed(self):
        with self.assertRaisesRegex(ValueError, "iteration failed"):
            friction(square(2), 0.1, limit=1)
        model = square(2)
        model["stages"][0]["advance"] = -0.003
        with self.assertRaisesRegex(ValueError, "compression"):
            friction(model, 0)

    def test_independent_replay_rejects_wrong_direction(self):
        model = square(2)
        x, y, _ = model["geometry"]["axes"]
        shear = np.array(friction(model, 0.1)["shear_N"])
        with self.assertRaisesRegex(ValueError, "Coulomb"):
            reference(np.array(x), np.array(y), False, -shear)
