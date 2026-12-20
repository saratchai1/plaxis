"""Independent formulae exercise uncalibrated parameter combinations, in SI."""

import math
import unittest

import numpy as np

from continuum.cavity import solve, radial_return


def model(kind, symmetry, control, **properties):
    return dict(
        units="SI",
        analysis="cavity",
        kind=kind,
        symmetry=symmetry,
        inner=1.4,
        outer=140,
        elements=640,
        control=control,
        **properties,
    )


class CavityChecks(unittest.TestCase):
    def test_elastic_lame_and_refinement(self):
        m = model("elastic", "sphere", dict(pressure=170e3), E=45e6, nu=0.26)
        exact = 170e3 * 1.4 * (1 + 0.26) / (2 * 45e6)
        coarse = solve(dict(m, elements=80))
        refined = solve(m)
        self.assertLess(abs(refined["meanWallDisplacement"] / exact - 1), 1e-4)
        self.assertLess(
            abs(refined["meanWallDisplacement"] - exact),
            abs(coarse["meanWallDisplacement"] - exact),
        )
        self.assertNotEqual(coarse["sha256"], refined["sha256"])

    def test_biaxial_exterior(self):
        x, y = 230e3, 460e3
        r = solve(
            model(
                "elastic",
                "cylinder",
                dict(pressure=0, outsideX=x, outsideY=y),
                E=70e6,
                nu=0.2,
            )
        )
        for stress, reference in [(r["hoopX"], 3 * y - x), (r["hoopY"], 3 * x - y)]:
            self.assertLess(abs(stress / reference - 1), 0.002)
        self.assertLess(max(s["residual"] for s in r["modes"]), 1e-8)

    def test_plastic_shell(self):
        for symmetry, dimension in [("sphere", 3), ("cylinder", 2)]:
            m = model(
                "tresca",
                symmetry,
                dict(expansion=0.045, steps=30, stopAtFullYield=True),
                E=18e6,
                nu=0.48,
                cohesion=35e3,
                initial=0,
            )
            r = solve(dict(m, outer=2.52, elements=240))
            self.assertTrue(r["fullYield"])
            expected = 2 * 35e3 * (dimension - 1) * math.log(1.8)
            self.assertLess(abs(r["history"][-1]["pressure"] / expected - 1), 0.0001)
            if dimension == 2:
                self.assertLess(
                    abs(r["firstYieldPressure"] / (35e3 * (1 - 1 / 1.8**2)) - 1), 0.004
                )

    def test_mohr_coulomb_yield_front(self):
        p0, p, c = 1.3e6, 160e3, 90e3
        m = model(
            "mohr_coulomb",
            "cylinder",
            dict(steps=30, pressure=p),
            E=150e6,
            nu=0.26,
            initial=p0,
            cohesion=c,
            phi=20,
        )
        r = solve(m)
        phi = math.radians(20)
        K = (1 + math.sin(phi)) / (1 - math.sin(phi))
        pb = (2 * p0 - 2 * c * math.sqrt(K)) / (K + 1)
        offset = c / math.tan(phi)
        expected = 1.4 * ((pb + offset) / (p + offset)) ** (1 / (K - 1))
        self.assertLess(abs(r["plasticRadius"] / expected - 1), 0.01)
        self.assertGreater(r["history"][-1]["contraction"], 0)

    def test_face_derivative(self):
        C = np.eye(3) * 14e6 + 6e6
        trial = np.array([[500e3, 100e3, 280e3]])
        step = np.array([[1e-8, 2e-8, -1e-8]])
        s, D, zone, _ = radial_return(trial, C, 1, 15, 80e3)
        self.assertEqual(zone[0], 1)
        new = radial_return(trial + step @ C, C, 1, 15, 80e3)[0]
        np.testing.assert_allclose(new - s, step @ D[0].T, atol=1e-7)

    def test_mixed_limit_and_volume(self):
        for geometry, factor in [("cylinder", 1), ("sphere", 4 / 3)]:
            m = model(
                "incompressible_tresca",
                geometry,
                dict(stretch=25, steps=32, requirePlateau=True),
                G=3e6,
                cohesion=40e3,
                initial=90e3,
            )
            r = solve(dict(m, outer=4200, elements=1100))
            expected = 90e3 + factor * 40e3 * (1 + math.log(3e6 / 40e3))
            self.assertLess(abs(r["history"][-1]["pressure"] / expected - 1), 0.001)
            self.assertLess(max(s["volumeResidual"] for s in r["history"]), 1e-10)

    def test_invalid_and_unfinished(self):
        m = model(
            "tresca",
            "cylinder",
            dict(steps=8, pressure=80e3),
            E=10e6,
            nu=0.49,
            initial=120e3,
            cohesion=50e3,
        )
        for change in [
            dict(units="kPa"),
            dict(elements=True),
            dict(outer=1),
            dict(nu=0.5),
            dict(control=dict(steps=1, pressure=500e3)),
            dict(psi=10),
            dict(control=dict(steps=2, expansion=1e-6, stopAtFullYield=True)),
        ]:
            with self.assertRaises(ValueError):
                solve(dict(m, **change))
