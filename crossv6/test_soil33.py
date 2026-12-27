"""Checks for the logarithmic soil law and the contact-coupled section."""

import math
import unittest

import numpy as np

from crossv6.soil33 import cell, material, run_cell, wall
from general import solve
from general.flood import WallSystem
from mechanics.point import pack, tensor
from mechanics.soft import SoftSoil
from mechanics.soil import Soil


class SoftChecks(unittest.TestCase):
    def test_isotropic_cycle(self):
        law = SoftSoil(material(3, 1e5))
        P0 = 1e5 + law.shift
        Pc = 125000 + law.shift
        I = np.array([1.0, 1.0, 1.0, 0.0, 0.0, 0.0])
        v = law.kap * math.log(Pc / P0) + law.lam * math.log(1.25)
        new, h, ep, _, _ = law.update(I * 1e5, I * v / 3)
        np.testing.assert_allclose(new, I * (1.25 * Pc - law.shift))
        self.assertAlmostEqual(ep[:3].sum(), (law.lam - law.kap) * math.log(1.25))
        s, h2, dp, *_ = law.update(new, -I * law.kap * math.log(1.25) / 3, h)
        self.assertEqual(h, h2)
        np.testing.assert_allclose(dp, 0, atol=1e-14)
        np.testing.assert_allclose(s, I * 125000)

    def test_rotation_and_tangent(self):
        law = SoftSoil(material(1, 1e5))
        sig = np.array([1e5] * 3 + [0.0] * 3)
        strain = np.array([0.023, 0.006, 0.004, 0.005, 0.001, 0.003])
        result, h, _, C, _ = law.update(sig, strain)
        self.assertGreater(h.cap_strain, 0)
        direction = np.array([0.13, -0.2, 0.03, 0.07, 0.01, 0.06])
        eps = 1e-6
        diff = (
            law.update(sig, strain + eps * direction, tangent=False)[0]
            - law.update(sig, strain - eps * direction, tangent=False)[0]
        ) / (2 * eps)
        np.testing.assert_allclose(C @ direction, diff, rtol=2e-5, atol=0.01)
        Q = np.array([[0.6, -0.8, 0], [0.8, 0.6, 0], [0, 0, 1]])
        shear = np.array([1, 1, 1, 2, 2, 2])
        rotated = pack(Q @ tensor(strain / shear) @ Q.T) * shear
        np.testing.assert_allclose(
            law.update(sig, rotated)[0], pack(Q @ tensor(result) @ Q.T), atol=1e-6
        )

    def test_mc_edges(self):
        mat = material(3, 1e5, ocr=10)
        law = SoftSoil(mat)
        mc = Soil(
            "mohr_coulomb", {"c": mat["c"], "phi": mat["phi"], "E": law.E, "nu": law.nu}
        )
        sig = np.array([1e5] * 3 + [0.0] * 3)
        for d in [[0.1, -0.05, -0.05], [-0.1, 0.05, 0.05], [0.08, 0, -0.08]]:
            e = np.array(d + [0.0, 0.0, 0.0])
            np.testing.assert_allclose(
                law.update(sig, e)[0], mc.update(sig, e)[0], atol=1e-6
            )

    def test_cu(self):
        for i in range(1, 6):
            s = run_cell(i, 100, 10)
            self.assertAlmostEqual(s["peak_kPa"], s["limit_kPa"], places=4)

    def test_drained(self):
        m = cell(3, 50)
        m["analysis"] = "soft_soil"
        del m["law"], m["waterLevel"]
        m["materials"] = [material(3, 50000)]
        m["constraints"][2]["value"] = -0.005
        m["stages"] = [{"steps": 5}]
        result = solve(m)
        self.assertFalse(result["designApproval"])
        state = result["states"][-1]
        self.assertAlmostEqual(state["stress"][0][0], -50000, places=3)
        self.assertGreaterEqual(state["capPressure"][0], 62500)

    def test_guards(self):
        for changes in [{"kappaStar": 0.5}, {"M": 0.2}, {"pc": 10}, {"psi": 4}]:
            with self.assertRaises(ValueError):
                SoftSoil(dict(material(1, 1e5), **changes))


class WallChecks(unittest.TestCase):
    def test_stem_integral(self):
        b = WallSystem(wall()).base
        h = 1.35
        p = np.zeros(b.size)
        r = b.outputs(p, h, 1.0)
        y = np.linspace(0, h, 2001)
        d = b.w["depth"]
        load = 9810 * (h - y)
        self.assertAlmostEqual(np.trapezoid(load, y), r["stemShear"], places=5)
        self.assertAlmostEqual(
            np.trapezoid(load * (d + y), y), r["stemMoment"], delta=0.002
        )
        displacement = np.trapezoid(
            load * (y + d) ** 2 * (3 * (d + b.w["height"]) - (y + d)) / 6, y
        )
        self.assertAlmostEqual(
            -r["crestUx"] * b.w["E"] * b.w["inertia"], displacement, delta=0.004
        )

    def test_zero_and_reversal(self):
        system = WallSystem(wall())
        s = system.step(0.0, 0.0, 1200.0)
        self.assertEqual(s["crestUx"], 0.0)
        b = system.base
        y = system.u.copy()
        y[-b.size :: 3] = 0.002
        _, _, b.slip, N, T = b.contact(y, False)
        y[-b.size :: 3] = -0.002
        _, _, _, N2, T2 = b.contact(y, False)
        i = 1
        self.assertAlmostEqual(T[i], 0.45 * N[i])
        self.assertAlmostEqual(T2[i], -0.45 * N2[i])
        y[-b.size + 1 :: 3] = 0.002
        _, _, _, N, T = b.contact(y, False)
        self.assertEqual(N[i], 0)
        self.assertEqual(T[i], 0)

    def test_global_equilibrium_and_storage(self):
        m = wall()
        a = WallSystem(m)
        for h in (0.0, 0.3, 0.6):
            s = a.step(h, 1.0, 86400.0)
            force = a.base.load(h, 1.0)
            external = np.array(s["reaction"])
            nodal = external + force[: a.m.width].reshape(-1, 2)
            plate = force[a.m.width :].reshape(-1, 3)
            np.testing.assert_allclose(
                nodal.sum(axis=0) + plate[:, :2].sum(axis=0), 0, atol=1e-4
            )
            moment = a.m.x[:, 0] @ nodal[:, 1] - a.m.x[:, 1] @ nodal[:, 0]
            moment += (
                np.arange(len(plate)) @ plate[:, 1] * a.base.length
                + plate[:, 2].sum()
                + 0.7 * plate[:, 0].sum()
            )
            self.assertLess(abs(moment), 1e-3)
            self.assertLess(abs(s["water"]["cumulativeError"]), 1e-9)
            self.assertTrue(
                np.all(
                    abs(np.array(s["contactShear"]))
                    <= 0.45 * np.array(s["contactNormal"]) + 1e-6
                )
            )

    def test_frozen_and_static(self):
        m = wall()
        m["stages"] = m["stages"][:2]
        m.update(staticCheck=True, reduction=[1.15, 1.25])
        r = solve(m)
        self.assertIsNone(r["globalFS"])
        self.assertFalse(r["designApproval"])
        self.assertTrue(r["strengthPath"][-1]["converged"])
        state = r["states"][-1]
        s = state["staticReduction"]
        self.assertLess(s["upper"] - s["lower"], 0.005)
        v = {a["factor"]: a["slackPa"] for a in s["trials"]}
        self.assertLessEqual(v[s["lower"]], 0)
        self.assertGreater(v[s["upper"]], 0)
        self.assertEqual(
            state["contactNormal"],
            solve(dict(m, reduction=[], staticCheck=False))["states"][-1][
                "contactNormal"
            ],
        )

    def test_invalid_stages(self):
        for edit in [{"head": 0.1}, {"steps": 0}, {"ramp": "false"}, {"duration": 0}]:
            m = wall()
            m["stages"][0].update(edit)
            with self.assertRaises(ValueError):
                solve(m)
