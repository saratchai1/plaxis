import unittest

import numpy as np

from crossv6.soil32 import HS, MC, column, reference
from general import solve


class PoroTests(unittest.TestCase):
    def test_hydrostatic(self):
        for law in (MC, HS):
            m = column(law)
            m["stages"] = [{"duration": 100, "loads": []}]
            s = solve(m)["states"][0]
            np.testing.assert_allclose(s["u"], 0)
            np.testing.assert_allclose(s["flux"], 0)
            np.testing.assert_allclose(s["head"], 3)
            self.assertEqual(s["observations"][1]["porePressure"], 29430.0)
            self.assertAlmostEqual(s["totalStress"][0][1], -50000 - 9810 * 2.75)

    def test_sudden_sealed_load(self):
        for mode in ("plane_strain", "axisymmetric", "3d"):
            m = column()
            m["mode"] = mode
            m["constraints"].pop(2)
            if mode == "3d":
                m["geometry"] = {"size": [1, 2, 1], "cells": [1, 3, 1]}
                m["constraints"].extend(
                    {"face": f, "axis": "z"} for f in ("front", "back")
                )
                m["observations"] = [[0.5, 2, 0.5]]
            mat = m["materials"][0]
            mat.update(alpha=0.8, storage=2e-9)
            m["stages"] = [
                {
                    "duration": 500,
                    "loads": [
                        {
                            "face": "top",
                            "traction": [0, -10000] + ([0] if mode == "3d" else []),
                        }
                    ],
                }
            ]
            s = solve(m)["states"][0]
            strain = 10000 / (30e6 * 0.8 / 0.72 + 0.8**2 / 2e-9)
            np.testing.assert_allclose(s["pressure"], 0.8 * strain / 2e-9)
            self.assertAlmostEqual(s["observations"][0]["u"][1], -2 * strain)
            self.assertAlmostEqual(s["water"]["contentChange"], 0)

    def test_steady_recharge(self):
        for law in (MC, HS):
            m = column(law)
            m["materials"][0]["k"] = [1e-6, 1e-7]
            m["stages"] = [
                {
                    "duration": 1e6,
                    "steps": 5,
                    "loads": [{"face": "bottom", "fluxIn": 1e-8}],
                }
            ]
            s = solve(m)["states"][-1]
            np.testing.assert_allclose(np.array(s["flux"])[:, 1], 1e-8, rtol=1e-6)
            self.assertAlmostEqual(s["observations"][1]["head"], 3.2, places=6)
            self.assertAlmostEqual(s["water"]["prescribedIn"], -0.002, places=8)

    def test_drainage_switch(self):
        m = column()
        m["stages"] = [
            {
                "duration": 100,
                "constraints": [c for c in m["constraints"] if c["axis"] != "head"],
            },
            {"duration": 1e5, "steps": 10},
        ]
        first, *_, last = solve(m)["states"]
        self.assertGreater(min(first["pressure"]), 1.9e5)
        self.assertLess(max(last["pressure"]), 100)
        self.assertLess(last["water"]["cumulativeIn"], 0)

    def test_plastic_paths(self):
        for law in (MC, HS):
            result = solve(column(law))
            self.assertFalse(result["designApproval"])
            states = result["states"]
            self.assertGreater(max(states[-1]["shearHistory"]), 0)
            if law == HS:
                self.assertGreater(max(states[-1]["capPressure"]), 110000)
            settlement = [-s["observations"][0]["u"][1] for s in states]
            self.assertLess(settlement[4], settlement[12])
            self.assertGreater(settlement[18], settlement[12])
            self.assertLess(settlement[-1], settlement[18])
            self.assertAlmostEqual(states[18]["observations"][0]["head"], 2)
            for s in states:
                self.assertLessEqual(s["relativeResidual"], 1e-8)
                w = s["water"]
                self.assertLess(abs(w["cumulativeChange"] - w["cumulativeIn"]), 1e-11)

    def test_series(self):
        for key, v in reference(8, 16).items():
            if key.endswith("Error"):
                self.assertLess(v, 0.011)

    def test_guards(self):
        for edit in ({"duration": 0}, {"steps": True}, {"ramp": 1}):
            m = column()
            m["stages"][0].update(edit)
            with self.assertRaises(ValueError):
                solve(m)
        m = column()
        m["constraints"].append({"face": "top", "axis": "p", "value": 100})
        with self.assertRaisesRegex(ValueError, "Conflicting"):
            solve(m)

    def test_sealed_rigid_void(self):
        m = column(cells=1)
        m["materials"][0]["storage"] = 0
        m["constraints"][2] = {"face": "top", "axis": "y"}
        with self.assertRaisesRegex(ValueError, "Stage 0, step 1"):
            solve(m)
