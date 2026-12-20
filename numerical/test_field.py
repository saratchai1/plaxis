"""Synthetic verification. No field observations or reference answers."""

import unittest
import numpy as np
from field import excavation, foundation, profile, vacuum


def sample():
    return dict(
        boreholes=[dict(thicknesses=[15.0])],
        materials=[
            dict(
                gamma_sat=20.0,
                gamma_unsat=18.0,
                phi=30.0,
                c=5.0,
                k_h=0.001,
                k_v=0.0005,
                hardening_soil=dict(
                    k0_nc=0.5,
                    p_ref=100.0,
                    m=0.5,
                    e50_ref=12000.0,
                    eur_ref=40000.0,
                    nu_ur=0.2,
                ),
                soft_soil=dict(
                    ocr=1.0,
                    pop=5.0,
                    kappa_s=0.015,
                    lambda_s=0.08,
                    k0_nc=0.5,
                    nu_ur=0.25,
                ),
            )
        ],
        initial_state=dict(head=-2.0),
        layer_materials_top_down=[0],
    )


class TestField(unittest.TestCase):
    def test_profile(self):
        _, eff, p = profile(sample(), np.array([0.0, 2.0, 4.0]))
        np.testing.assert_allclose(p, [0.0, 0.0, 19.62])
        np.testing.assert_allclose(eff + p, [0.0, 36.0, 76.0])

    def test_biot_patch(self):
        # Linear displacement, constant pressure, rigid translation and
        # affine hydraulic head on a nonuniform grid. Fluid volume change
        # follows the divergence theorem independently of stiffness.
        x, y = np.array([0.0, 1.0, 3.0]), np.array([0.0, 2.0, 5.0])
        K, H, D, ids, *_ = foundation(x, y, sample())
        X, Y = np.meshgrid(x, y)
        n = X.size
        values = np.zeros(3 * n)
        values[: 2 * n : 2] = 0.001 * X.ravel() + 0.2
        values[1 : 2 * n : 2] = -0.003 * Y.ravel() - 0.1
        values[2 * n :] = 20.0
        self.assertAlmostEqual(np.sum((K @ values)[2 * n :]), -0.002 * 3 * 5)
        np.testing.assert_allclose(H @ values, 0.0, atol=1e-12)
        values[2 * n :] = X.ravel() + 2 * Y.ravel()
        self.assertAlmostEqual((H @ values)[2 * n + 4], 0.0)
        stress = (D @ values[ids][:, :, None])[:, :, 0]
        np.testing.assert_allclose(stress[:, 2], 0.0, atol=1e-10)
        # Influence of a constant rigid shift vanishes.
        values[: 2 * n : 2] = 0.5
        values[1 : 2 * n : 2] = -0.4
        values[2 * n :] = 0.0
        np.testing.assert_allclose(K @ values, 0.0, atol=1e-10)

    def test_vacuum_null_case_and_suction(self):
        p = sample()
        p.update(
            volumes=[],
            drains=[
                dict(
                    spacing=1.0,
                    bottom=-12.0,
                    smear_ratio=4.0,
                    kh_ks=3.0,
                    dw=0.05,
                    qw=0.2,
                )
            ],
        )
        p["stages"] = [dict(changes=[], time_days=145.0)]
        np.testing.assert_allclose(vacuum(p, 1, {}), 0.0)
        p["stages"][0]["changes"] = ["vacuum 15 kPa"]
        surface, middle, deep = vacuum(p, 1, {})
        self.assertTrue(surface > middle > deep > 0)

    def test_wall(self):
        p = sample()
        p.update(
            plates=[
                dict(
                    name="Wall long side",
                    axis="x",
                    at=8.0,
                    lo=[0.0, -12.0],
                    d=1.0,
                    e=28e6,
                    nu=0.15,
                ),
                dict(name="brace", axis="z", at=-1.0, d=0.5, e=28e6),
            ],
            volumes=[
                dict(name="cut", min=[0.0, 0.0, -1.0]),
                dict(name="final", min=[0.0, 0.0, -4.0]),
            ],
            stages=[
                dict(changes=[s]) for s in ("dig 'cut'", "place 'brace'", "dig 'final'")
            ],
        )
        t = {}
        u, d = excavation(p, 1, t)
        self.assertGreater(u, 0.0)
        self.assertTrue(0 <= d <= 12.0)
        self.assertEqual(len(t["historyCut_m_maxDeflection_m_residual"]), 2)
        self.assertLess(t["relativeResidual"], 1e-6)
