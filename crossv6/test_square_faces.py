"""Analytic face fixtures and regression cases for contact between grid nodes."""

import unittest

import numpy as np

from crossv6.square_faces import audit, face_map, minimum
from crossv6.square_newton import surface


class FaceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mesh = surface(2, coordinates=True)

    def test_hidden_penetration(self):
        x, z = np.meshgrid([0.0, 0.5, 1.0], [0.0, 0.5, 1.0])
        T, faces = face_map(x.ravel(), z.ravel())
        # Positive at the nine interpolation points, negative inside the face.
        gap = (x - 0.31) ** 2 + (z - 0.64) ** 2 - 0.01
        self.assertGreater(gap.min(), 0)
        low, high = minimum((T @ gap.ravel())[faces])
        self.assertLessEqual(low, -0.01 + 1e-14)
        self.assertGreaterEqual(high, -0.01 - 1e-14)
        self.assertLessEqual(high - low, 1e-9)

    def test_order_and_affine_reproduction(self):
        x, _, z = self.mesh
        ids = np.arange(len(x))[::-1]
        T, faces = face_map(x[ids], z[ids])
        self.assertEqual(faces.shape, (8, 3, 3))
        v = 1 + 3 * x[ids] - 2 * z[ids]
        np.testing.assert_allclose(T @ v, v, atol=1e-13)
        self.assertAlmostEqual(minimum((T @ v)[faces])[0], min(v))

    def test_reject_invalid_geometry(self):
        x, _, z = self.mesh
        with self.assertRaises(ValueError):
            face_map(x[:-1], z[:-1])
        with self.assertRaises(ValueError):
            minimum(np.full((1, 3, 3), np.nan))
        with self.assertRaises(ValueError):
            minimum(np.ones((1, 3, 3)), np.nan)

    def test_rocking_and_control_bounds(self):
        old = audit(self.mesh, controls=False)
        new = audit(self.mesh)
        self.assertLess(old["worst"]["upper_m"], -5e-5)
        self.assertGreater(old["worst"]["nodalMin_m"], -1e-11)
        self.assertGreaterEqual(new["worst"]["lower_m"], -1e-11)
        self.assertLess(abs(new["peakMoment_Nm"] / old["peakMoment_Nm"] - 1), 0.01)

    def test_opening_and_closing_refinement(self):
        r = audit(self.mesh, split=4)
        self.assertTrue(any(e["open"] for e in r["events"]))
        self.assertTrue(any(e["close"] for e in r["events"]))
        for e in r["events"]:
            self.assertLessEqual(
                abs(e["toSlope"] - e["fromSlope"]), 0.006 / 8 / 16 + 1e-14
            )

    def test_energy_refinement(self):
        a, b = (audit(self.mesh, v) for v in (8, 32))
        self.assertLess(abs(b["workDifference_J"]), abs(a["workDifference_J"]))
        self.assertLess(abs(b["workDifference_J"]) / b["dissipation_J"], 0.01)

    def test_reversed_rocking(self):
        right, left = (audit(self.mesh, tilt=s) for s in (0.006, -0.006))
        self.assertAlmostEqual(right["peakMoment_Nm"], -left["peakMoment_Nm"], places=6)
        self.assertAlmostEqual(right["dissipation_J"], left["dissipation_J"], places=7)
