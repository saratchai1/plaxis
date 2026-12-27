import unittest

import numpy as np

from crossv6.soil31 import deck
from crossv6.soil33 import material, wall
from general import solve
from general.soil import advance
from mechanics.soft import SoftSoil
from mechanics.soil import History, Soil


class Cyclic(unittest.TestCase):
    def test_elastic_unloading(self):
        a = deck()["materials"][0]
        for law in [Soil("hardening_soil", a), SoftSoil(material(3, 1e5))]:
            s = np.array([1e5] * 3 + [0.0] * 3)
            d = np.array([0.0, 0.0, 0.0, 1.0e-6, 0.0, 0.0])
            hist = History(0.001, 0.0)
            up, h, _, C, _ = advance(law, s, d, hist, 1, True)
            self.assertAlmostEqual(up[3] / d[3], law.E / (2 * (1 + law.nu)), delta=1e-4)
            self.assertAlmostEqual(C[3, 3], up[3] / d[3], delta=0.01)
            back, h2, _, _, _ = advance(law, up, -d, h, 1, False)
            # HS scales the unloading G with the minor principal stress.
            ratio = (
                ((1e5 - abs(up[3]) + law.shift) / (1e5 + law.shift)) ** law.exp
                if law.hs
                else 1.0
            )
            expected = s.copy()
            expected[3] = up[3] * (1 - ratio)
            np.testing.assert_allclose(back, expected, atol=1e-7)
            refined, _, _, _, _ = advance(law, s, d, hist, 3, False)
            tau = 0.0
            for _ in range(3):
                ratio = (
                    ((1e5 - tau + law.shift) / (1e5 + law.shift)) ** law.exp
                    if law.hs
                    else 1.0
                )
                tau += law.E * ratio * d[3] / (6 * (1 + law.nu))
            self.assertAlmostEqual(refined[3], tau, delta=1e-7)
            self.assertEqual(h2, hist)

    def test_path_memory(self):
        for law in [
            Soil("hardening_soil", deck()["materials"][0]),
            SoftSoil(material(3, 1e5)),
        ]:
            s = np.array([1e5] * 3 + [0.0] * 3)
            d = np.array([0.0, 0.0, 0.0, 0.05, 0.0, 0.0])
            end, h, p, _, _ = advance(law, s, d, History(), 4, False)
            self.assertGreater(np.linalg.norm(p), 1e-6)
            _, h2, _, _, _ = advance(law, end, -d / 100, h, 2, False)
            self.assertGreaterEqual(h2.gamma, h.gamma)
            self.assertGreaterEqual(h2.cap_strain, h.cap_strain - 1e-10)

    def test_hs_layer(self):
        m = wall()
        m["stages"] = m["stages"][:2]
        a = m["layers"][1]["material"]
        m["layers"][1]["material"] = dict(
            deck()["materials"][0],
            law="hardening_soil",
            k=a["k"],
            alpha=1,
            storage=1e-9,
        )
        s = solve(m)["states"][-1]
        self.assertLess(abs(s["water"]["cumulativeError"]), 1e-8)
        with self.assertRaises(ValueError):
            solve(dict(m, reduction=[2.0]))
        m["layers"][1]["material"]["pc"] = 1e5
        m["layers"][1]["material"]["K0nc"] = 0.01
        with self.assertRaises(ValueError):
            solve(m)
