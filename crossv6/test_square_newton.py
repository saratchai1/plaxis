"""Independent history checks on small meshes, plus failure and symmetry cases."""

import unittest

import numpy as np

from crossv6.square_newton import equilibrium, surface, trace
from crossv6.square_path import increments
from crossv6.square_validation import TILT, compare, evaluate


class NewtonTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.system = surface(2)

    def test_same_mesh_all_stages(self):
        self.assertEqual(compare(2)["stages"], 137)

    def test_quadratic_reversal(self):
        result, rows = evaluate(self.system, 0.0)
        self.assertAlmostEqual(result["press_N"], 106117.601, places=2)
        self.assertGreater(result["work_J"], 0)
        self.assertTrue(all(r["dissipation_J"] >= -1e-8 for r in rows))

    def test_symmetry_and_reclosure(self):
        first, _ = evaluate(self.system, TILT)
        fine, _ = evaluate(self.system, TILT, 3)
        mirror, _ = evaluate(self.system, -TILT, 3)
        self.assertGreater(fine["substeps"], first["substeps"])
        self.assertAlmostEqual(fine["maxStroke_m"], first["maxStroke_m"] / 8)
        self.assertAlmostEqual(fine["moment_Nm"], first["moment_Nm"], places=5)
        self.assertAlmostEqual(fine["residual_Nm"], -mirror["residual_Nm"], places=5)
        self.assertAlmostEqual(fine["work_J"], mirror["work_J"], places=7)

    def test_frictionless(self):
        rows = trace(self.system, increments(4, 2, 0), mu=0)
        self.assertLess(max(abs(r["shearX_N"]) for r in rows), 1e-6)
        self.assertAlmostEqual(rows[1]["normal_N"], 104695.715, places=2)

    def test_scalar_stick_slide_open(self):
        C = np.eye(3)
        for travel, want in [(0.1, 0.1), (1.0, 0.2), (-1.0, -0.2)]:
            f, _ = equilibrium(C, np.array([[2.0, travel, 0]]), np.zeros(3), 0.1)
            np.testing.assert_allclose(f, [2, want, 0], atol=1e-10)
            opened, _ = equilibrium(C, np.array([[-1.0, travel, 0]]), f, 0.1)
            np.testing.assert_allclose(opened, 0, atol=1e-10)

    def test_fail_closed(self):
        for kw in [{"split": 9}, {"split": -1}, {"mu": np.nan}, {"mu": -1}]:
            with self.assertRaises(ValueError):
                trace(self.system, [], **kw)
        with self.assertRaises(ValueError):
            surface(7)
        with self.assertRaisesRegex(ValueError, "budget"):
            equilibrium(np.eye(3), np.zeros((1, 3)), np.zeros(3), 0.1, limit=0)
