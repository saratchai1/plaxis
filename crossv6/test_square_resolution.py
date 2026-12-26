import unittest
from unittest.mock import patch

import clarabel
import numpy as np

from crossv6.square_faces import face_map
from crossv6.square_newton import surface
from crossv6.square_resolution import pressure, regions, summarize
from crossv6.square_split import compare, solve
from crossv6.square_traction import select


class Resolution(unittest.TestCase):
    def test_minimum_with_active_capacity_and_symmetry(self):
        A = np.ones((2, 1))
        f = np.array([1.0, 0.05, 0.02, 4.0, 0.35, -0.04])
        d = np.zeros((2, 3))
        result, report = select(A, d, f, 0.1, np.array([False]))
        np.testing.assert_allclose(result, [1.0, 0.1, 0.0, 4.0, 0.3, 0.0], atol=1e-8)
        self.assertLess(report["normChange_kN"], 0.0)
        d[0, 1] = 0.2
        new, _ = select(A, d, f, 0.1, np.array([True]))
        np.testing.assert_array_equal(new, f)

    def test_minimum_rejects_failures(self):
        A = np.ones((2, 1))
        d = np.zeros((2, 3))
        z = np.array([True])
        f = np.array([1.0, 0.04, 0.02, 4.0, 0.35, -0.04])
        with self.assertRaises(ValueError):
            select(A, d, f, 0.01, z)
        with patch.object(clarabel, "DefaultSolver") as factory:
            factory.return_value.solve.return_value.status = (
                clarabel.SolverStatus.AlmostSolved
            )
            with self.assertRaisesRegex(ValueError, "AlmostSolved"):
                select(A, d, f, 0.1, z)

    def test_exact_zone_integrals(self):
        x, _, z = surface(2, coordinates=True)
        bands = regions(x, z, face_map(x, z)[1])
        normal = sum(bands.values()) * (20 + 10 * x) * 500
        r = pressure(bands, normal)
        self.assertAlmostEqual(r["plusCorners"]["area_m2"], 0.02)
        self.assertAlmostEqual(r["plusCorners"]["mean_kPa"], 24.5)
        self.assertAlmostEqual(r["minusEdge"]["mean_kPa"], 15.5)
        self.assertAlmostEqual(r["core"]["area_m2"], 0.64)
        self.assertAlmostEqual(sum(v["normal_kN"] for v in r.values()), 20.0)

    def test_independent_reversal_and_limit(self):
        mesh = surface(2, coordinates=True)
        self.assertEqual(compare(mesh, 0.0)["stages"], 113)
        self.assertEqual(compare(mesh, 0.006)["stages"], 24)
        with self.assertRaisesRegex(ValueError, "budget"):
            list(solve(mesh, [("load", 0.001, 0, 0)], limit=0))

    def test_resolution_gate_includes_shear_and_all_energy_ledgers(self):
        row = {
            "peakNormal_N": 20.0,
            "peakMoment_Nm": 2.0,
            "peakShear_N": 1.0,
            "dissipation_J": 3.0,
            "energyFraction": 1e-4,
            "penetrationBound_mm": 0.0,
        }
        cases = [{"n": n, "rock": row.copy(), "travel": row.copy()} for n in (4, 5, 6)]
        with self.assertRaises(ValueError):
            summarize(cases[:2])
        self.assertTrue(summarize(cases)["finestPairAndBalancePassed"])
        cases[-1]["rock"]["peakShear_N"] = 1.02
        self.assertFalse(summarize(cases)["finestPairAndBalancePassed"])
        cases[-1]["rock"]["peakShear_N"] = 1.0
        cases[0]["travel"]["energyFraction"] = 0.001
        self.assertFalse(summarize(cases)["finestPairAndBalancePassed"])
