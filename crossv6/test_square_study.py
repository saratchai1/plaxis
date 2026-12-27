"""Round 30 sensitivity, reversal and separation regressions."""

import unittest

import numpy as np

from crossv6.square_contact import square
from crossv6.square_path import full_model, history
from crossv6.square_study import estimate, path_check, quadratic
from general import solve


class SquareHistory(unittest.TestCase):
    def test_nested_extensions_and_budget(self):
        inner = square(4)["geometry"]["axes"]
        outer = square(4, 16)["geometry"]["axes"]
        self.assertEqual(outer[0][: len(inner[0])], inner[0])
        self.assertEqual(outer[1], inner[1])
        self.assertEqual(outer[2][-1], 8)
        for n, w in [(9, 8), (6, 12)]:
            with self.assertRaises(ValueError):
                square(n, w)

    def test_unequal_ratios_and_bad_sequences(self):
        levels = [3, 4, 6]
        fit = estimate(levels, [7 + 3 / n**2 for n in levels])
        self.assertAlmostEqual(fit["limit_N"], 7)
        self.assertAlmostEqual(fit["order"], 2)
        for values in ([3, 3, 2], [5, 4, 1], [4, np.nan, 2], [1, 2, 3]):
            with self.assertRaises(ValueError):
                estimate(levels, values)

    def test_quadratic_independent_friction(self):
        row = quadratic(2)
        self.assertAlmostEqual(row["smooth_N"], 104695.715, places=2)
        self.assertAlmostEqual(row["mu01_N"], 106117.601, places=2)

    def test_zero_mu_against_production(self):
        model = full_model(2)
        model["stages"] = [{"advance": d} for d in (0.003, 0.001, -0.001, 0.003)]
        states = solve(model)["states"]
        rows = history(2, 2, 0)
        self.assertTrue(
            all(r["shearX_N"] == 0 and r["dissipation_J"] == 0 for r in rows)
        )
        for state, row in zip(states, [rows[0], rows[5], rows[7], rows[-1]]):
            self.assertAlmostEqual(
                state["contact"]["resultant"], row["normal_N"], delta=1e-4
            )

    def test_reversal_and_recontact(self):
        report = path_check(2, 16, 133019.403054)
        rows = report["path"]
        self.assertEqual(rows[17]["sliding"], 0)
        self.assertTrue(all(r["dissipation_J"] >= -1e-8 for r in rows))
        self.assertTrue(all(r["active"] == 0 for r in rows[-4:-1]))
        self.assertAlmostEqual(rows[-1]["normal_N"], rows[0]["normal_N"], places=6)
        self.assertGreater(report["dissipation_J"], 0)

    def test_iteration_failure_and_limits(self):
        with self.assertRaisesRegex(ValueError, "press failed"):
            history(limit=1)
        for options in [{"n": 6}, {"steps": 0}, {"mu": -1}, {"mu": np.inf}]:
            with self.assertRaises(ValueError):
                history(**options)
