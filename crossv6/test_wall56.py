import unittest

import numpy as np

from crossv6.wall56 import Wall
from general.updated import rotate


class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.w = Wall(1)

    def spin(self):
        w = self.w
        x = w.s.m.x + [0, w.s.base.w["depth"]]
        a = 0.73
        R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
        return np.r_[(x @ R.T - x + [0.2, -0.12]).ravel(), 0.2, -0.12, a], R

    def test_spin(self):
        u, R = self.spin()
        w = self.w
        _, _, state, (_, N, T, _), q = w.evaluate(u, w.s.p, 1.0, False)
        np.testing.assert_allclose(q, 1, atol=1e-10)
        np.testing.assert_allclose(N, w.s.base.initial, atol=1e-5)
        np.testing.assert_allclose(T, 0, atol=1e-5)
        for a, b in zip(state[0], w.s.soil.sigma, strict=True):
            np.testing.assert_allclose(a, rotate(b, R[None]), atol=1e-4)

    def test_open_reverse(self):
        w = self.w
        u = w.u.copy()
        c = type(w.contact)(w.s.base)
        k = c.b.count
        u[-3] = 0.01

        def load():
            _, _, (c.slip, n, t, g) = c.evaluate(u, w.s.p, 1.0, False)
            return n[:k], t[:k], g[:k]

        n, t, _ = load()
        np.testing.assert_allclose(t, 0.3 * n)
        u[-2] = 0.02
        n, t, g = load()
        self.assertTrue(np.all(g > 0) and not np.any(n) and not np.any(t))
        u[-2] = 0
        np.testing.assert_allclose(load()[1], 0, atol=1e-7)
        u[-3] = 0
        n, t, _ = load()
        np.testing.assert_allclose(t, -0.3 * n)

    def test_inversion(self):
        w = self.w
        with self.assertRaisesRegex(ValueError, "Mesh quality"):
            w.body.evaluate((-2 * w.s.m.x * [1, 0]).ravel(), w.s.p, False)
        np.testing.assert_array_equal(w.body.x, w.s.m.x)

    def test_tangents(self):
        u, _ = self.spin()
        w = self.w
        p = w.s.p + 3800
        d = np.random.default_rng(4).normal(size=u.shape)
        u[-3:] += [0.002, -0.0001, 0.0002]
        for fn in [
            lambda x, k: w.contact.evaluate(x, p, 1.0, k),
            lambda x, k: w.body.evaluate(x[:-3], p, k),
        ]:
            K = fn(u, True)[1]
            h = 1e-9
            diff = (fn(u + h * d, False)[0] - fn(u - h * d, False)[0]) / (2 * h)
            v = K @ d[: K.shape[1]]
            self.assertLess(np.linalg.norm(diff - v) / np.linalg.norm(v), 2e-5)

    def test_reference_pressure_work(self):
        w = self.w
        b = w.s.base
        p = 3000 + 20 * w.s.m.x[:, 0]
        a = w.evaluate(w.u, p, 1, False)[0] - w.initial
        y = -w.s.Q.T @ p
        np.testing.assert_allclose(
            a, np.r_[y[: -b.size], w.map.T @ y[-b.size :]], atol=1e-7
        )

    def test_mesh_reload(self):
        w = Wall(1)
        x = w.s.m.x
        u = (x * [-0.000001, 0]).ravel()
        _, _, state, q = w.body.evaluate(u, w.s.p, False)
        self.assertAlmostEqual(q[0], 0.999999)
        w.body.accept(u, state)
        np.testing.assert_allclose(w.body.x, x + u.reshape(-1, 2))
        np.testing.assert_allclose(
            w.body.points[0][-1] / w.s.m.ne, w.body.points[2][-1] / w.s.m.ne
        )
        _, _, trial, _ = w.body.evaluate(u, w.s.p, False)
        np.testing.assert_allclose(trial[0], state[0], atol=1e-7)

    def test_independent_assembly(self):
        from crossv6.current56 import assemble

        w = Wall(1)
        b = w.s.base
        p = 1500 + w.s.m.x[:, 1] * 2
        u = w.u.copy()
        u[-3:] = [0.002, 0.0001, -0.0003]
        u[:-3] = (-w.s.m.x * 1e-6).ravel()
        r, _, state, (_, N, T, _), _ = w.evaluate(u, p, 1, False)
        A, rhs, g, n = assemble(w, u, p)
        y = np.r_[state[0][:, :, [0, 1, 3]].ravel(), N[N > 0], T[N > 0], 0.0]
        load = b.load(1.4, 1.0)
        reference = r - w.initial - np.r_[load[: -b.size], w.map.T @ load[-b.size :]]
        self.assertEqual(n, np.count_nonzero(N))
        np.testing.assert_allclose(A @ y + g - rhs, reference[w.free], atol=1e-6)

    def test_rollback(self):
        from unittest.mock import patch

        w = Wall(1)
        sf = w.s.soil.laws[0].sf
        with (
            patch.object(w, "_solve", side_effect=ValueError("rejected")),
            self.assertRaisesRegex(ValueError, "rejected"),
        ):
            w.step(w.s.p, 1.4, 1.0, 2.0)
        self.assertAlmostEqual(w.s.soil.laws[0].sf, sf)
        self.assertEqual(w.factor, 1.0)
        with self.assertRaisesRegex(ValueError, "Invalid pressure"):
            w.step(w.s.p[:-1], 1.4, 1.0, 1.0)
