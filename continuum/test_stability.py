"""Independent checks of the triangular reduction and finite wave-pulse models."""

import unittest
import numpy as np
from continuum.stability import mc, mesh, system
from general import solve


def bank():
    return dict(
        units="SI",
        analysis="slope",
        geometry=dict(height=5, run=10, crest=20, divisions=6, crestDivisions=12),
        material=dict(unitWeight=2e4, E=5e7, nu=0.3, c=5000, phi=20, psi=0),
        search=dict(
            step=0.1, resolution=0.0063, iterations=60, maximum=2, gravitySteps=2
        ),
    )


def halfspace():
    return dict(
        units="SI",
        analysis="rayleigh",
        geometry=dict(width=88, depth=80, nx=110, nz=100),
        material=dict(rho=1880, Vs=160, nu=0.27),
        pulse=dict(frequency=10, delay=0.12, amplitude=200),
        receivers=[16.0, 32.0],
        duration=0.4,
        steps=340,
    )


class StabilityChecks(unittest.TestCase):
    def test_affine_t6(self):
        x, cells = mesh(4, 5, 7, 9, 21)
        B, w, F, free = system(x, cells, 18361)
        u = np.c_[
            0.003 * x[:, 0] + 0.0002 * x[:, 1], -0.001 * x[:, 1] + 0.001 * x[:, 0]
        ]
        strain = (B @ u.ravel()).reshape(-1, 3)
        np.testing.assert_allclose(
            strain, np.tile([-0.003, 0.001, -0.0012], (len(w), 1)), atol=1e-14
        )
        self.assertAlmostEqual(w.sum(), 7 * (21 + 4.5), 11)
        self.assertAlmostEqual(F.sum(), -18361 * 7 * 25.5, 7)
        self.assertFalse(free.reshape(-1, 2)[x[:, 1] == 0].any())

    def test_zero_dilation_return(self):
        seed = np.random.default_rng(12)
        trial = seed.normal(0, 2e4, (1000, 4))
        angle = 0.5
        corrected, active, cap = mc(trial, 1e4, angle)
        stress = corrected[:, [0, 1, 3]]
        normal = np.array([np.diag(row) for row in stress])
        normal[:, 0, 1] = normal[:, 1, 0] = corrected[:, 2]
        principal = np.linalg.eigvalsh(normal)
        hi = principal[:, 2]
        lo = principal[:, 0]
        f = hi - lo - (hi + lo) * np.sin(angle) - 2e4 * np.cos(angle)
        self.assertLess(f.max(), 1e-7)
        self.assertTrue(np.any(cap) and np.any(active & ~cap))
        np.testing.assert_allclose(f[active], 0, atol=1e-7)
        np.testing.assert_allclose(
            (trial - corrected)[~cap][:, [0, 1, 3]].sum(1), 0, atol=1e-7
        )

    def test_equilibrated_bank(self):
        result = solve(bank())
        lower, upper = result["bracket"]
        self.assertAlmostEqual(result["weight"], 2.5e6, 7)
        self.assertAlmostEqual(result["verticalReaction"] / result["weight"], 1, 6)
        self.assertLess(result["relativeResidual"], 1e-6)
        self.assertTrue(0 < upper - lower <= 0.0063)
        self.assertGreater(result["incrementalFlexibilityRatio"], 10)
        for value, expected in [(lower, True), (upper, False)]:
            reports = [s for s in result["history"] if s["factor"] == value]
            self.assertEqual(reports[-1]["accepted"], expected)

    def test_unresolved_bracket(self):
        m = bank()
        m["search"]["maximum"] = 1.1
        with self.assertRaisesRegex(ArithmeticError, "No resolved"):
            solve(m)
        m["material"]["psi"] = 5
        with self.assertRaises(ValueError):
            solve(m)

    def test_rayleigh_root(self):
        # Solve the Rayleigh cubic for x=(V_R/V_s)^2, independent of time-domain FEM.
        m = halfspace()
        nu = m["material"]["nu"]
        z = (1 - 2 * nu) / (2 * (1 - nu))
        physical = [
            x.real
            for x in np.roots([1, -8, 24 - 16 * z, -16 * (1 - z)])
            if x.imag == 0 and 0 < x.real < 1
        ]
        self.assertEqual(len(physical), 1)
        reference = m["material"]["Vs"] * np.sqrt(physical[0])
        result = solve(m)
        self.assertLess(abs(result["velocity"] / reference - 1), 0.03)
        self.assertLess(result["relativeResidual"], 1e-6)
        self.assertEqual(len(result["surfaceDisplacement"]), m["steps"] + 1)

    def test_pulse_checks(self):
        for fields in [
            dict(duration=0.51, steps=500),
            dict(steps=40),
            dict(receivers=[16.1, 32]),
            dict(geometry=dict(width=200, depth=200, nx=1000, nz=1000)),
            dict(units="kPa"),
        ]:
            with self.subTest(fields=fields):
                with self.assertRaises(ValueError):
                    solve({**halfspace(), **fields})
