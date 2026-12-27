import unittest
from copy import deepcopy

import numpy as np

from crossv6.wall47 import model
from crossv6.wall54 import integrate, setup
from general.flood import WallSystem, weaken
from general.wall_arc import advance, bordered


class Wall54(unittest.TestCase):
    def test_exact_trace(self):
        _, s = setup(5, 3, 1, 0.0)
        b = s.base
        # Independent hydraulic integration agrees with the new mechanical trace.
        p = np.random.default_rng(54).normal(size=s.m.n)
        np.testing.assert_allclose(
            b.U.T @ p, b.N.T @ (b.wt * (b.trace @ p[b.nodes])), atol=1e-13
        )
        self.assertAlmostEqual(b.wt.sum(), 2.7)
        self.assertAlmostEqual(b.abscissa @ b.wt[: b.count], 1.3**2 / 2)
        self.assertAlmostEqual((b.abscissa**4) @ b.wt[: b.count], 1.3**5 / 5)
        with self.assertRaises(ValueError):
            integrate(b, 1)

    def test_rigid_motion(self):
        for order in [2, 3, 4]:
            _, s = setup(3, order, 1, 0.0)
            b = s.base
            a = 0.02
            x, y = s.m.x.T
            s.u[: s.m.width : 2] = 0.01 - a * (y + 0.7)
            s.u[1 : s.m.width : 2] = 0.04 + a * x
            s.u[s.m.width :: 3] = 0.01
            s.u[s.m.width + 1 :: 3] = 0.04 + a * np.arange(b.b + 1) * b.length
            s.u[s.m.width + 2 :: 3] = a
            np.testing.assert_allclose(b.N @ s.u, 0, atol=1.0e-13)
            np.testing.assert_allclose(b.T @ s.u, 0, atol=1.0e-13)

    def test_screen(self):
        for ratio in [0, 1]:
            _, s = setup(3, 3, ratio, 0)
            law = s.soil.laws[0]
            for de in np.random.default_rng(68).normal(0, 0.04, (32, 6)):
                law.screen = False
                old = law.update(
                    np.array([10000.0, 20000.0, 10000.0, 0.0, 0.0, 0.0]), de
                )
                law.screen = True
                new = law.update(
                    np.array([10000.0, 20000.0, 10000.0, 0.0, 0.0, 0.0]), de
                )
                self.assertEqual(old[1], new[1])
                for i in (0, 2, 3, 4):
                    np.testing.assert_array_equal(old[i], new[i])

    def test_arc(self):
        s = WallSystem(model(4, 1), relative_beam=True)
        s.step(0.1, 1.0, 86400.0)
        t = deepcopy(s)
        weaken(t, s, 1.1)
        t.step(0.1, 1.0, 0.0, 1.1)
        trial, info = advance(s, t, (s.u, 1.0), 1.1, 0.1, 0.05, relative=True)
        self.assertLess(info["residuals"][-1], 1.0e-8)
        np.testing.assert_array_equal(trial.p, s.p)
        a = deepcopy(t)
        weaken(a, s, info["factor"])
        a.step(0.1, 1.0, 0.0, info["factor"])
        np.testing.assert_allclose(a.u, trial.u, atol=1.0e-9)

    def test_correct_bordered_step(self):
        from unittest.mock import patch

        from scipy.sparse import eye
        from scipy.sparse.linalg import splu

        calls = []

        def biased(A):
            lu = splu(A)

            class Trial:
                def solve(self, rhs):
                    calls.append(1)
                    x = lu.solve(rhs)
                    if len(calls) == 1:
                        x[0] += 0.001
                    return x

            return Trial()

        with patch("general.wall_arc.splu", biased):
            x = bordered(
                eye(2), np.zeros(2), np.zeros(2), 1.0, np.ones(2), 1.0, refine=True
            )
            np.testing.assert_allclose(x, -1.0)
            self.assertEqual(len(calls), 2)
