"""Regression checks for load subdivision and partial lift-off."""

import unittest

import numpy as np

from crossv6.square_cycle import SLOPE, check_smooth, contracting, run
from crossv6.square_path import history


class Rocking(unittest.TestCase):
    def test_signed_tilt_mirror(self):
        right, r = run(2, 8, SLOPE)
        left, l = run(2, 8, -SLOPE)
        self.assertAlmostEqual(right["tip_N"], left["tip_N"], places=5)
        self.assertAlmostEqual(right["moment_Nm"], -left["moment_Nm"], places=5)
        for key in ("compression_N", "gap_m"):
            a, b = (np.array(rows[15]["patch"][key]).reshape(5, 5) for rows in (r, l))
            np.testing.assert_allclose(a, b[:, ::-1], atol=1e-9)

    def test_open_nodes_and_return(self):
        report, rows = run(2, 4, SLOPE)
        patch = rows[7]["patch"]
        opened = np.array(patch["gap_m"]) > 1e-10
        self.assertEqual(report["open"], 10)
        self.assertEqual(rows[-1]["active"], 25)
        for key in ("compression_N", "shearXZ_N"):
            np.testing.assert_allclose(np.array(patch[key])[opened], 0, atol=1e-7)

    def test_independent_active_set(self):
        self.assertLess(check_smooth(2)["maxGapDifference_m"], 1e-10)

    def test_refined_vertical_strokes(self):
        rows = history(2, steps=4, vertical=4)
        self.assertEqual(len(rows), 33)
        self.assertAlmostEqual(rows[0]["depth_m"], 0.00075)
        self.assertAlmostEqual(rows[3]["normal_N"], rows[-1]["normal_N"], places=5)
        self.assertEqual(
            next(r for r in rows if r["stage"] == "open travel")["active"], 0
        )

    def test_invalid_strokes_and_slope(self):
        for kw in [{"vertical": 0}, {"vertical": 65}, {"tilt": np.nan}, {"tilt": 0.02}]:
            with self.assertRaises(ValueError):
                history(**kw)

    def test_failure_is_not_convergence(self):
        with self.assertRaises(ValueError):
            contracting([{"value": v} for v in (4, 3, 1)], "value")
        with self.assertRaisesRegex(ValueError, "seat"):
            history(2, tilt=SLOPE, limit=1)
