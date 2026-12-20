"""T6 and principal return checks independent of grading."""

import unittest
import numpy as np
from slope import mesh, system, mc, solve, stiffness, equilibrate


class SlopeTests(unittest.TestCase):
    def test_t6_patch(self):
        nodes, cells = mesh(3, 2)
        B, w, F, free = system(nodes, cells, 20.0)
        x, y = nodes.T
        # Quadratic polynomial and engineering shear at the three stations.
        u = np.column_stack([x**2 + 3 * y, x * y])
        p = ((np.eye(3) * 3 + 1) / 6 @ nodes[cells[:, :3]]).reshape(-1, 2)
        exact = -np.stack([2 * p[:, 0], p[:, 0], 3 + p[:, 1]], axis=1)
        np.testing.assert_allclose((B @ u.ravel()).reshape(-1, 3), exact, atol=1e-12)
        area = 100 + 10 * 20 * 2 / 3
        self.assertAlmostEqual(w.sum(), area)
        self.assertAlmostEqual(F.sum(), -20 * area)
        self.assertFalse(free.reshape(-1, 2)[y == 0].any())

    def test_t6_traction(self):
        nodes = np.array([[0, 0], [2, 0], [0, 2], [1, 0], [1, 1], [0, 1.0]])
        B, w, *_ = system(nodes, np.array([[0, 1, 2, 3, 4, 5]]), 0.0)
        stress = np.array([[15, 2], [2, 10.0]])
        internal = B.T @ (w[:, None] * [15, 10, 2]).ravel()
        ref = np.zeros((6, 2))
        for i in range(3):
            j = (i + 1) % 3
            dx, dy = nodes[j] - nodes[i]
            ref[[i, j, i + 3]] -= np.outer([1, 1, 4], stress @ [dy, -dx]) / 6
        np.testing.assert_allclose(internal, ref.ravel(), atol=1e-12)

    def test_mc_principal_faces_and_corners(self):
        phi = np.radians(20)
        trial = np.array(
            [
                [250, 0, 0, 10],
                [200, 180, 0, 5],
                [20, 200, 60, 100],
                [-80, -80, 0, -80],
                [100, 100, 0, 100.0],
            ]
        )
        sig, active, apex = mc(trial, 10, phi)
        np.testing.assert_array_equal(active, [True] * 4 + [False])
        np.testing.assert_array_equal(apex, [False] * 3 + [True, False])
        np.testing.assert_allclose(
            sig[~apex][:, [0, 1, 3]].sum(axis=1), trial[~apex][:, [0, 1, 3]].sum(axis=1)
        )
        for x, y, t, z in sig[active]:
            v = np.linalg.eigvalsh([[x, t, 0], [t, y, 0], [0, 0, z]])
            self.assertAlmostEqual(
                v[-1] - v[0] - (v[-1] + v[0]) * np.sin(phi), 20 * np.cos(phi)
            )
        # Tresca pure shear cap, zero mean.
        state = mc(np.array([[0.0, 0, 50, 0]]), 10, 0.0)[0]
        np.testing.assert_allclose(state, [[0.0, 0, 10, 0]])

    def test_rejection_and_strength_bracket(self):
        nodes, cells = mesh(6, 9)
        B, w, F, free = system(nodes, cells, 20.0)
        old = (np.zeros(sum(free)), np.zeros((len(w), 4)))
        state, info = equilibrate(
            B[:, free],
            w,
            F[free],
            stiffness(1e5, 0.3),
            old,
            10,
            np.radians(20),
            maxit=1,
        )
        self.assertIsNone(state)
        self.assertFalse(info["accepted"])
        self.assertTrue(np.all(old[1] == 0.0))
        trace = {}
        (factor,) = solve(6, 9, trace)
        self.assertAlmostEqual(trace["weight"], trace["verticalReaction"], places=4)
        self.assertEqual(
            factor, max(h["factor"] for h in trace["history"] if h["accepted"])
        )
        self.assertLess(trace["bracket"][1] - factor, 0.01)
        self.assertGreater(trace["incrementalFlexibilityRatio"], 10)
        self.assertTrue(any(not h["accepted"] for h in trace["history"]))


if __name__ == "__main__":
    unittest.main()
