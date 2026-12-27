import math
import unittest

from crossv6.contact_compare import graded, production, richardson, uniform
from crossv6.contact_reference import axes, footing


E, NU, H, W = 2e7, 0.25, 2.0, 0.003


class RigidStripContact(unittest.TestCase):
    def test_reference_full_width_uniaxial_strain(self):
        # A punch covering the full roller-supported width gives one-dimensional strain.
        m = E * (1 - NU) / ((1 + NU) * (1 - 2 * NU))
        for n in (2, 4):
            r = footing(4.0, H, 2.0, 2.0, E, NU, W, n, 1.0)
            self.assertLess(abs(r["resultant"] / (4 * m * W / H) - 1), 1e-10)
            self.assertLess(r["relativeResidual"], 1e-12)

    def test_reference_second_order_on_graded_mesh(self):
        values = [footing(4.0, H, 2.0, 0.5, E, NU, W, n, 2.0)["resultant"] for n in (6, 12, 24)]
        result = richardson(values)
        self.assertTrue(result["monotone"])
        self.assertLess(abs(result["order"] - 2), 0.1)

    def test_uniform_q4_is_first_order(self):
        values = [production(*uniform(n, 4.0, 2.0), 2.0)["resultant"] for n in (16, 32, 64)]
        result = richardson(values)
        self.assertLess(abs(result["order"] - 1), 0.1)
        self.assertGreater(values[-1], result["extrapolated"])

    def test_graded_q4_matches_independent_reference(self):
        prod = production(*graded(24, 4.0, 2.0), 2.0)
        self.assertTrue(prod["allActive"])
        self.assertGreater(prod["minimumCompression"], 0)
        ref = footing(4.0, H, 2.0, 0.5, E, NU, W, 24, 2.0)["resultant"]
        # Different elements on the same nodes: both within 0.3% of each other.
        self.assertLess(abs(prod["resultant"] / ref - 1), 3e-3)

    def test_wider_layer_lowers_resultant(self):
        near = footing(4.0, H, 2.0, 0.5, E, NU, W, 12, 2.0)["resultant"]
        far = footing(16.0, H, 8.0, 0.5, E, NU, W, 12, 2.0)["resultant"]
        self.assertLess(far, near)

    def test_richardson_rejects_oscillation(self):
        self.assertFalse(richardson([1.0, 2.0, 1.5])["monotone"])
        exact = richardson([1 + 1 / 4, 1 + 1 / 16, 1 + 1 / 64])
        self.assertAlmostEqual(exact["order"], 2)
        self.assertAlmostEqual(exact["extrapolated"], 1)

    def test_footing_must_be_inside(self):
        with self.assertRaises(ValueError):
            axes(4.0, H, 0.2, 0.5, 4, 2.0)
        with self.assertRaises(ValueError):
            axes(4.0, H, 2.0, 0.0, 4, 2.0)
        self.assertTrue(math.isclose(axes(4.0, H, 2.0, 0.5, 4, 2.0)[0][-1], 4.0))


if __name__ == "__main__":
    unittest.main()
