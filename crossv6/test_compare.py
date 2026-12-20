"""Regression gates apply to these specific synthetic fixtures only."""

import unittest
from unittest.mock import patch
import numpy as np
from crossv6.compare import compare, run
from crossv6.reference import Solver


class IndependentTests(unittest.TestCase):
    def test_three_levels_all_cases(self):
        report = run()
        self.assertTrue(report["passed"])
        levels = list(report["levels"].values())
        self.assertEqual(len(levels), 3)
        self.assertEqual(len(levels[-1]["fem"]), 11)
        for coarse, fine in zip(levels[0]["fem"], levels[-1]["fem"], strict=True):
            with self.subTest(case=fine["case"]):
                self.assertEqual(fine["case"], coarse["case"])
                self.assertLess(
                    fine["normalizedMaxError"], max(1e-10, coarse["normalizedMaxError"])
                )
                self.assertNotEqual(fine["inputSHA256"], coarse["inputSHA256"])
        self.assertLess(
            levels[-1]["bishopLEM"]["relativeError"],
            levels[0]["bishopLEM"]["relativeError"],
        )

    def test_bad_residual_rejects(self):
        for err in (float("nan"), 1.0):
            with self.assertRaises(ArithmeticError):
                Solver().check(np.array([err]), np.array([1.0]))

    def test_unconverged_never_compared(self):
        with patch("crossv6.compare.solve", return_value={"converged": False}):
            with self.assertRaises(ValueError):
                compare("failed", {})
