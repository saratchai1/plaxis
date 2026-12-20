"""Analytical checks outside solver and image. No benchmark key access."""

import unittest
from math import log, exp, radians, sin, cos
import numpy as np
from plastic import analyse, radial_mesh, sample_element


class PlasticTests(unittest.TestCase):
    def solve(self, task, level=1):
        trace = {}
        value = analyse(task, level, trace)
        self.assertLess(trace["relativeResidual"], 1e-7)
        return value

    def test_patch(self):
        B, A, area = sample_element(0.02, 0.03)
        np.testing.assert_allclose(B @ [0.02, 0.06], [1, 2, 2])
        np.testing.assert_allclose(A @ [1, 2, 2], area * [1, 2])
        for dim in [2, 3]:
            x = np.geomspace(0.01, 20, 35)
            D, w = radial_mesh(x, dim)
            np.testing.assert_allclose(D @ x, np.repeat([1, 1, dim == 3], len(w)))
            self.assertAlmostEqual(sum(w), (x[-1] ** dim - x[0] ** dim) / dim)
        with self.assertRaises(ValueError):
            radial_mesh(x[::-1], 2)

    def test_thick_shell(self):
        # Lamé elastic first yield, then fully plastic radial equilibrium.
        elastic_limit = 50 * (1 - (1 / 2) ** 2)
        for name, m in [("cylinder", 1), ("sphere", 2)]:
            coarse = self.solve(f"thick-{name}-tresca")
            fine = self.solve(f"thick-{name}-tresca", 2)
            if m == 1:
                self.assertLess(abs(fine[0] - elastic_limit), 0.06)
            ref = 2 * m * 50 * log(2)
            self.assertLess(abs(fine[-1] - ref), 0.001)
            self.assertLess(abs(fine[-1] - ref), abs(coarse[-1] - ref))

    def test_tunnel(self):
        # Radial equilibrium joined to elastic infinite medium.
        rp, u = self.solve("tunnel-undrained-tresca")
        r = 3 * exp(((250 - 100) / 60 - 1) / 2)
        self.assertLess(abs(rp / r - 1), 0.005)
        self.assertLess(abs(u / (1000 * r * r * 60 / (2 * 6000 * 3)) - 1), 0.02)
        rp, u = self.solve("tunnel-mohr-coulomb")
        s = sin(radians(25))
        shift = 150 * cos(radians(25)) / s
        r = 3 * ((2000 + shift) * (1 - s) / (100 + shift)) ** ((1 - s) / (2 * s))
        self.assertLess(abs(rp / r - 1), 0.005)
        self.assertGreater(u, 0)

    def test_expansion(self):
        # Independent high-rigidity cavity limit (small elastic strain approximation).
        for shape, d in [("cylindrical", 2), ("spherical", 3)]:
            (value,) = self.solve(shape + "-cavity-expansion")
            ref = 200 + 2 * (d - 1) / d * 50 * (1 + log(5000 / 50))
            self.assertLess(abs(value / ref - 1), 0.003)

    def test_element_tests(self):
        # Triaxial compression line intercept and MCC critical-state invariants.
        (q,) = self.solve("triaxial-mohr-coulomb")
        phi = radians(30)
        self.assertAlmostEqual(q, 2 * (100 * sin(phi) + 10 * cos(phi)) / (1 - sin(phi)))
        q, ev = self.solve("triaxial-mcc-drained")
        p = 200 / (1 - 1 / 3)
        self.assertLess(abs(q / p - 1), 2e-5)
        self.assertLess(abs(ev - 0.02 * log(p / 200) - 0.08 * log(2 * p / 200)), 2e-6)
        q, u = self.solve("triaxial-mcc-undrained")
        p = 200 * 2 ** (-0.08 / 0.1)
        self.assertLess(abs(q / p - 1), 1e-5)
        self.assertLess(abs(u - (200 + q / 3 - p)), 0.002)
        (h,) = self.solve("oedometer-soft-soil")
        self.assertLess(abs(h - 20 * 0.1 * log(2)), 0.0001)


if __name__ == "__main__":
    unittest.main()
