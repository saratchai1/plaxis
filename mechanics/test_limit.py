"""Independent closed-form and dimensional checks. No benchmark fixtures."""

import math
import unittest

import numpy as np

from mechanics.limit import solve


def material(c=23500, phi=0, gamma=0):
    return dict(cohesion=c, frictionDeg=phi, unitWeight=gamma)


def footing(n=5, width=3.6, kind="strip", horizontal=0, contact="smooth", q=0):
    return dict(
        units="SI",
        analysis="limit",
        geometry=dict(kind=kind, width=width, span=7 * width, depth=6 * width),
        material=material(),
        mesh=dict(contact=n, lateral=n * 3, vertical=n * 3),
        cases=[dict(contact=contact, horizontal=horizontal, surcharge=q)],
    )


class LimitTests(unittest.TestCase):
    def test_prandtl(self):
        exact = 23500 * (math.pi + 2) + 13500
        coarse, fine = [solve(footing(n, q=13500))["cases"][0] for n in (4, 9)]
        self.assertLess(abs(fine["pressure"] - exact), abs(coarse["pressure"] - exact))
        self.assertLess(abs(fine["pressure"] / exact - 1), 0.03)
        self.assertAlmostEqual(fine["forcePerLength"] / fine["pressure"], 3.6)
        self.assertLess(fine["relativeResidual"], 1e-5)

    def test_rankine_thrust(self):
        height = 4.7
        gamma = 16300
        q = 11700
        ka = math.tan(math.radians(45 - 24 / 2)) ** 2
        model = dict(
            units="SI",
            analysis="limit",
            geometry=dict(kind="wall", depth=height, width=6 * height),
            material=material(0, 24, gamma),
            mesh=dict(lateral=30, vertical=5),
            cases=[dict(state=state, surcharge=q) for state in ("active", "passive")],
        )
        active, passive = solve(model)["cases"]
        base = 0.5 * gamma * height**2 + q * height
        np.testing.assert_allclose(
            [active["thrust"], passive["thrust"]], [ka * base, base / ka], rtol=1e-4
        )

    def test_axisymmetry_and_units(self):
        models = [footing(n=4, width=width, kind="disk") for width in (1.8, 3.6)]
        small, large = [solve(m)["cases"][0] for m in models]
        self.assertAlmostEqual(large["force"] / small["force"], 4, places=6)
        self.assertAlmostEqual(large["force"] / large["pressure"], math.pi * 1.8**2)
        p, d, t, h = np.asarray(large["stressPa"]).T
        self.assertLessEqual(max(np.hypot(d, t) + abs(h - p)), 2 * 23500 + 0.01)

    def test_rough_horizontal_resultant(self):
        pos, neg = [
            solve(footing(n=4, contact="rough", horizontal=H))["cases"][0]
            for H in (10000, -10000)
        ]
        self.assertAlmostEqual(
            pos["forcePerLength"] / neg["forcePerLength"], 1, places=5
        )
        self.assertAlmostEqual(pos["forcePerLength"] / pos["pressure"], 3.6)

    def test_frictional_capacity(self):
        from general import solve as run

        phi = math.radians(15)
        Nq = math.exp(math.pi * math.tan(phi)) * math.tan(math.pi / 4 + phi / 2) ** 2
        exact = 8000 * Nq + 12000 * (Nq - 1) / math.tan(phi)
        state = run(dict(footing(n=12, q=8000), material=material(12000, 15)))["cases"][
            0
        ]
        self.assertLess(abs(state["pressure"] / exact - 1), 0.03)
        self.assertAlmostEqual(
            2 * sum(state["contactReaction"]), state["forcePerLength"], places=6
        )
        self.assertLess(max(state["checks"].values()), 1e-5)

    def test_rejections(self):
        for bad in (
            dict(footing(), units="kPa"),
            footing(kind="cone"),
            footing(n=500),
            footing(horizontal=3),
            dict(footing(), material=material(c=-5)),
            dict(footing(kind="disk"), material=material(phi=17)),
            dict(footing(), cases=[]),
            dict(footing(), task="forbidden"),
            footing(contact="unknown"),
            footing(q=float("nan")),
        ):
            with self.assertRaises(ValueError):
                solve(bad)
