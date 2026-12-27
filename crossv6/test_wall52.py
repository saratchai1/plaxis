import itertools
import unittest
from unittest.mock import patch

import numpy as np

from crossv6.wall47 import model
from crossv6.wall50 import case
from crossv6.wall52 import audit, refine_patch, rocking_check
from general.flood import WallSystem
from general.poro import WATER
from general.system import Reduced
from general.wall_rocking import path_screen, support


class Wall(unittest.TestCase):
    def test_direction(self):
        a = WallSystem(model(4, 1))
        b = WallSystem(model(4, 1))
        a.step(0.0, 0.2, 86400)

        def solve(*args):
            if not getattr(solve, "failed", False):
                solve.failed = True
                raise ValueError("Nonpositive diagonal")
            return Reduced(*args)

        with patch("general.flood.Reduced", side_effect=solve):
            r = b.step(0.0, 0.2, 86400, robust=True)
        self.assertEqual(r["searchRetries"][0]["reason"], "Nonpositive diagonal")
        self.assertLessEqual(r["iterations"][-1], 1e-8)
        np.testing.assert_allclose(a.u, b.u, atol=1e-9)
        np.testing.assert_allclose(a.p, b.p, atol=1e-3)

    def test_stagnation_rollback(self):
        a = WallSystem(model(4, 1))

        class TinyStep(Reduced):
            def solve(self, f):
                step, residual = super().solve(f)
                return 1e-5 * step, residual

        with (
            patch("general.flood.Reduced", TinyStep),
            self.assertRaisesRegex(ValueError, "stagnation"),
        ):
            a.step(0.0, 0.1, 86400, robust=True)
        self.assertFalse(a.u.any() or a.p.any() or a.base.slip.any())

    def test_unresolved(self):
        a = WallSystem(model(4, 1))
        with (
            patch(
                "general.flood.Reduced", side_effect=ValueError("Nonpositive diagonal")
            ),
            self.assertRaisesRegex(ValueError, "line search"),
        ):
            a.step(0.0, 1.0, 86400, robust=True)
        self.assertFalse(a.u.any() or a.p.any() or a.base.slip.any())

    def test_tip(self):
        m = case(0.3, 1, 3)
        for step in m["mesh"]["grading"]["refine"][1:]:
            step.update(tip=True, faces=False)
        b = WallSystem(m).base
        d = b.w["depth"]
        self.assertEqual(len(b.face_lengths), 10)
        self.assertAlmostEqual(b.face_lengths[-1], d / 32)
        self.assertAlmostEqual(sum(b.wt), b.w["width"] + 2 * d)
        # Unit water pressure cancels on the two faces, and leaves net vertical force.
        force = (b.U.T @ np.ones(b.m.n))[-b.size :].reshape(-1, 3)
        np.testing.assert_allclose(force.sum(0)[:2], [0, -b.w["width"]], atol=1e-12)
        step.update(faces=True)
        with self.assertRaises(ValueError):
            WallSystem(m)

    def test_crack(self):
        m = model(4, 1)
        a = WallSystem(m, slit=(2, 2))
        c = a.crack
        self.assertEqual(c.faces[-1, 0], c.faces[-1, 1])
        self.assertEqual(a.m.n, WallSystem(m).m.n + 2)
        self.assertAlmostEqual(a.base.surface.sum(), -WATER * m["mesh"]["reach"])
        g = np.zeros(a.n)
        g[2 * c.faces[:-1, 1]] = -0.0001
        force, k = c.contact(g, 1.0, True)
        self.assertAlmostEqual(sum(force), 0.0)
        v = np.random.default_rng(52).normal(size=a.n)
        np.testing.assert_allclose(
            (
                c.contact(g + 1e-8 * v, 1.0, False)[0]
                - c.contact(g - 1e-8 * v, 1.0, False)[0]
            )
            / 2e-8,
            k @ v,
            rtol=1e-6,
        )
        g[2 * c.faces[:-1, 1]] = 0.01
        result = c.describe(g, np.zeros_like(g), 1.0)
        d = m["wall"]["depth"]
        self.assertAlmostEqual(result["waterForce"], WATER * d * (1 + d / 2))
        self.assertAlmostEqual(result["volume"], 0.01 * d * 0.75)
        self.assertEqual(result["normal"][0], 0.0)
        with self.assertRaises(ValueError):
            WallSystem(m, slit=(0, 1))

    def test_ledger(self):
        a = WallSystem(model(4, 1), slit=(2, 2))
        a.step(0.0, 0.5, 86400)
        s = a.step(0.1, 1.0, 86400)
        water = s["water"]
        self.assertAlmostEqual(
            water["change"] + s["crack"]["storageChange"],
            water["reservoirNet"],
            places=7,
        )
        np.testing.assert_allclose(a.p[a.crack.nodes], WATER * 0.1)
        self.assertGreater(abs(water["slitIn"]), 0.0)
        with self.assertRaisesRegex(ValueError, "Frozen"):
            a.step(0.2, 1.0, 0.0)

    def test_rocking(self):
        r = rocking_check()
        self.assertAlmostEqual(r["edgeMoment"] / r["normal"], r["center"])
        self.assertEqual(support([0, 0, 0], [1, 1, 1], 1.0)["contact"], "detached")
        with self.assertRaises(ValueError):
            support([1, 2, 3], [0, 0.1, 0], 1.0)

    def test_mechanism(self):
        rows = [
            {
                "accepted": True,
                "pressure": [4.0, 0.0, 0.0],
                "gap": [0.0, 0.0, 0.001 * i],
                "normal": 1.0,
                "center": 0.0,
                "maxGap": 0.001 * i,
                "chord": 0.001 * i,
                "slip": 0.0,
                "factor": 1.0 + i * 0.1,
                "residual": 0.0,
                "frictionUse": 0.2,
                "bands": [True] * 3,
            }
            for i in range(3)
        ]
        self.assertTrue(path_screen(rows, 1.0)[-1]["candidate"])
        rows[-1]["bands"][2] = False
        self.assertFalse(path_screen(rows, 1.0)[-1]["candidate"])
        rows[-1]["accepted"] = False
        self.assertFalse(path_screen(rows, 1.0)[-1]["candidate"])


class Evidence(unittest.TestCase):
    def test_patch(self):
        lengths = []
        for k in (3, 4, 5, 6):
            m = case(0.3, 1, k)
            m["mesh"]["base"] = 64
            for step in m["mesh"]["grading"]["refine"][1:]:
                step.update(faces=False, tip=True)
            refine_patch(m)
            sys = WallSystem(m, relative_beam=True, nested=True)
            lengths.append(
                (
                    sys.m.ne,
                    np.diff(np.unique(sys.m.x[:, 0])).min(),
                    np.diff(np.unique(sys.m.x[:, 1])).min(),
                )
            )
        for left, right in itertools.pairwise(lengths):
            self.assertLess(left[0], right[0])
            np.testing.assert_allclose(left[1:], right[1:])

    def test_incomplete(self):
        m = case(0.3, 0, 1)
        m["mesh"]["base"] = 64
        r = {
            "name": "zero1",
            "model": m,
            "steps": [{"accepted": False, "reason": "test rejection"}],
            "stop": "test rejection",
            "globalFS": None,
            "designApproval": False,
            "cells": 2526,
        }
        self.assertFalse(audit(r)["samples"])
        with self.assertRaises(ValueError):
            audit(dict(r, stop="budget"))
        with self.assertRaises(ValueError):
            audit(dict(r, globalFS=1.0))
