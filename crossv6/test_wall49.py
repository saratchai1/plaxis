"""Independent checks for arc continuation, contact and slice balance."""

import unittest

import numpy as np
from scipy.sparse import csr_matrix

from crossv6.equilibrium49 import balance, slices
from crossv6.wall47 import model
from general.flood import WallSystem
from general.wall_arc import advance, bordered, plane


class Continuation(unittest.TestCase):
    def test_fold(self):
        # Equilibrium x² + f = 1 has a singular displacement tangent at x=0.
        v, target = plane(np.array([-0.1, 0.99]), np.array([0.0, 1.0]), 0.1)
        y = np.array([0.0, 1.0])
        for _ in range(5):
            x, f = y
            y += bordered(
                csr_matrix([[2 * x]]),
                np.ones(1),
                v[:1],
                v[1],
                np.array([x * x + f - 1]),
                v @ (y - target),
            )
        self.assertGreater(y[0], 0)
        self.assertLess(y[1], 1)
        self.assertAlmostEqual(y[0] ** 2 + y[1], 1.0)
        self.assertAlmostEqual(v @ (y - target), 0.0)
        with self.assertRaises(ValueError):
            plane(y, y, 0.1)

    def test_contact(self):
        system = WallSystem(model(4, 1))
        b = system.base
        u = system.u.copy()
        u[system.m.width :: 3] = 0.01
        a = b.contact(u, True)
        lag = b.contact(u, True, lag_capacity=True)
        for k in [0, 2, 3, 4]:
            np.testing.assert_array_equal(a[k], lag[k])
        self.assertGreater(np.linalg.norm((a[1] - lag[1]).data), 0.0)
        self.assertTrue(np.all(abs(a[4]) <= 0.45 * a[3]))
        self.assertTrue(np.all(a[4][a[3] == 0] == 0))

    def test_failed_predictor_keeps_state(self):
        sys = WallSystem(model(4, 1))
        old = sys.u.copy()
        hist = sys.soil.sigma.copy()
        with self.assertRaisesRegex(ValueError, "Reduction out"):
            advance(sys, sys, (old, 1.0), 1.25, 1.4, 10.0)
        np.testing.assert_array_equal(sys.u, old)
        np.testing.assert_array_equal(sys.soil.sigma, hist)


class Equilibrium(unittest.TestCase):
    def test_two_blocks(self):
        # Horizontal interface, total cohesion 4, thrust 2. Prescribed
        # couples put the interslice resultant halfway up the joint.
        a = np.array([0.0, 1.0, 2.0])
        x = np.array([0.5, 1.5])
        one = np.ones(2)
        data = (
            a,
            np.ones(3),
            x,
            one,
            one,
            0 * one,
            10 * one,
            np.array([0.0, 2.0]),
            -10 * x - np.array([0.5, 1.5]),
            0 * one,
            2 * one,
            0 * one,
        )
        for method in ["Spencer", "MP"]:
            r = balance(data, method)
            self.assertEqual(r["status"], "ok")
            self.assertAlmostEqual(r["factor"], 2.0)
            self.assertAlmostEqual(r["lambda"], 0.0)
            self.assertAlmostEqual(r["minInterslice"], 1.0)
            self.assertAlmostEqual(r["thrustExcess"], -0.5)
            self.assertLess(r["residual"], 1e-9)

    def test_geometry(self):
        m = model(8)
        data = slices(m, [(-2, 0), (0, 0.7), (1.3, 0.7), (3, 0)], 48)
        base = (data[2] > 0) & (data[2] < 1.3)
        self.assertTrue(np.all(data[-1][base] == 0.45))
        self.assertTrue(np.all(data[-2][base] == 0))
        self.assertAlmostEqual(data[7].sum(), 9810 * 1.4**2 / 2)
        with self.assertRaises(ValueError):
            slices(m, [(-2, 0), (0, 0.65), (2, 0)], 50)

    def test_tensile_rejection(self):
        m = model(8)
        r = balance(slices(m, [(-3, 0), (0, 1), (1.3, 1), (3, 0)], 96), "MP")
        self.assertNotEqual(r["status"], "ok")
