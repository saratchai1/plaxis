"""Independent SI hydraulic checks. Formulas appear in tests only."""

import math
import unittest
import numpy as np
from scipy.special import ellipk
from general import solve


def base(kind, geometry, k, heads, divisions=24):
    return dict(units="SI", analysis="groundwater", kind=kind, geometry=geometry,
                k=k, heads=heads, divisions=divisions)


class HydraulicTests(unittest.TestCase):
    def check_balance(self, result):
        self.assertTrue(result["converged"])
        self.assertLessEqual(abs(result["massBalanceError"]), abs(result["outlet"])*1e-8)
        self.assertLess(result["residualHistory"][-1], 1e-10)
        self.assertEqual(result["elements"], len(result["mesh"]["elements"]))
        self.assertEqual(result["dofs"], len(result["mesh"]["nodes"]))

    def test_unconfined_newton_and_profile(self):
        m = base("unconfined_strip", dict(length=17, height=11), 2.13e-5, [7.8, 1.4])
        exact = m["k"] * (7.8**2 - 1.4**2) / (2*17)
        for n in [8, 24, 63]:
            r = solve(dict(m, divisions=n))
            self.check_balance(r)
            self.assertGreater(len(r["residualHistory"]), 1)
            self.assertLess(abs(r["discharge"]/exact - 1), 1e-10)
            np.testing.assert_allclose(np.square(r["head"]), np.linspace(7.8**2, 1.4**2, n+1),
                                       rtol=1e-10, atol=1e-12)
            np.testing.assert_allclose(r["sectionFlow"], exact, rtol=1e-10, atol=0)

    def check_refinement(self, m, exact, limit):
        previous = math.inf
        for n in [12, 24, 48]:
            r = solve(dict(m, divisions=n))
            self.check_balance(r)
            error = abs(r["discharge"]/exact - 1)
            self.assertLess(error, previous)
            previous = error
        self.assertLess(error, limit)

    def test_cutoff_against_conformal_modulus(self):
        # Infinite lateral extent, one cutoff, impermeable base. SciPy
        # ellipk expects the squared elliptic modulus as its argument.
        m = base("vertical_cutoff", dict(thickness=8, penetration=2.7, extent=48),
                 6e-5, [7, 1])
        parameter = math.sin(math.pi*2.7/16)**2
        exact = m["k"] * 6 * ellipk(1-parameter) / (2*ellipk(parameter))
        self.check_refinement(m, exact, .002)

    def test_circular_drain_against_bipolar_coordinates(self):
        m = base("buried_drain", dict(radius=2.1, depth=13, extent=240),
                 3.5e-5, [9, 1.3])
        exact = 2*math.pi*m["k"]*(9-1.3)/math.acosh(13/2.1)
        self.check_refinement(m, exact, .005)

    def test_reversal_datum_and_zero_head_difference(self):
        for m in [
            base("buried_drain", dict(radius=1, depth=7, extent=80), 3e-5, [4, 2], 12),
            base("vertical_cutoff", dict(thickness=6, penetration=2, extent=36), 7e-6, [4, 2], 12),
        ]:
            a, b = solve(m), solve(dict(m, heads=[10002, 10004]))
            self.assertNotEqual(a["sha256"], b["sha256"])
            self.assertLess(abs(a["discharge"]/b["discharge"] + 1), 1e-12)
            np.testing.assert_allclose(np.array(a["head"]) + b["head"], 10006, atol=1e-10, rtol=0)
            flat = solve(dict(m, heads=[5,5]))
            self.assertEqual(flat["discharge"], 0)
            self.check_balance(flat)

    def test_invalid_models_rejected(self):
        m = base("unconfined_strip", dict(length=7, height=10), 5e-5, [8,2])
        for bad in [dict(units="kPa"),dict(divisions=2),dict(k=False),dict(heads=[True,3]),
                    dict(heads=[10.1,3]),dict(heads=[0,2]),dict(k=math.inf),dict(slug="unused"),
                    dict(kind="vertical_cutoff",geometry=dict(thickness=6,penetration=6,extent=20)),
                    dict(kind="buried_drain",geometry=dict(radius=5,depth=5,extent=30))]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                solve(dict(m,**bad))


if __name__ == "__main__":
    unittest.main()
