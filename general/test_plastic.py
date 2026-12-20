"""Material and FEM checks of the associated Drucker-Prager update."""

import unittest
import numpy as np
from general import solve
from general.nonlinear import return_map
from general.system import material


def shear(displacement=0.02, phi=0):
    return dict(
        analysis="plasticity",
        units="SI",
        mode="plane_strain",
        geometry=dict(size=[1, 1], cells=[1, 1]),
        materials=[dict(E=25e6, nu=0.25, c=1e4, phi=phi)],
        constraints=[
            dict(face="left", axis="y"),
            dict(face="right", axis="y"),
            dict(face="bottom", axis="x"),
            dict(face="top", axis="x", value=displacement),
        ],
        observations=[[0.3, 0.3]],
        stages=[dict(steps=4)],
    )


class PlasticTests(unittest.TestCase):
    def test_direct_shear(self):
        # At phi=0, q = sqrt(3) tau = 2c for pure shear.
        s = solve(shear())["states"][-1]
        tau = 20000 / np.sqrt(3)
        self.assertAlmostEqual(s["stress"][0][3], tau, 7)
        self.assertAlmostEqual(s["plasticStrain"][0][3], 0.02 - tau / 1e7, 12)
        self.assertEqual(s["yieldingPoints"], [4])
        self.assertEqual(s["observations"][0]["stress"], s["stress"][0])

    def test_reduction(self):
        s = solve({**shear(), "analysis": "strength_reduction", "factor": 2})["states"][
            -1
        ]
        self.assertAlmostEqual(s["stress"][0][3], 10000 / np.sqrt(3), 7)

    def test_unload(self):
        model = shear()
        bc = [dict(v) for v in model["constraints"]]
        bc[-1]["value"] = 0.0195
        model["stages"].append(dict(constraints=bc))
        previous, last = solve(model)["states"][-2:]
        self.assertAlmostEqual(last["stress"][0][3], 20000 / np.sqrt(3) - 5000, 7)
        np.testing.assert_allclose(
            previous["plasticStrain"], last["plasticStrain"], atol=1e-13
        )

    def test_smooth_tangent(self):
        C = material(dict(E=25e6, nu=0.25), 2, "elastic", "plane_strain")[0]
        trial = np.array([-2e5, 1.4e5, 3.7e4, 4.8e4, -1.5e4, 4.6e4])

        def response(tr):
            return return_map(tr[None], C[None], np.array([0.58]), np.array([1e4]))

        stress, tangent, active = response(trial)
        self.assertTrue(active.all())
        for i in range(6):
            h = C[:, i] * 1e-8
            diff = (response(trial + h)[0] - response(trial - h)[0]) / (2e-8)
            np.testing.assert_allclose(diff[0], tangent[0, :, i], rtol=1e-6, atol=0.01)
        apex = response(np.array([1e5] * 3 + [0.0] * 3))[0]
        np.testing.assert_allclose(apex[0], [1e4 / 0.58] * 3 + [0.0] * 3, rtol=1e-12)

    def test_confined_compression(self):
        model = shear()
        model.update(
            constraints=[
                dict(face="left", axis="x"),
                dict(face="right", axis="x"),
                dict(face="bottom", axis="y"),
            ],
            loads=[dict(face="top", traction=[0, -3e5])],
        )
        last = solve(model)["states"][-1]
        self.assertGreater(len(last["iterations"]), 1)
        self.assertAlmostEqual(last["stress"][0][1], -3e5, 6)
        self.assertAlmostEqual(last["stress"][0][0], -2.8e5, 6)
        self.assertLess(last["forceResidual"], 1e-8)
        self.assertAlmostEqual(
            last["u"][-1][1], -2.8666666666666667e5 / (25e6 / (3 * (1 - 2 * 0.25))), 10
        )

    def test_reject_mechanism(self):
        model = shear()
        model["constraints"].pop()
        model["loads"] = [dict(face="top", traction=[1e6, 0])]
        with self.assertRaisesRegex(ValueError, "Nonconvergence"):
            solve(model)

    def test_axisymmetric_confined_friction(self):
        model = shear(phi=24)
        model.update(
            mode="axisymmetric",
            constraints=[
                dict(face="left", axis="x"),
                dict(face="right", axis="x"),
                dict(face="bottom", axis="y"),
            ],
            loads=[dict(face="top", traction=[0, -3e5])],
        )
        last = solve(model)["states"][-1]
        phi = np.deg2rad(24)
        # Triaxial compression meridian matched by the chosen cone.
        lateral = (3e5 * (1 - np.sin(phi)) - 2e4 * np.cos(phi)) / (1 + np.sin(phi))
        self.assertAlmostEqual(last["stress"][0][1], -3e5, 6)
        self.assertAlmostEqual(last["stress"][0][0], -lateral, 6)
        self.assertAlmostEqual(last["stress"][0][2], -lateral, 6)

    def test_hex8_plasticity(self):
        model = shear()
        model.update(
            mode="3d",
            geometry=dict(size=[1, 1, 1], cells=[1, 1, 1]),
            observations=[[0.5, 0.5, 0.5]],
        )
        model["constraints"] += [
            dict(face="front", axis="z"),
            dict(face="back", axis="z"),
        ]
        last = solve(model)["states"][-1]
        self.assertAlmostEqual(last["stress"][0][3], 20000 / np.sqrt(3), 7)
        self.assertEqual(last["yieldingPoints"], [8])
