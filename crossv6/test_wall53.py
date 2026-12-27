"""Numerical controls for the offline wall study."""

import unittest

import numpy as np

from crossv6.wall53 import SPAN, WallSystem, model, penalty, run


class Wall53(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sys = WallSystem(model(3), relative_beam=True, nested=True)

    def test_affine_patch(self):
        m = self.sys.m
        J = penalty(self.sys, SPAN)
        v = (m.x @ np.array([[0.002, 0.003], [-0.005, 0.001]]) + 0.01).ravel()
        np.testing.assert_allclose(J @ v, 0, atol=1e-7)
        u = np.random.default_rng(51).normal(size=m.width)
        self.assertGreater(u @ (J @ u), 0.0)
        np.testing.assert_allclose(J @ u, J.T @ u, atol=1e-6)
        np.testing.assert_allclose(J @ u, 4 * (penalty(self.sys, SPAN / 2) @ u))

    def test_jump_exact(self):
        m = self.sys.m
        J = penalty(self.sys, SPAN)
        x = m.x[:, 0]
        v = np.zeros(m.width)
        v[::2] = np.maximum(x - 0.65, 0.0)
        # Unit derivative jump down the centre under the footing.
        G = 4e6 / (2 * 1.3)
        self.assertAlmostEqual(
            v @ (J @ v), G * SPAN * (4 - 0.7), delta=1e-7 * G * SPAN * (4 - 0.7)
        )

    def test_scalar_reference(self):
        soil = self.sys.soil
        u = np.zeros(soil.m.width)
        u[::2] = soil.m.x[:, 0] * 1e-6
        i = np.argmin(np.linalg.norm(soil.m.x - [0.0, -0.7], axis=1))
        u[2 * i] += 0.002
        try:
            soil.batch = False
            ref = soil.evaluate(u, True)
            old = soil.pending
            self.assertTrue(ref[2].any())
            soil.batch = True
            got = soil.evaluate(u, True)
            for i in (0, 1, 3):
                np.testing.assert_allclose(ref[i], got[i], rtol=1e-10, atol=1e-7)
            np.testing.assert_array_equal(ref[2], got[2])
            np.testing.assert_array_equal(old[0], soil.pending[0])
            np.testing.assert_allclose(old[1], soil.pending[1], atol=1e-13)
            np.testing.assert_allclose(old[2], soil.pending[2], atol=1e-10)
        finally:
            soil.batch = False

    def test_invalid_controls(self):
        for x in (-1.0, 0.0, np.inf, np.nan):
            with self.assertRaises(ValueError):
                penalty(self.sys, x)
        with self.assertRaises(ValueError):
            run("invalid", 3, step=0)
