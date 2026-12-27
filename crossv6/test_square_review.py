"""Independent bounds, controls, and offline review regression checks."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from crossv6.square_bounds import bounds, constraints
from crossv6.square_faces import face_map
from crossv6.square_newton import surface
from crossv6.square_review import record, write


class ReviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mesh = surface(2, coordinates=True)
        cls.series = bounds(cls.mesh)

    def test_nested_energy(self):
        for a, b in zip(self.series, self.series[1:]):
            self.assertLessEqual(a["sample"]["dual_J"], b["sample"]["dual_J"] + 1e-6)
            self.assertGreaterEqual(
                a["control"]["feasible_J"], b["control"]["feasible_J"] - 1e-6
            )
            self.assertLessEqual(
                b["sample"]["dual_J"], b["control"]["feasible_J"] + 1e-6
            )

    def test_independent_closed_slope(self):
        x, C, z = self.mesh
        T, _ = face_map(x, z)
        K = np.linalg.inv(C[::3, ::3])
        for key, A in [("sample", np.eye(len(x))), ("control", T)]:
            flat = np.linalg.solve(A.T, K @ np.full(len(x), 0.0015))
            unit = np.linalg.solve(A.T, K @ x)
            onset = min(-flat[unit < 0] / unit[unit < 0])
            self.assertAlmostEqual(
                self.series[0][key]["lastClosedSlope"], onset, places=10
            )

    def test_refine_and_reject_bad_division(self):
        x, _, z = self.mesh
        T, _ = face_map(x, z)
        for m in (1, 2, 4):
            A = constraints(x, z, T, m, True)
            np.testing.assert_allclose(A @ np.ones(len(x)), 1.0)
            self.assertAlmostEqual(max(A @ x), 0.5)
        with self.assertRaises(ValueError):
            constraints(x, z, T, 0, True)

    def test_record_and_open_motion(self):
        frames, report = record(self.mesh, 2, 0.0)
        r = next(f for f in frames if f["stage"] == "open travel")
        self.assertAlmostEqual(r["normal_kN"], 0)
        self.assertEqual(max(r["values"][1]), 0)
        self.assertAlmostEqual(max(r["values"][2]), 1.0)
        self.assertAlmostEqual(
            sum(f["work_J"] for f in frames), report["dissipation_J"]
        )

    def test_offline_output(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            write({"example": "</script>"}, folder)
            text = (folder / "v7-square-review.html").read_text(encoding="utf8")
            self.assertNotIn("__STUDY__", text)
            self.assertNotIn('"</script>"', text)
            self.assertNotIn("https://", text)
