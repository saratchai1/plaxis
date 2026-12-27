import unittest

import numpy as np

from crossv6.crack51 import cracked, water
from crossv6.equilibrium49 import slices
from crossv6.wall47 import model
from crossv6.wall51 import motion, review
from general.flood import WallSystem
from general.wall_arc import advance


class Strip(unittest.TestCase):
    def test_rigid(self):
        b = WallSystem(model(4, 1)).base
        x = np.arange(b.b + 1) * b.length
        y = np.column_stack([0 * x - 0.02, 0.03 + 0.04 * x, 0 * x + 0.04]).ravel()
        q = b.relative(y)
        np.testing.assert_allclose(q[3:], 0.0, atol=1e-16)
        np.testing.assert_allclose(b.physical(q), y)
        rng = np.random.default_rng(51)
        v = rng.normal(0, 1e-5, b.size)
        u = b.relative(v + y)
        np.testing.assert_allclose(b.physical(u), v + y)
        u[:3] = 0
        np.testing.assert_allclose(b.K @ u, b.K @ v, rtol=1e-9, atol=1e-5)

    def test_equivalence(self):
        m = model(4, 1)
        a = WallSystem(m)
        b = WallSystem(m, relative_beam=True)
        for h in (0.0, 0.1):
            r = a.step(h, 1.0, 86400)
            t = b.step(h, 1.0, 86400)
            np.testing.assert_allclose(a.u, b.u, rtol=1e-6, atol=1e-10)
            np.testing.assert_allclose(a.p, b.p, rtol=1e-6, atol=1e-4)
            self.assertAlmostEqual(r["crestUx"], t["crestUx"], 9)
            q = motion(b, t, 1.0)
            self.assertAlmostEqual(
                q["flexUx"],
                -b.base.stem(h)[2] / (m["wall"]["E"] * m["wall"]["inertia"]),
            )
            self.assertLessEqual(q["frictionUse"], q["localUse"] + 1e-12)
        with self.assertRaisesRegex(ValueError, "load control"):
            advance(b, b, (a.u, 1.0), 1.25, 0.1, 0.04)

    def test_offline_only(self):
        m = model(4, 1)
        m["mesh"]["base"] = 128
        with self.assertRaisesRegex(ValueError, "Invalid mesh"):
            WallSystem(m)
        self.assertEqual(WallSystem(m, relative_beam=True).base.b, 128)
        m["mesh"]["base"] = 129
        with self.assertRaisesRegex(ValueError, "Invalid mesh"):
            WallSystem(m, relative_beam=True)

    def test_dense(self):
        m = model(4, 1)
        m["mesh"]["base"] = 64
        sys = WallSystem(m, relative_beam=True)
        s = sys.step(0.0, 1 / 3, 86400 * 30)
        self.assertLessEqual(s["iterations"][-1], 1e-8)
        self.assertTrue(np.isfinite(sys.u).all())


class Water(unittest.TestCase):
    def test_integration(self):
        for h in (-0.5, -0.3, 0.0, 1.4):
            xi, w = np.polynomial.legendre.leggauss(4)
            lo = max(0.0, -h)
            d = 0.5
            z = lo + (d - lo) * (1 + xi) / 2
            force = w * 9810 * (h + z) * (d - lo) / 2
            np.testing.assert_allclose(water(d, h), [force.sum(), force @ z])
        for args in ((-0.1, 0), (0.5, -1), (0.5, float("nan"))):
            with self.assertRaises(ValueError):
                water(*args)

    def test_replace_boundary(self):
        m = model(4, 1)
        p = [(-2.0, 0.0), (0.0, 1.0), (1.3, 1.0), (2.0, 0.5)]
        ref = slices(m, p, 48)
        full = cracked(m, p, 48, 1.4)
        dry = cracked(m, p, 48, -0.5)
        for a, b in zip(ref, full, strict=True):
            np.testing.assert_array_equal(a, b)
        F, J = water(0.5, 1.4)
        self.assertAlmostEqual(sum(full[7] - dry[7]), F)
        self.assertAlmostEqual(sum(full[8] - dry[8]), -J)
        with self.assertRaises(ValueError):
            cracked(m, p, 48, 2.0)


class Mechanism(unittest.TestCase):
    def test_rejected(self):
        from crossv6.wall47 import model

        rows = [
            {
                "stage": i,
                "accepted": True,
                "factor": 1.0,
                "normal": 1.0,
                "center": 0.6,
                "residual": 0.0,
                "localUse": 1.0,
                "frictionUse": 1.0,
                "slip": 0.0,
                "chord": 0.0,
                "maxGap": 0.0,
            }
            for i in range(6)
        ]
        r = {
            "globalFS": None,
            "designApproval": False,
            "history": rows,
            "model": model(4, 1),
            "cells": 1,
            "stop": "cutback",
        }
        rows.extend(
            [
                dict(rows[-1], factor=1.25, slip=0.001, chord=0.001, maxGap=0.001),
                {"accepted": False, "factor": 1.5},
            ]
        )
        self.assertFalse(review(r)["events"])
        rows.append(dict(rows[5], factor=1.375, slip=0.002, chord=0.002, maxGap=0.002))
        e = review(r)["events"][0]
        self.assertTrue(e["sliding"] and e["rotation"])
        self.assertFalse(e["band"])
        rows[-1]["residual"] = 0.01
        with self.assertRaises(ValueError):
            review(r)
