import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from crossv6.arc58 import Corner, Coupled, advance, point
from crossv6.check58 import equations
from crossv6.path58 import plastic, restore, save_state
from general.updated import rotate


def system():
    w = Coupled(1, 0.0)
    w.contact = Corner(w.s.base)
    w.initial = w.evaluate(w.u, w.p, 1.0, False)[0]
    return w


class Tests(unittest.TestCase):
    def test_switch(self):
        w = system()
        c = w.contact
        x, y = c.x.T.copy()
        i = 0
        x[i], y[i] = 0.0001, 0.004
        fx, fy, state = c.tractions(x, y, 0.3)
        self.assertGreater(fx[i], 0)
        self.assertEqual(state[-1][i], 0.0)
        self.assertLessEqual(abs(fy[i]), 0.3 * fx[i])
        x[i] = -0.01
        fx, fy, state = c.tractions(x, y, 0.3)
        self.assertEqual(fx[i], 0.0)
        self.assertEqual(fy[i], 0.0)
        c.slip = state[0]
        x[i] = 0.0001
        self.assertAlmostEqual(c.tractions(x, y, 0.3)[1][i], 0.0)
        x[i] = c.b.w["width"] - 0.0001
        self.assertLess(c.tractions(x, y, 0.3)[0][i], 0.0)

    def test_fillet(self):
        w = system()
        c = w.contact
        u = w.u.copy()
        u[-3:] = [c.x[0, 0] - 0.00035, -0.00025, 0.00008]
        d = np.random.default_rng(21).normal(size=len(u))
        h = 1.0e-9
        self.assertGreater(c.diagnostics(u)["fillet"], 0)

        def evaluate(y):
            return c.evaluate(y, w.p + 725.0, 1.0, True)

        diff = (evaluate(u + h * d)[0] - evaluate(u - h * d)[0]) / (2 * h)
        self.assertLess(
            np.linalg.norm(diff - evaluate(u)[1] @ d) / np.linalg.norm(diff), 1.0e-5
        )

    def test_objective_plastic(self):
        w = system()
        a = 0.4
        R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
        s = w.s.soil
        s.ep[:, :, 0] = 0.03
        ep = np.array([rotate(row, R[None], True) for row in s.ep])
        x = w.s.m.x
        u = np.r_[(x @ R.T - x).ravel(), 0.0, 0.0, a]
        self.assertLess(plastic(w, u, ep).max(), 1.0e-12)
        ep[:, :, 3] += 0.005
        np.testing.assert_allclose(plastic(w, u, ep), 0.005)

    def test_arc_and_restart(self):
        w = system()
        w.service(120 * 86400, 1.4, 1.0)
        previous = w.u.copy(), 1.0
        w.step(w.p, 1.4, 1.0, 1.125)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "state.npz"
            save_state(w, path, previous[0])
            fresh = system()
            old = restore(fresh, path)
            np.testing.assert_array_equal(old, previous[0])
            self.assertLess(equations(fresh)[-1], 1e-3)
            a = point(w, *previous)
            b = point(w, w.u, w.factor)
            alternative = system()
            restore(alternative, path)
            retry, _ = advance(alternative, previous, 0.04, committed_start=True)
            row, gamma = advance(fresh, previous, 0.04)
            self.assertAlmostEqual(retry["factor"], row["factor"], places=7)
            np.testing.assert_allclose(fresh.u, alternative.u, atol=2e-8)
            self.assertGreater(gamma.max(), 0)
            self.assertLess(row["residual"], 1e-8)
            self.assertAlmostEqual(
                (point(fresh, fresh.u, fresh.factor) - b)
                @ (b - a)
                / np.linalg.norm(b - a),
                0.04,
            )
            w.step(w.p, 1.4, 1.0, row["factor"])
            np.testing.assert_allclose(w.u, fresh.u, atol=2e-8)
            self.assertLess(equations(fresh)[-1], 1e-3)

    def test_rejected_corrector(self):
        w = system()
        prev = w.u.copy(), 0.9
        sf = w.s.soil.laws[0].sf
        with (
            patch.object(w, "evaluate", side_effect=ValueError("stop")),
            self.assertRaisesRegex(ValueError, "stop"),
        ):
            advance(w, prev, 0.03)
        self.assertAlmostEqual(w.s.soil.laws[0].sf, sf)
        self.assertFalse(w.u.any())

    def test_regrid_limits(self):
        from crossv6.adapt58 import select

        self.assertTrue(select(0.16, 0.19, 0.1, 0.5, 2))
        for vals in (
            (0.22, 0.3, 0.1, 0.5, 2),
            (0.16, 0.15, 0.1, 0.5, 2),
            (0.16, 0.19, 1, 0.5, 2),
            (0.16, 0.19, 0.1, 2, 2),
            (0.16, 0.19, 0.1, 0.5, 5),
        ):
            self.assertFalse(select(*vals))
        with self.assertRaises(ValueError):
            select(0.16, 0.19, np.nan, 0.5, 2)

    def test_static_uses_unreduced_strength(self):
        from crossv6.check58 import check
        from general.flood import weaken

        w = system()
        w.factor = 4.0
        weaken(w.s, w.ref, w.factor)
        self.assertNotEqual(w.s.soil.laws[0].sf, w.ref.soil.laws[0].sf)
        with (
            patch("crossv6.check58.load", return_value=w),
            patch("crossv6.check58.equations", return_value=(None, 1.0, 0.0, 10, 0.0)),
            patch("crossv6.check58.checked") as call,
        ):
            check("case", None)
            self.assertEqual(call.call_count, 3)
            for c in call.call_args_list:
                self.assertIs(c.args[1], w.ref)
