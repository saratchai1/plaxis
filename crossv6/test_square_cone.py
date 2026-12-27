import unittest
from unittest.mock import patch

import clarabel
import numpy as np

from crossv6.square_cone import polish, project
from crossv6.square_friction import conic
from crossv6.square_newton import surface


class Cone(unittest.TestCase):
    def test_projection_and_jacobian(self):
        x = np.array([[6.0, 3.0, 4.0], [-6.0, 3.0, 4.0], [0.0, 3.0, 4.0]])
        p, j = project(x)
        np.testing.assert_allclose(p, [[6, 3, 4], [0, 0, 0], [2.5, 1.5, 2]])
        for i, h in enumerate(np.eye(3) * 1e-5):
            fd = (project(x + h, False) - project(x - h, False)) / 2e-5
            np.testing.assert_allclose(fd, j[:, :, i], atol=1e-9)

    def test_slide_reverse_and_open(self):
        H = np.diag([1.0, 0.01, 0.01])
        z = np.zeros(3)
        for sign in (1, -1):
            z, _, r = polish(H, np.array([-2.0, -0.1 * sign, 0]), z)
            np.testing.assert_allclose(z, [2.0, 2.0 * sign, 0.0], atol=1e-11)
            self.assertLess(r, 1e-12)
        z, _, _ = polish(H, np.array([1.0, 0.1, 0.0]), z)
        np.testing.assert_allclose(z, 0.0, atol=1e-11)

    def test_no_uncertified_result(self):
        with self.assertRaisesRegex(ValueError, "exhausted"):
            polish(np.eye(3), np.zeros(3), np.ones(3), limit=0)
        with self.assertRaisesRegex(ValueError, "Non-finite"):
            polish(np.eye(3), np.zeros(3), [np.nan, 0, 0])

    def test_reduced_precision_rejected(self):
        with patch.object(clarabel, "DefaultSolver") as factory:
            factory.return_value.solve.return_value.status = (
                clarabel.SolverStatus.AlmostSolved
            )
            with self.assertRaisesRegex(ValueError, "AlmostSolved"):
                conic(surface(2, coordinates=True))

    def test_redundant_stick_and_full_rank(self):
        from crossv6.square_uniqueness import sticking_witness

        x = np.zeros((2, 3))
        state = (x, x, np.array([1.0, 0.0, 0.0, 2.0, 0.0, 0.0]))
        result = sticking_witness(np.ones((2, 1)), state)
        self.assertEqual(result["nullity"], 1)
        self.assertGreater(result["maxLocalSeparation_kN"], 0.09)
        with self.assertRaisesRegex(ValueError, "No redundant"):
            sticking_witness(np.eye(2), state)

    def test_seed_regression(self):
        from crossv6.square_uniqueness import check_repeatability, compare, run

        mesh = surface(2, coordinates=True)
        a = run(mesh)
        b = run(mesh, beta=10)
        check_repeatability(compare(a, b))
        self.assertAlmostEqual(a[0][15]["shear_kN"], -0.96551065, places=6)
        self.assertTrue(all(len(row["continuation"]) == 6 for row in b[0]))
