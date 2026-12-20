"""Independent component checks routed through the SI front door."""

from math import pi
from unittest import TestCase
import numpy as np
from scipy.integrate import quad

from general import solve


class Review(TestCase):
    def test_radius_weighted_capacity(self):
        """Compare a radial transient to direct quadrature of N_i N_j 2πr."""
        layer = dict(length=3.0, cells=2, k=0.3, storage=0.1)
        m = dict(
            units="SI",
            analysis="line",
            physics="flow",
            layers=[layer],
            radius=1.0,
            thickness=2.0,
            constraints=dict(end=0),
            stages=[dict(duration=1.0, inflow=0.4)],
        )
        state = solve(m)["states"][0]
        expected = np.zeros((3, 3))
        for k, (a, b) in enumerate([(1.0, 2.0), (2.0, 4.0)]):
            shape = [lambda r: (b - r) / (b - a), lambda r: (r - a) / (b - a)]
            gradient = [-1 / (b - a), 1 / (b - a)]
            for i in range(2):
                for j in range(2):
                    value = quad(
                        lambda r: 4
                        * pi
                        * r
                        * (
                            0.1 * shape[i](r) * shape[j](r)
                            + 0.3 * gradient[i] * gradient[j]
                        ),
                        a,
                        b,
                    )[0]
                    expected[k + i, k + j] += value
        ref = np.linalg.solve(expected[:2, :2], [0.4, 0])
        np.testing.assert_allclose(state["values"], [*ref, 0], rtol=1e-12)

    def test_cross_linear_column(self):
        """Member and continuum idealizations agree on a uniaxial rod."""
        E = 2.3e7
        F = 8927.0
        m = dict(
            units="SI",
            analysis="member",
            kind="pile",
            length=4,
            segments=8,
            E=E,
            A=2.0,
            fixedTip=True,
            stages=[dict(force=F)],
        )
        rod = solve(m)["history"][0]
        slab = dict(
            units="SI",
            analysis="elastic",
            mode="plane_stress",
            geometry=dict(size=[2, 4], cells=[1, 8]),
            materials=[dict(E=E, nu=0.27)],
            constraints=[dict(face="left", axis="x"), dict(face="bottom", axis="y")],
            loads=[dict(face="top", traction=[0, -F / 2])],
        )
        u = solve(slab)["states"][0]["u"]
        np.testing.assert_allclose(
            rod["displacement"], -np.array(u)[::2, 1][::-1], rtol=1e-11
        )
        self.assertAlmostEqual(sum(rod["reaction"]), -F, 8)

    def test_sign_conventions(self):
        """Point compression is positive. General continuum compression is negative."""
        E = 1.8e7
        nu = 0.25
        d = 0.0001
        m = dict(
            units="SI",
            analysis="material_point",
            kind="mohr_coulomb",
            E=E,
            nu=nu,
            K0=1,
            vertical=1e5,
            cohesion=1e5,
            phi=30,
            stages=[dict(strain=[0, d, 0, 0, 0, 0])],
        )
        point = solve(m)["history"][0]
        self.assertFalse(point["yielded"])
        cube = dict(
            units="SI",
            analysis="elastic",
            mode="3d",
            geometry=dict(size=[1, 1, 1], cells=[1, 1, 1]),
            materials=[dict(E=E, nu=nu)],
            constraints=[
                dict(face=f, axis=a, value=-d if f == "top" else 0)
                for f, a in zip(
                    ["left", "right", "bottom", "top", "front", "back"], "xxyyzz"
                )
            ],
        )
        stress = solve(cube)["states"][0]["stress"][0]
        np.testing.assert_allclose(
            np.array(point["effective"]) + stress, [1e5] * 3 + [0] * 3, atol=1e-10
        )

    def test_coupled_vs_scalar_consolidation(self):
        q = 4e4
        E = 2e7
        nu = 0.22
        k = 1e-8
        M = E * (1 - nu) / ((1 + nu) * (1 - 2 * nu))
        line = dict(
            units="SI",
            analysis="line",
            physics="consolidation",
            layers=[dict(length=2, cells=20, M=M, k=k)],
            constraints=dict(end=0),
            stages=[dict(duration=86400.0, steps=40, surcharge=q)],
        )
        scalar = solve(line)["states"][0]
        plane = dict(
            units="SI",
            analysis="consolidation",
            mode="plane_strain",
            geometry=dict(size=[1, 2], cells=[1, 20]),
            materials=[dict(E=E, nu=nu, k=k, alpha=1.0, storage=0)],
            constraints=[
                dict(face=f, axis=a)
                for f, a in zip(["left", "right", "bottom", "top"], "xxyp")
            ],
            loads=[dict(face="top", traction=[0, -q])],
            stages=[dict(duration=86400.0, steps=40)],
        )
        coupled = solve(plane)["states"][-1]
        self.assertLess(abs(coupled["u"][-1][1] / scalar["settlement"] + 1), 0.002)
        self.assertLess(abs(coupled["pressure"][0] / scalar["values"][0] - 1), 0.002)

    def test_inadmissible_cross_domain_models(self):
        load = [dict(force=1.0)]
        pile = dict(
            units="SI",
            analysis="member",
            kind="pile",
            length=3,
            E=1e8,
            A=0.4,
            stages=load,
        )
        modal = dict(
            units="SI",
            analysis="line",
            physics="shear_modes",
            layers=[dict(length=8, cells=20, rho=1800, Vs=150)],
            constraints=dict(start=0),
            modes=2,
        )
        plane = dict(
            units="SI",
            analysis="seepage",
            mode="plane_strain",
            geometry=dict(size=[1, 1], cells=[2, 2]),
            materials=[dict(k=0.001)],
            constraints=[dict(face="bottom", axis="p")],
        )
        for model in [
            pile,
            {**pile, "fixedTip": True, "tip": 1.0},
            {**pile, "fixedTip": True, "units": "kN"},
            {**modal, "modes": True},
            {**modal, "radius": 2.0},
            {**modal, "observations": [0.3]},
            {**plane, "stages": [dict(duration=1.0)]},
            {**plane, "loads": load},
            {**plane, "geometry": dict(size=[1, 1], cells=[2**62, 4])},
            {**plane, "geometry": dict(size=[1, 1], cells=[3, False])},
            {
                **plane,
                "constraints": [dict(face="bottom", axis="p", value=i) for i in [0, 1]],
            },
        ]:
            with self.subTest(model=model):
                with self.assertRaises(ValueError):
                    solve(model)
