"""Analytical and conservation checks. Never used as submission code."""

import math
import tempfile
import unittest
from pathlib import Path

import columns
import core
import elastic
import flow
import numpy as np
import solve
import waves
from numpy.testing import assert_allclose
from scipy.special import exp1


class Verification(unittest.TestCase):
    def test_consistent_line_assembly(self):
        x = np.array([0.0, 0.3, 0.4, 1.0])
        K, M = core.line(x, 2.0, 3.0)
        assert_allclose(K @ x, [-2, 0, 0, 2], atol=1e-12)
        self.assertAlmostEqual(M.sum(), 3.0)
        with self.assertRaises(ValueError):
            core.line(x[::-1], 2.0)

    def test_unsorted_dirichlet(self):
        K, _ = core.line([0.0, 0.5, 1.0], 1.0)
        assert_allclose(core.solve(K, np.zeros(3), {}, [2, 0], [5.0, 1.0]), [1, 3, 5])
        for malformed in [[1, 1], [-1], [0.3]]:
            with self.assertRaises(ValueError):
                core.solve(K, np.zeros(3), {}, malformed)

    def test_refuse_changed_data(self):
        with tempfile.TemporaryDirectory() as raw:
            path = Path(raw)
            (path / "instruction.md").write_text("modified")
            with self.assertRaises(ValueError):
                solve.evaluate("gravity-column", path, path)
            self.assertFalse((path / "answer.json").exists())

    def test_nonfinite_or_bad_residual(self):
        for left in [np.nan, np.inf, 0.1]:
            with self.assertRaises(ArithmeticError):
                core.check(left, 1.0)

    def test_patch_and_energy(self):
        # Linear field, constant stress, internal node equilibrium, exact energy.
        for d in [2, 3]:
            axes = [np.array([0, 0.3, 1])] * d
            K, M = elastic.stiffness(axes, 20.0, 0.25)
            xyz = np.asarray(np.meshgrid(*axes, indexing="ij"))
            u = xyz.ravel()
            f = K @ u
            assert_allclose(f.reshape(d, -1)[:, len(f) // (2 * d)], 0, atol=1e-12)
            self.assertAlmostEqual(M.sum(), 1.0)
            self.assertAlmostEqual(u @ f, d * (16 + 8 * d))

    def test_gravity(self):
        u, s = columns.statics("gravity-column", 1, {})
        assert_allclose(
            [u, s], [18 * 20**2 / 2 / (10000 * 0.7 / 1.3 / 0.4), 18 * 10 * 0.3 / 0.7]
        )

    def test_winkler(self):
        u, m = columns.statics("winkler-beam-point-load", 2, {})
        alpha = (10000 / 4 / 50000) ** 0.25
        assert_allclose(
            [u, m], [1000 * 500 * alpha / 2 / 10000, 500 / 4 / alpha], rtol=0.003
        )

    def test_static_radial(self):
        u, s = elastic.analyse("lame-thick-cylinder", 1, {})
        self.assertGreater(u, 0)
        self.assertAlmostEqual(s, 100 * (3**2 + 1) / (3**2 - 1), delta=0.01)
        assert_allclose(
            elastic.analyse("kirsch-tunnel-elastic", 2, {}),
            [3 * 2000 - 1000, 3 * 1000 - 2000],
            rtol=0.001,
        )
        (u,) = elastic.analyse("spherical-cavity-elastic", 1, {})
        self.assertAlmostEqual(u, 100 * 1000 / (4 * 20000 / 2.6), delta=0.001)

    def test_boussinesq(self):
        z = np.array([1.0, 2.0])
        reference = 100 * (1 - (1 + 1 / z**2) ** (-1.5))
        assert_allclose(
            elastic.analyse("circular-load-stress", 1, {}), reference, rtol=0.015
        )

    def test_biot_series(self):
        n = np.arange(1, 100, 2)
        T = 1e-9 * 2000 / 9.81 * (365 * 86400) * np.array([0.5, 2, 10]) / 10**2
        exact = 0.5 * (
            1
            - 8
            / np.pi**2
            * np.sum(np.exp(-np.outer(T, (n * np.pi / 2) ** 2)) / n**2, axis=1)
        )
        assert_allclose(
            columns.biot("terzaghi-consolidation", 2, {})[:3], exact, rtol=0.003
        )

    def test_mandel_effect(self):
        p1, p2, s = columns.biot("mandel-consolidation", 2, {})
        self.assertGreater(p1, 100 / 2)
        self.assertTrue(0 < p2 < 50)
        self.assertTrue(0 < s < 100 / 10000)

    def test_drains(self):
        vals = columns.biot("radial-consolidation-ideal-drain", 2, {})
        n = 1.5 / 0.05
        F = n * n / (n * n - 1) * math.log(n) - (3 * n * n - 1) / (4 * n * n)
        times = 86400 * np.array([10.0, 40.0])
        assert_allclose(
            vals,
            0.25 * (1 - np.exp(-8 * 2000e-9 / 9.81 * times / 1.5**2 / F)),
            rtol=0.01,
        )

    def test_seepage_conservation(self):
        for task in ("sheet-pile-seepage", "tunnel-inflow", "dam-free-surface-seepage"):
            trace = {}
            (q,) = flow.analyse(task, 1, trace)
            self.assertGreater(q, 0.0)
            self.assertLess(trace["relativeMassError"], 1e-7)
        self.assertAlmostEqual(q, 1.0e-6 * (8**2 - 2**2) / 20, delta=1.0e-10)

    def test_wells(self):
        times = np.array([3600, 86400])
        q = 0.005
        T = 0.001
        assert_allclose(
            columns.statics("theis-well", 2, {}),
            q / 4 / np.pi / T * exp1(0.0001 * 20**2 / (4 * T * times)),
            rtol=0.004,
        )
        assert_allclose(
            columns.statics("thiem-well", 2, {}),
            q / 2 / np.pi / T * np.log(500 / np.array([0.1, 10.0])),
            rtol=0.001,
        )

    def test_free_shear_vibration(self):
        values = waves.analyse("column-natural-frequencies", 2, {}, None)
        assert_allclose(values, 250 / 120 * np.array([1, 3, 5]), rtol=0.001)

    def test_absorbing_base(self):
        _, peak = waves.analyse("elastic-bedrock-amplification", 1, {}, None)
        self.assertAlmostEqual(peak, 1000 * 2.5 / (200 * 2.0), delta=0.01)

    def test_zero_dilation_failure(self):
        trace = {}
        columns.statics("infinite-slope-seepage", 2, trace)
        self.assertEqual(trace["criticalElement"], trace["elements"] - 1)
        self.assertAlmostEqual(
            trace["baseNormal"], (20 - 9.81) * 3 * np.cos(np.deg2rad(20)) ** 2
        )
        self.assertLess(np.ptp(trace["strengthBracket"]), 1e-10)
