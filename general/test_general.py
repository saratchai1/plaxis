"""Analytical verification, malformed-model and command-line regression checks."""

import json
import subprocess
import sys
import unittest
from math import pi, sqrt
from pathlib import Path
import numpy as np

from general import solve


def example():
    return json.loads(Path(__file__).with_name("column.json").read_text())


def coupled(n, t, steps):
    a = example()
    a.update(
        analysis="consolidation",
        geometry=dict(size=[0.3, 2], cells=[1, n]),
        observations=[[0.15, 2], [0.15, 0]],
        stages=[dict(duration=t, steps=steps)],
    )
    a["materials"][0].update(k=1e-8, storage=1e-8, alpha=0.9)
    a["constraints"].append(dict(face="top", axis="p"))
    return a


class ElasticVerification(unittest.TestCase):
    def test_generalization(self):
        for H, W, E, nu, load in [
            (2.31, 0.78, 15.6e6, 0.27, 31242),
            (4.32, 2.64, 26.5e6, 0.14, 66899),
        ]:
            model = example()
            model.update(
                geometry=dict(size=[W, H], cells=[7, 5]),
                materials=[dict(E=E, nu=nu)],
                loads=[dict(face="top", traction=[0, -load])],
                observations=[[W * 0.66, H * 0.81]],
            )
            result = solve(model)
            self.assertEqual(result["model"], model)
            state = result["states"][0]
            M = E * (1 - nu) / ((1 + nu) * (1 - 2 * nu))
            self.assertAlmostEqual(
                state["observations"][0]["u"][1], -load * H * 0.81 / M, 12
            )
            np.testing.assert_allclose(
                state["stress"][0],
                [-nu * load / (1 - nu), -load, -nu * load / (1 - nu), 0, 0, 0],
                atol=1e-7,
            )
            np.testing.assert_allclose(state["forceBalanceError"], 0, atol=1e-7)

    def test_jointly_loaded_layers(self):
        model = example()
        model["geometry"]["layerIds"] = [0, 0, 0, 1]
        model["materials"] = [dict(E=E, nu=0) for E in (20e6, 5e6)]
        y = solve(model)["states"][0]["observations"][0]["u"][1]
        self.assertAlmostEqual(y, -5e4 * (1.5 / 20e6 + 0.5 / 5e6), 13)

    def test_plane_stress(self):
        model = example()
        model["mode"] = "plane_stress"
        model["constraints"].pop()
        s = solve(model)["states"][0]
        np.testing.assert_allclose(s["stress"][1], [0, -50000, 0, 0, 0, 0], atol=1e-7)
        np.testing.assert_allclose(
            s["strain"][1], [0.00075, -0.0025, 0.00075, 0, 0, 0], atol=1e-12
        )

    def test_axisymmetric(self):
        model = example()
        model["mode"] = "axisymmetric"
        model["constraints"].pop()
        s = solve(model)["states"][0]
        self.assertAlmostEqual(s["volume"], 32 * pi, 11)
        self.assertAlmostEqual(np.sum(s["reactions"], axis=0)[1], 16 * pi * 50000, 6)
        np.testing.assert_allclose(s["stress"][0], [0, -50000, 0, 0, 0, 0], atol=1e-7)

    def test_hex8(self):
        model = example()
        model.update(
            mode="3d",
            geometry=dict(size=[2, 3, 1.2], cells=[3, 3, 2]),
            observations=[[0.71, 3, 0.66]],
        )
        model["constraints"][-1] = dict(face="front", axis="z")
        model["loads"][0]["traction"].append(0)
        s = solve(model)["states"][0]
        self.assertAlmostEqual(s["volume"], 7.2, 12)
        np.testing.assert_allclose(
            s["observations"][0]["u"],
            [0.71 * 0.00075, -0.0075, 0.66 * 0.00075],
            atol=1e-12,
        )
        self.assertAlmostEqual(np.sum(s["reactions"], axis=0)[1], 2.4 * 50000, 7)

    def test_rotated_local_indexing(self):
        model = example()
        model["geometry"] = dict(
            nodes=[[1, 2], [0, 2], [0, 0], [1, 0]], elements=[[0, 1, 2, 3]]
        )
        model["observations"] = [[0.5, 2]]
        s = solve(model)["states"][0]
        self.assertAlmostEqual(s["stress"][0][1], -50000, 8)

    def test_sloping_ground(self):
        model = example()
        model["geometry"] = dict(size=[2, 1], cells=[2, 2], top=[1, 1.1, 1.7])
        model["observations"] = [[1.01, 1.09]]
        s = solve(model)["states"][0]
        self.assertAlmostEqual(s["volume"], 2.45, 12)
        self.assertAlmostEqual(
            np.sum(s["reactions"], axis=0)[1], 50000 * (sqrt(1.01) + sqrt(1.36)), 7
        )
        model["observations"] = [[1.01, 1.11]]
        with self.assertRaises(ValueError):
            solve(model)

    def test_stage_removal_and_exposed_facet(self):
        model = example()
        model.update(
            geometry=dict(size=[4, 2], cells=[1, 2]),
            observations=[[1, 0.2]],
            stages=[
                {},
                dict(
                    inactive=[1],
                    loads=[
                        dict(facets=[dict(element=0, side="top")], traction=[0, -1000])
                    ],
                ),
            ],
        )
        first, last = solve(model)["states"]
        self.assertAlmostEqual(first["volume"], 8)
        self.assertAlmostEqual(last["volume"], 4)
        self.assertAlmostEqual(last["stress"][0][1], -1000)
        self.assertEqual(last["inactive"], [1])
        model["stages"][1].pop("loads")
        with self.assertRaises(ValueError):
            solve(model)

    def test_gravity_and_point(self):
        model = example()
        model["materials"][0]["rho"] = 1820.0
        model["loads"] = [dict(gravity=[0, -9.81]), dict(node=41, force=[0, -3000])]
        s = solve(model)["states"][0]
        self.assertAlmostEqual(
            np.sum(s["reactions"], axis=0)[1], 3000 + 1820 * 9.81 * 8, 7
        )


class TransientVerification(unittest.TestCase):
    def test_darcy_anisotropic(self):
        model = example()
        model.update(
            analysis="seepage",
            materials=[dict(k=[1e-7, 7e-8])],
            constraints=[
                dict(face="left", axis="p", value=9810 * 8),
                dict(face="right", axis="p"),
            ],
            loads=[],
        )
        s = solve(model)["states"][0]
        self.assertAlmostEqual(s["observations"][0]["pressure"], 9810 * 4, 6)
        np.testing.assert_allclose(
            s["flux"], np.tile([-1.0, 0], (32, 1)) * (-2e-7), atol=1e-19
        )
        self.assertLess(abs(s["waterBalanceError"]), 1e-18)

    def test_transient_inflow(self):
        model = example()
        model.update(
            analysis="seepage",
            materials=[dict(k=1e-7, storage=2e-8)],
            constraints=[],
            loads=[dict(face="top", fluxIn=0.00001)],
            stages=[dict(duration=30, steps=5)],
        )
        s = solve(model)["states"][-1]
        self.assertAlmostEqual(s["fluidStorageChange"], 6 * 4e-5, 14)
        self.assertLess(abs(s["waterBalanceError"]), 1e-16)

    def test_consolidation_refinement(self):
        # Fourier series for a singly drained layer under a step surcharge.
        M = 2e7 * (1 - 0.3) / ((1 + 0.3) * (1 - 2 * 0.3))
        S = 1e-8 + 0.9**2 / M
        t = 86400.0
        wave = (np.arange(100) + 0.5) * pi
        p0 = 50000 * 0.9 / (M * S)
        avgP = p0 * np.sum(2 / wave**2 * np.exp(-(wave**2) / 4 * (1e-8 / 9810 / S) * t))
        settlement = (50000 - 0.9 * avgP) * 2 / M
        errors = []
        for n, steps in [(4, 10), (8, 40), (16, 160)]:
            states = solve(coupled(n, t, steps))["states"]
            last = states[-1]
            errors.append(abs(-last["observations"][0]["u"][1] / settlement - 1))
            self.assertLess(max(abs(s["waterBalanceError"]) for s in states), 1e-15)
            self.assertLess(max(abs(s["forceBalanceError"][1]) for s in states), 1e-7)
            for stress in last["totalStress"]:
                self.assertAlmostEqual(stress[1], -50000, 6)
        self.assertGreater(errors[0], errors[1])
        self.assertGreater(errors[1], errors[2])
        self.assertLess(errors[2], 0.002)

    def test_newmark_axial_mode(self):
        # Uniform rod, one end fixed, initial rest. Step traction doubles
        # the static tip motion after one round trip of the wave.
        model = example()
        model.update(
            analysis="dynamic",
            geometry=dict(size=[0.1, 2], cells=[1, 40]),
            materials=[dict(E=20e6, nu=0, rho=2000)],
            observations=[[0, 2]],
            stages=[dict(duration=0.04, steps=240)],
        )
        states = solve(model)["states"]
        self.assertLess(abs(states[-1]["observations"][0]["u"][1] / (-0.01) - 1), 0.02)
        self.assertLess(max(abs(s["forceBalanceError"][1]) for s in states), 1e-6)


class Rejections(unittest.TestCase):
    def test_bad_models(self):
        for patch in [
            dict(units="US"),
            dict(analysis="invented"),
            dict(materials=[dict(E=12, nu=0.5)]),
            dict(loads=[dict(node=-1, force=[0, 1])]),
            dict(constraints=[]),
            dict(geometry=dict(size=[4, 2], cells=[True, 4])),
            dict(task="ambiguous"),
            dict(
                geometry=dict(
                    nodes=[[0, 0], [1, 0], [1, 1], [0, 1]], elements=[[0, 3, 2, 1]]
                )
            ),
            dict(geometry=dict(size=[4, 2], cells=[2000, 1000])),
            dict(stages=[dict(steps=0)]),
        ]:
            with self.subTest(patch=patch):
                with self.assertRaises((ValueError, RuntimeError)):
                    solve({**example(), **patch})

    def test_cli(self):
        p = subprocess.run(
            [sys.executable, "-m", "general"],
            input=json.dumps(example()),
            capture_output=True,
            text=True,
        )
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertTrue(json.loads(p.stdout)["converged"])
        p = subprocess.run(
            [sys.executable, "-m", "general"],
            input='{"x":2,"x":1}',
            capture_output=True,
            text=True,
        )
        self.assertEqual(p.returncode, 2)
        self.assertFalse(json.loads(p.stderr)["converged"])


if __name__ == "__main__":
    unittest.main()
