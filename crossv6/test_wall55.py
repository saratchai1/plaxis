import unittest

import numpy as np

from crossv6.steady55 import steady
from crossv6.wall54 import setup
from crossv6.wall55 import WATER, channel


class Study55(unittest.TestCase):
    def test_series_resistance(self):
        _, s = setup(3, 3, 1, 0)
        old = s.s.H
        T = 1e-8
        ids, ds = channel(s, T)
        self.assertAlmostEqual(ds.sum(), 2.7)
        self.assertEqual(len(set(ids)), len(ids))
        p = np.zeros(s.m.n)
        p[ids] = np.r_[0, np.cumsum(ds)] * WATER
        q = (s.s.H - old) @ p
        expected = np.zeros(s.m.n)
        expected[ids[[0, -1]]] = [-T, T]
        np.testing.assert_allclose(q, expected, atol=1.0e-18)
        with self.assertRaises(ValueError):
            channel(s, -T)

    def test_energy(self):
        a = steady(3, 0.0)
        b = steady(3, 1.0e-8)
        self.assertGreater(b["inlet"], a["inlet"])
        self.assertEqual(a["channelFraction"], 0.0)
        self.assertAlmostEqual(
            b["inlet"], 2 * steady(3, 1.0e-8, 0.7)["inlet"], places=16
        )

    def test_mc_spectral_return(self):
        for ratio in (0, 1):
            _, s = setup(3, 3, ratio, 0.0)
            soil = s.soil
            u = soil.u.copy()
            mask = np.linalg.norm(soil.m.x - [0, -0.7], axis=1) < 0.25
            u.reshape(-1, 2)[mask] = np.random.default_rng(55).normal(
                0, 0.002, (mask.sum(), 2)
            )
            a = soil.evaluate(u, True)
            old = soil.pending
            soil.batch_return = True
            b = soil.evaluate(u, True)
            self.assertGreater(np.sum(a[2]), 20)
            for i in (0, 1, 3):
                np.testing.assert_allclose(a[i], b[i], atol=1e-7, rtol=1e-10)
            np.testing.assert_array_equal(a[2], b[2])
            for x, y in zip(old[0].flat, soil.pending[0].flat, strict=True):
                self.assertAlmostEqual(x.gamma, y.gamma, 10)
            np.testing.assert_allclose(old[1], soil.pending[1], atol=1e-12)
            np.testing.assert_allclose(old[2], soil.pending[2], atol=1e-10)
            c = soil.evaluate(u, False)
            np.testing.assert_allclose(a[0], c[0], atol=1e-7)

    def test_controls(self):
        _, s = setup(3, 3, 1, 0.0)
        for kw in ({"window": 0}, {"window": 9}, {"max_iterations": 121}):
            with self.assertRaises(ValueError):
                s.step(0.0, 1.0, 86400.0, **kw)
            self.assertFalse(s.u.any())

    def test_partial_comparison(self):
        from crossv6.study55 import common, sensitivity

        a = {
            "schedule": [211],
            "service": {"crestUx": -1.0},
            "factors": [1.25, 2.5],
            "crestPath": [-2.0, -3.0],
            "final": {"crestUx": -3.0},
        }
        b = dict(a, factors=[1.25, 1.5, 2.5], crestPath=[-2.0, -2.5, -3.0])
        self.assertIsNone(sensitivity(a, b))
        self.assertEqual(common(a, b), {"1.0": 0.0, "1.25": 0.0})
        self.assertIsNone(sensitivity(a, dict(a, final=None)))
        self.assertEqual(common(a, dict(a, schedule=[106, 211])), {})
        self.assertEqual(sensitivity(a, a), 0.0)

    def test_joint_rollback(self):
        import tempfile
        from concurrent.futures import ThreadPoolExecutor
        from pathlib import Path
        from types import SimpleNamespace
        from unittest.mock import patch

        from crossv6 import paired55 as study
        from crossv6.wall53 import model

        seen = []

        def init(k, order, ratio, length):
            return model(k), SimpleNamespace(
                length=length, soil=SimpleNamespace(), factor=1.0
            )

        def trial(s, ref, h, g, dt, f):
            from copy import deepcopy

            v = deepcopy(s)
            if f == 1.125 and s.factor == 1.0 and s.length < 0.0001:
                return None, "test rejection"
            if f == 1.0625:
                seen.append(s.factor)
            v.factor = f
            return v, {
                "factor": f,
                "crestUx": -f,
                "normal": 1.0,
                "frictionUse": 0.0,
                "residual": 0.0,
            }

        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(study, "ROOT", Path(tmp)),
            patch.object(study, "ProcessPoolExecutor", ThreadPoolExecutor),
            patch.object(study, "setup", init),
            patch.object(study, "solve", trial),
        ):
            d = study.paired(6)
            self.assertEqual(seen, [1.0, 1.0])
            self.assertEqual(study.audit_pair(d, 6)["rejected"], 1)
            d["accepted"][-1]["change"] = 2.0
            with self.assertRaises(ValueError):
                study.audit_pair(d, 6)
