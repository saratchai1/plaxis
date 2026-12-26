"""Live parameter, edge ledger and conic cross-check regressions."""

import unittest

from crossv6.square_friction import study
from crossv6.square_live import calculate

BASE = {"side": 1.0, "depth": 2.0, "E": 20, "nu": 0.25, "mu": 0.1, "n": 2}


class Live(unittest.TestCase):
    def test_reject_extra_fields_and_limits(self):
        for patch in (
            {"n": True},
            {"n": 4},
            {"nu": 0.5},
            {"E": float("nan")},
            {"side": 0},
            {"depth": 5},
            {"mu": -1},
            {"file": "bad"},
        ):
            with self.assertRaises(ValueError):
                calculate(BASE | patch)

    def test_edge_balance_and_linear_scaling(self):
        a = calculate(BASE)
        b = calculate(BASE | {"E": 40})
        for label in ("rock", "travel"):
            self.assertEqual(
                a["audit"][label]["states"], sum(r["substeps"] for r in a[label])
            )
            self.assertGreater(
                a["audit"][label]["states"],
                (4 if label == "rock" else 8) * len(a[label]),
            )
            self.assertLess(
                abs(a["audit"][label]["workDifference_J"]),
                0.002 if label == "rock" else 0.04,
            )
            for r, s in zip(a[label], b[label], strict=True):
                self.assertAlmostEqual(
                    r["edge"]["work_J"] + r["core"]["work_J"], r["work_J"], places=9
                )
                self.assertAlmostEqual(r["edge"]["area_m2"] + r["core"]["area_m2"], 1.0)
                self.assertAlmostEqual(2 * r["normal_kN"], s["normal_kN"], delta=1e-5)
                self.assertAlmostEqual(2 * r["work_J"], s["work_J"], delta=1e-6)

    def test_changed_dimensions_and_zero_mu(self):
        a = calculate(BASE | {"side": 1.2, "depth": 2.5, "nu": 0.3, "mu": 0})
        self.assertFalse(a["designApproval"])
        self.assertAlmostEqual(max(p[0] for p in a["xz"]), 0.6)
        for row in a["travel"]:
            self.assertAlmostEqual(row["work_J"], 0)
            self.assertAlmostEqual(row["shear_kN"], 0)
            self.assertAlmostEqual(
                row["edge"]["area_m2"] + row["core"]["area_m2"], 1.44
            )

    def test_conic_reference(self):
        case = study((2,))[0]
        self.assertEqual(len(case["subdivided"]), 24)
        self.assertAlmostEqual(case["baseline"][15]["moment_kNm"], 28.52525, places=4)
        for key in ("baseline", "subdivided"):
            for row in case[key]:
                self.assertEqual(row["status"], "Converged")
                self.assertLess(row["coneResidual"], 1e-12)
                for field in (
                    "residual_kN",
                    "maxDissipationError_J",
                    "maxComplementarity_J",
                    "maxConeViolation_kN",
                ):
                    self.assertLess(row[field], 1e-9)
