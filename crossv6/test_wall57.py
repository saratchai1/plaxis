import unittest

import numpy as np

from crossv6.coupled57 import Coupled
from crossv6.wall55 import channel
from general.rotating import Contact


class TestCoupling(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.w = Coupled(1, 1e-8)

    def test_reference(self):
        w = self.w
        b = w.s.base
        v, Q = w.volume(w.u, True)
        np.testing.assert_allclose(v, 0)
        np.testing.assert_allclose(
            (Q[:, :-3] - w.s.Q[:, : -b.size]).data, 0, atol=1e-12
        )
        np.testing.assert_allclose(
            Q[:, -3:].toarray(), w.s.Q[:, -b.size :] @ w.map, atol=1e-12
        )
        channel(w.ref, w.T)
        np.testing.assert_allclose((w.conductivity() - w.ref.s.H).data, 0, atol=1e-16)

    def test_work_and_volume(self):
        w = self.w
        z = np.random.default_rng(903)
        u = z.normal(size=len(w.u)) * 1e-5
        u[-1] = 0.03
        _v, Q = w.volume(u, True)
        d = z.normal(size=len(u))
        h = 1e-7
        diff = (w.volume(u + h * d, False)[0] - w.volume(u - h * d, False)[0]) / (2 * h)
        np.testing.assert_allclose(diff, Q @ d, atol=2e-8)
        p = z.normal(size=len(w.p)) * 1e4
        force = w.evaluate(u, p, 1.0, False)[0] - w.evaluate(u, w.p, 1.0, False)[0]
        np.testing.assert_allclose(force, -Q.T @ p, atol=1e-7)

    def test_rotation(self):
        w = self.w
        a = 0.41
        x = w.s.m.x + [0, w.s.base.w["depth"]]
        R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
        u = np.r_[(x @ R.T - x).ravel(), 0.0, 0.0, a]
        np.testing.assert_allclose(w.volume(u, False)[0], 0, atol=1e-11)
        np.testing.assert_array_equal(
            w.contact.projection(u)[1], w.contact.projection(w.u)[1]
        )

    def test_master(self):
        w = self.w
        b = w.s.base
        u = w.u.copy()
        u[-3] = -2 * b.length
        _x, ids = w.contact.projection(u)
        _, _, (slip, n, t, _) = w.contact.evaluate(u, w.p, 1.0, False)
        self.assertEqual(sum(ids < 0), 6)
        self.assertEqual(ids[0], 2)
        for v in (n, t):
            np.testing.assert_array_equal(v[: b.count][ids < 0], 0)
        np.testing.assert_allclose(slip[: b.count][ids < 0], u[-3])
        self.assertGreater(
            Contact(b).evaluate(u, w.p, 1.0, False)[2][1][b.count - 1], 0
        )

    def test_edge_tangent(self):
        w = self.w
        b = w.s.base
        u = w.u.copy()
        u[-3] = b.abscissa[0] - 0.05 * b.length
        u[-2] = -0.0003
        d = np.zeros_like(u)
        d[-3] = 1
        h = 1e-8

        def trial(x):
            return w.contact.evaluate(x, w.p, 1.0, True)

        approx = (trial(u + h * d)[0] - trial(u - h * d)[0]) / (2 * h)
        np.testing.assert_allclose(approx, trial(u)[1] @ d, rtol=1e-5, atol=1e-3)

    def test_feedback(self):
        w = Coupled(1, 1e-8)
        H = w.conductivity()
        r = w.service(86400 * 30, 0.0, 1 / 3)
        K = w.conductivity()
        self.assertGreater(abs(K - H).max(), 0.0)
        self.assertGreater(np.max(abs(w.p)), 0.0)
        self.assertLess(abs(r["balance"]), 1e-7)
        np.testing.assert_allclose(K @ np.ones(len(w.p)), 0.0, atol=1e-16)
        np.testing.assert_allclose((K - K.T).data, 0.0, atol=1e-16)
        old = w.u.copy()
        with self.assertRaises(ValueError):
            w.service(-1.0, 0.0, 1.0)
        np.testing.assert_array_equal(old, w.u)

    def test_certificate(self):
        from crossv6.study57 import certificate

        trial = {
            "factor": 6.717,
            "slackPa": 0.04,
            "dualPa": 0.03,
            "residual": 1.0e-9,
            "dualResidual": 1.0e-8,
            "feasible": None,
        }
        certificate(trial)
        with self.assertRaises(ValueError):
            certificate({**trial, "feasible": False})
        with self.assertRaises(ValueError):
            certificate({**trial, "dualResidual": 1e-4})
        with self.assertRaises(ValueError):
            certificate({"rejected": "Unresolved", "feasible": True})
