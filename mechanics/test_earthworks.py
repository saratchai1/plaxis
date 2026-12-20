import unittest
import numpy as np
from general import solve


def wall():
    layer = dict(thickness=12, gammaDry=18000, gammaSat=20000, K0=.6,
                 Eur=40e6, E50=15e6, reference=100000, exponent=.5,
                 nu=.2, phi=30, cohesion=5000)
    return dict(units="SI", analysis="excavation", EI=2.2e9, length=10.4,
                waterDepth=2, confinementFloor=10000, layers=[layer], maxStep=.25,
                stages=[dict(cut=0), dict(cut=1.8),
                        dict(supports=[dict(depth=1.23, stiffness=1e8)]),
                        dict(cut=3, pressureIncrement=2000)])


def column():
    layer = dict(thickness=2, gammaDry=18000, gammaSat=20000, kv=1e-7,
                 kh=3e-7, ocr=1, pop=0, kappa=.02, **{"lambda":.1})
    return dict(units="SI", analysis="vacuum_column", length=2, maxStep=.25,
                layers=[layer], waterDepth=3, observations=[0, .5, 2],
                stages=[dict(loadIncrement=10000,seconds=1e7,steps=20)])


class EarthworkTests(unittest.TestCase):
    def test_wall_reactions_and_free_installation(self):
        out = solve(wall())
        start, first, cast, final = out["history"]
        self.assertIn(1.23, out["depth"])
        self.assertEqual(start["peak"],0)
        np.testing.assert_allclose(first["displacement"],cast["displacement"],atol=1e-11)
        self.assertLess(max(abs(v) for v in cast["supportReaction"]),1.e-7)
        j = out["depth"].index(1.23)
        movement = final["displacement"][j]-first["displacement"][j]
        self.assertAlmostEqual(final["supportReaction"][j],-movement*1e8,6)
        self.assertGreater(final["peak"],first["peak"])
        self.assertLess(final["imbalance"],1e-6)

    def test_wall_refinement(self):
        coarse = wall()
        fine = wall()
        fine["maxStep"] /= 2
        a = solve(coarse)["history"][-1]["peak"]
        b = solve(fine)["history"][-1]["peak"]
        self.assertLess(abs(a/b-1), .04)

    def test_drained_column_and_rebound(self):
        m = column()
        m["stages"] = [dict(loadIncrement=10000,seconds=1e12,steps=10),
                       dict(loadIncrement=-5000,seconds=1e12,steps=10)]
        compression, rebound = solve(m)["history"]
        sigma = (np.arange(8)+.5)*.25*18000
        expected = .1*.25*np.log1p(10000/sigma)
        self.assertAlmostEqual(compression["settlement"][0],sum(expected),9)
        self.assertAlmostEqual(compression["settlement"][1],sum(expected[2:]),9)
        self.assertEqual(compression["settlement"][2],0)
        recovery = .02*.25*np.log((sigma+5000)/(sigma+10000))
        self.assertAlmostEqual(rebound["settlement"][0],sum(expected+recovery),8)

    def test_drain_leakage_and_smear(self):
        m = column()
        m["stages"] = [dict(seconds=86400,steps=24,vacuum=25000)]
        m["drain"] = dict(length=1.5,spacing=1,diameter=.07,smearRatio=3,
                          permeabilityRatio=1,capacity=.001)
        a = solve(m)["history"][-1]
        self.assertEqual(a["pressure"][0],-25000)
        m["drain"]["permeabilityRatio"] = 5
        b = solve(m)["history"][-1]
        self.assertGreater(a["settlement"][0],b["settlement"][0])
        self.assertLess(a["residual"],1e-7)

    def test_input_guards(self):
        for model in [dict(wall(),units="kPa"),dict(wall(),pressureProfile=[[1,1],[0,0]]),
                      dict(wall(),stages=[dict(cut=1),dict(cut=.5)]),
                      dict(column(),observations=[3]),dict(column(),maxStep=.000001),
                      dict(column(),stages=[dict(seconds=0)]),dict(column(),extra=True)]:
            with self.assertRaises(ValueError):
                solve(model)
