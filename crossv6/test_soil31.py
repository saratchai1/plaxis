"""Round 31 drained FEM and material-point regressions."""

import unittest

import numpy as np

from crossv6.soil31 import check_cell, check_oedometer, deck, point_deck, strip_history
from general import solve
from general.mesh import Mesh
from general.soil import SoilFEM
from mechanics.point import tensor
from mechanics.soil import History, Soil

HS = "hardening_soil"
MC = "mohr_coulomb"


class SoilTests(unittest.TestCase):
    def test_triaxial_meridians(self):
        for name in (MC, HS):
            for pressure in (50000.0, 100000.0, 200000.0):
                with self.subTest(name=name, p=pressure):
                    self.assertLess(check_cell(name, pressure, 8)["maxError_Pa"], 0.1)

    def test_cohesionless_linear_pressure_scaling(self):
        for phi in (20.0, 25.0, 30.0, 35.0, 40.0):
            law = Soil(HS, deck()["materials"][0] | {"c": 0.0, "phi": phi, "m": 1.0})
            self.assertGreater(law.alpha2, 0.0)
            self.assertAlmostEqual(law.weight(2.0e5), 2.0)
            q = law.surface(1.0e5, 0.001)
            self.assertAlmostEqual(law.surface(2.0e5, 0.001), 2 * q)

    def test_oedometer_calibration(self):
        self.assertAlmostEqual(check_oedometer()["K0"], 0.5, places=5)

    def test_unload_and_reload(self):
        history = solve(point_deck())["history"]
        peak, low, again = history[19], history[25], history[31]
        self.assertAlmostEqual(
            peak["effective"][2] - low["effective"][2], 0.0006 * 90e6, places=4
        )
        np.testing.assert_allclose(peak["effective"], again["effective"], atol=0.001)
        self.assertAlmostEqual(peak["shearHistory"], again["shearHistory"], places=10)
        self.assertGreater(history[-1]["shearHistory"], peak["shearHistory"])

    def test_cap_and_exponential_limit(self):
        for m in (0.0, 0.5, 1.0):
            law = Soil(HS, deck()["materials"][0] | {"m": m, "pc": 120000.0})
            stress, h, dp, _, err = law.update(
                [1e5] * 3 + [0.0] * 3, [0.002] * 3 + [0.0] * 3
            )
            self.assertGreater(h.cap_strain, 0.0)
            self.assertAlmostEqual(h.cap_strain, dp[:3].sum(), places=10)
            self.assertLess(err, 1e-9)
            np.testing.assert_allclose(stress[:3], law.pc(h.cap_strain), rtol=1e-9)
            _, unloaded, _, _, _ = law.update(stress, [-1.0e-5] * 3 + [0.0] * 3, h)
            self.assertEqual(unloaded, h)

    def test_nonassociated_mc(self):
        old = np.array([1e5] * 3 + [0.0] * 3)
        for psi in (0.0, 10.0):
            law = Soil(MC, deck(MC)["materials"][0] | {"psi": psi})
            s, h, dp, _, _ = law.update(old, [0, 0, 0, 0.006, 0, 0])
            minor, _, major = np.linalg.eigvalsh(tensor(s))
            self.assertAlmostEqual(0.5 * major - 1.5 * minor, 5000 * 3**0.5, places=5)
            self.assertAlmostEqual(
                sum(dp[:3]), -2 * np.sin(np.radians(psi)) * h.gamma, places=10
            )
            self.assertGreater(s @ dp, 0.0)

    def test_tangent_mixed_and_edges(self):
        old = np.array([1e5] * 3 + [0.0] * 3)
        for name in (MC, HS):
            mat = deck(name)["materials"][0] | {"psi": 5.0}
            if name == HS:
                mat.update(pc=180000.0)
            law = Soil(name, mat)
            for de in (
                [0, 0, 0.01, 0, 0, 0],
                [0, 0, 0, 0.01, 0, 0],
                [0.002, 0.003, 0.006, 0.001, 0.0, 0.0],
            ):
                s, h, dp, C, _ = law.update(old, de)
                fd = np.column_stack(
                    [
                        (
                            law.update(old, de + d, tangent=False)[0]
                            - law.update(old, de - d, tangent=False)[0]
                        )
                        / 2e-8
                        for d in 1e-8 * np.eye(6)
                    ]
                )
                self.assertLess(np.linalg.norm(C - fd) / np.linalg.norm(fd), 1e-5)
                if name == HS and de[2]:
                    self.assertGreater(h.cap_strain, 0.0)
                    self.assertGreater(h.gamma, 0.0)
                    self.assertGreater(s @ dp, 0.0)

    def test_no_trial_leak(self):
        model = deck(confined=True)
        fem = SoilFEM(Mesh(model["geometry"], model["mode"], 1), model)
        u = np.zeros(fem.m.width)
        u[1::2] = -0.006 * fem.m.x[:, 1]
        a = fem.evaluate(u, True)
        fem.evaluate(u / 3, False)
        b = fem.evaluate(u, True)
        np.testing.assert_array_equal(a[1], b[1])
        self.assertTrue(a[2].all())
        self.assertTrue(all(v == History() for v in fem.hist.flat))
        self.assertEqual(abs(fem.ep).max(), 0.0)

    def test_hex8_simple_shear_and_reversal(self):
        for kind in (MC, HS):
            m = deck(kind)
            bc = [
                {"face": f, "axis": d}
                for f, d in (
                    ("left", "y"),
                    ("right", "y"),
                    ("front", "z"),
                    ("back", "z"),
                    ("bottom", "x"),
                )
            ]
            m.update(
                mode="3d",
                geometry={"size": [1, 1, 1], "cells": [1, 1, 1]},
                observations=[[0.5] * 3],
                stages=[
                    {
                        "constraints": bc + [{"face": "top", "axis": "x", "value": x}],
                        "steps": 3,
                    }
                    for x in (0.006, -0.006)
                ],
            )
            a = solve(m)["states"]
            self.assertGreater(a[2]["stress"][0][3], 0.0)
            self.assertLess(a[-1]["stress"][0][3], 0.0)
            self.assertGreater(a[-1]["shearHistory"][0], a[2]["shearHistory"][0])
            self.assertEqual(a[-1]["yieldingPoints"], [8])

    def test_strip_force_and_plasticity(self):
        for kind in (MC, HS):
            rows = strip_history(kind, 3)
            self.assertGreater(rows[2]["settlement_mm"], rows[5]["settlement_mm"])
            self.assertGreater(rows[5]["settlement_mm"], 0.0)

    def test_bad_inputs_and_tensile_domain(self):
        m = deck()
        for patch in [
            {"m": True},
            {"Rf": 1.0},
            {"EurRef": 4e7},
            {"EoedRef": 1.0e10},
            {"pc": 100.0},
            {"psi": 31.0},
            {"phi": 0.0},
            {"extra": 1},
        ]:
            with self.assertRaises(ValueError):
                solve(m | {"materials": [m["materials"][0] | patch]})
        with self.assertRaises(ValueError):
            solve(m | {"mode": "plane_stress"})
        with self.assertRaises(ValueError):
            solve(point_deck() | {"pc": 50000.0})
        with self.assertRaises(ValueError):
            Soil(HS, m["materials"][0]).update(
                [1e5] * 3 + [0.0] * 3, [-0.02] * 3 + [0.0] * 3
            )
