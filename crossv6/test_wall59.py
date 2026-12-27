import unittest

import numpy as np

from crossv6.arc58 import advance, point
from crossv6.drive59 import integrate, verify
from crossv6.follower59 import Following, resultant


class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.w = Following(1, 0.0)
        cls.b = cls.w.s.base

    def test_reference_resultant(self):
        for h in [0.0, 0.4, 1.4]:
            r = self.w.map.T @ self.b.load(h, 0.5)[-self.b.size :]
            np.testing.assert_allclose(
                resultant(self.b, np.zeros(3), h, 0.5), r, atol=1e-8
            )

    def test_load_work(self):
        for a in [-0.22, 0.0, 0.13, 0.26]:
            for h in [0.0, 0.08, 1.4]:
                q = np.array([-0.02, 0.01, a])
                np.testing.assert_allclose(
                    integrate(self.b, q, h, 0.8),
                    resultant(self.b, q, h, 0.8),
                    atol=1e-8,
                )
        with self.assertRaisesRegex(ValueError, "overtops"):
            resultant(self.b, [0, -0.45, 0.15], 1.4, 1.0)
        self.assertEqual(resultant(self.b, [0.0, 0.0, 0.16], 0.0, 1.0)[0], 0.0)

    def test_load_tangent(self):
        w = Following(1, 1e-8)
        w.gravity, w.head = 1.0, 1.4
        u = w.u.copy()
        u[-3:] = [-0.011, -0.005, 0.031]
        d = np.zeros_like(u)
        d[-3:] = [0.02, 0.01, 0.05]
        _, K, *_ = w.evaluate(u, w.p, 1.0, True)
        h = 1e-7
        a = w.evaluate(u + h * d, w.p, 1.0, False)[0]
        b = w.evaluate(u - h * d, w.p, 1.0, False)[0]
        self.assertLess(
            np.linalg.norm((a - b) / (2 * h) - K @ d) / np.linalg.norm(K @ d), 2e-6
        )

    def test_corrector(self):
        w = Following(1, 0.0)
        w.service(120 * 86400, 1.4, 1.0)
        prev = w.u.copy(), 1.0
        w.step(w.p, 1.4, 1.0, 1.125)
        before = point(w, w.u, w.factor)
        r, _ = advance(
            w, prev, 0.001, committed_start=True, nonmonotone=True, displacement=True
        )
        self.assertAlmostEqual(point(w, w.u, w.factor)[0] - before[0], 0.001)
        self.assertLessEqual(r["errors"][-1], 1e-8)
        self.assertLess(verify(w)["freeError"], 1.0e-3)

    def test_adaptation(self):
        from crossv6.adapt59 import allowable

        state = {"minScaled": 0.17}
        trial = {
            "minScaled": 0.19,
            "crestPct": 0.05,
            "factorPct": 0.45,
            "normalPct": 0.3,
            "pressurePct": 0.1,
            "freeError": 1e-6,
        }
        self.assertTrue(allowable(state, trial))
        for key, value in [
            ("minScaled", 0.16),
            ("crestPct", 1.0),
            ("factorPct", 1.0),
            ("normalPct", 2.0),
            ("pressurePct", 5.0),
            ("freeError", 1e-3),
        ]:
            self.assertFalse(allowable(state, {**trial, key: value}))

    def test_missing_stations(self):
        from crossv6.study59 import matched

        data = matched(
            {
                "sweepL5T0C": {"points": {"270": 3.63, "300": 3.7}},
                "sweepL6T0C": {"points": {"270": 3.6}},
            },
            0.0,
        )
        self.assertIsNone(data["L6-half"]["maxPct"])
        self.assertFalse(data["L5-L6"]["complete"])
        self.assertAlmostEqual(data["L5-L6"]["maxPct"], 100 * 0.03 / 3.6)

    def test_stabilization_rhs(self):
        from unittest.mock import patch

        w = Following(1, 0.0)
        w.service(120 * 86400, 1.4, 1.0)
        with patch("crossv6.drive59.checked", return_value={}) as call:
            out = verify(w, static=True, fractions=True)
        self.assertIn("jump75", out)
        _, full, zero, *parts = [c.args for c in call.call_args_list]
        for i, args in enumerate(parts, 1):
            self.assertEqual(args[-1], 6.717)
            np.testing.assert_allclose(
                args[3], zero[3] + (full[3] - zero[3]) * i / 4, atol=1e-9
            )
