"""Independent Signorini tests for the rigid-plane contact formulation."""

from copy import deepcopy
from itertools import product
import json
from pathlib import Path
import unittest

import numpy as np
from skfem import Basis, MeshQuad, ElementQuad1, ElementVector, asm
from skfem.models.elasticity import linear_elasticity, lame_parameters

from general import solve


def patch():
    path = Path(__file__).parents[1] / "examples" / "v7-contact.json"
    return json.loads(path.read_text())


def skew():
    m = patch()
    m.pop("observations")
    m["geometry"].update(cells=[3, 2], top=[1.999, 2, 1.997, 1.998])
    m["stages"] = [
        dict(advance=stroke, loads=[dict(node=9, force=[0, load])])
        for stroke, load in [(0.002, 1e5), (0.004, 5e5), (0.004, -1e5)]
    ]
    return m


def exhaustive_reference(model):
    """Independent Q4 assembly and enumeration of all 16 possible contact sets."""
    x = np.array(
        [
            [4 * i / 3, y * j / 2]
            for j in range(3)
            for i, y in enumerate(model["geometry"]["top"])
        ]
    )
    cells = np.array([[k, k + 1, k + 5, k + 4] for k in (0, 1, 2, 4, 5, 6)])
    basis = Basis(
        MeshQuad(x.T, cells.T, sort_t=False), ElementVector(ElementQuad1()), intorder=2
    )
    K = asm(linear_elasticity(*lame_parameters(2e7, 0.25)), basis).toarray()
    normal = np.arange(17, 24, 2)
    for stage in model["stages"]:
        f = np.zeros(24)
        f[19] = stage["loads"][0]["force"][1]
        bound = 2.001 - x[8:, 1] - stage["advance"]
        candidates = []
        for mask in product([False, True], repeat=4):
            locked = np.array(mask)
            free = np.ones(24, dtype=bool)
            free[[0, 6, 8, 14, 16, 22, 1, 3, 5, 7]] = False
            free[normal[locked]] = False
            u = np.zeros(24)
            u[normal[locked]] = bound[locked]
            u[free] = np.linalg.solve(K[free][:, free], (f - K @ u)[free])
            pressure_force = (f - K @ u)[normal]
            if (u[normal] <= bound + 1e-12).all() and (pressure_force >= -1e-7).all():
                candidates.append((u, pressure_force))
        assert len(candidates) == 1, "Reference should be unique for this fixture"
        yield candidates[0]


class RigidContact(unittest.TestCase):
    def test_q4_loading_unloading_and_liftoff(self):
        model = patch()
        original = deepcopy(model)
        result = solve(model)
        self.assertEqual(model, original)
        self.assertEqual(result["model"], original)
        self.assertTrue(result["converged"])
        self.assertEqual(len(result["states"]), 4)
        for s, depth in zip(result["states"], [0, 0.003, 0.001, 0]):
            c = s["contact"]
            # Constrained modulus 24 MPa, height 2 m, width 4 m.
            pressure = 24e6 * depth / 2
            self.assertAlmostEqual(c["resultant"], 4 * pressure, 7)
            self.assertEqual(c["active"], [bool(depth)] * 9)
            self.assertAlmostEqual(s["observations"][0]["u"][1], -depth, 13)
            np.testing.assert_allclose(
                np.asarray(s["stress"])[:, 1], -pressure, atol=1e-7
            )
            np.testing.assert_allclose(
                c["compression"],
                pressure * np.array([0.25] + [0.5] * 7 + [0.25]),
                atol=1e-7,
            )
            np.testing.assert_allclose(c["gap"], 0 if depth else 0.001, atol=1e-13)
            np.testing.assert_allclose(s["forceBalanceError"], 0, atol=1e-7)
            np.testing.assert_allclose(s["momentBalanceError"], 0, atol=1e-7)

    def test_skew_patch_against_independent_enumeration(self):
        m = skew()
        ss = solve(m)["states"]
        # First stage requires releasing a tensile node. Second needs new contacts.
        self.assertGreater(ss[0]["contact"]["history"][0]["trialTension"], 0)
        self.assertGreater(ss[1]["contact"]["history"][0]["trialPenetration"], 0)
        for s, (u, forces) in zip(ss, exhaustive_reference(m), strict=True):
            c = s["contact"]
            np.testing.assert_allclose(np.ravel(s["u"]), u, atol=1e-12, rtol=1e-10)
            np.testing.assert_allclose(c["compression"], forces, atol=1e-7, rtol=1e-10)
            self.assertLess(s["relativeResidual"], 1e-10)
            for key in ("maxTension", "maxPenetration", "maxComplementarityError"):
                self.assertLess(c[key], 1e-10)
            np.testing.assert_allclose(s["momentBalanceError"], 0, atol=1e-7)

    def test_h8_indenter_free_lateral_strains(self):
        model = patch()
        model.update(
            mode="3d",
            geometry=dict(size=[3, 2, 1.5], cells=[4, 3, 2]),
            observations=[[3, 2, 1.5]],
        )
        model["constraints"][-1] = dict(face="front", axis="z")
        s = solve(model)["states"][1]
        self.assertAlmostEqual(s["contact"]["resultant"], 20e6 * 0.003 / 2 * 4.5, 6)
        np.testing.assert_allclose(
            s["observations"][0]["u"], [0.001125, -0.003, 0.0005625], atol=1e-12
        )
        r = np.array(s["reactions"])[s["contact"]["nodes"]]
        np.testing.assert_allclose(r[:, [0, 2]], 0, atol=1e-7)
        np.testing.assert_allclose(s["momentBalanceError"], 0, atol=1e-7)

    def test_negative_normal_and_layer_compliance(self):
        model = patch()
        model["constraints"][0]["face"] = "top"
        model["contact"]["face"] = "bottom"
        model["materials"].append(dict(E=10e6, nu=0.25))
        model["geometry"]["layerIds"] = [0, 0, 1, 1]
        s = solve(model)["states"][1]
        c = s["contact"]
        self.assertEqual(c["normal"], [0.0, -1.0])
        pressure = 0.003 / (1 / 24e6 + 1 / 12e6)
        self.assertAlmostEqual(c["resultant"], 4 * pressure, 6)
        self.assertAlmostEqual(
            sum(np.array(s["reactions"])[c["nodes"], 1]), 4 * pressure, 6
        )

    def test_plane_stress_side_wall(self):
        m = patch()
        m.update(mode="plane_stress", contact=dict(face="left", gap=0.001))
        m["constraints"].pop(1)
        s = solve(m)["states"][1]
        self.assertEqual(s["contact"]["normal"], [-1, 0])
        self.assertAlmostEqual(s["contact"]["resultant"], 0.003 / 4 * 20e6 * 2, 6)

    def test_partial_footprint(self):
        m = patch()
        m["contact"]["nodes"] = [41, 40, 39]
        s = solve(m)["states"][1]
        c = s["contact"]
        self.assertEqual(c["nodes"], [41, 40, 39])
        self.assertGreater(min(c["compression"]), 0)
        self.assertAlmostEqual(c["compression"][0], c["compression"][-1], 6)
        self.assertAlmostEqual(s["reactions"][37][1], 0, 8)
        self.assertGreater(s["u"][37][1], -0.003)

    def test_midstrip_refinement(self):
        reactions = []
        for nx in (8, 16, 32, 64):
            model = patch()
            model["geometry"]["cells"] = [nx, nx // 2]
            top = nx // 2 * (nx + 1)
            model["contact"]["nodes"] = list(
                range(top + 3 * nx // 8, top + 5 * nx // 8 + 1)
            )
            model["stages"] = [dict(advance=0.004)]
            state = solve(model)["states"][0]
            self.assertTrue(all(state["contact"]["active"]))
            self.assertLess(state["relativeResidual"], 1e-10)
            reactions.append(state["contact"]["resultant"])
        diff = np.abs(np.diff(reactions))
        self.assertTrue(np.all(diff[1:] < diff[:-1]))
        self.assertLess(diff[-1] / reactions[-1], 0.02)

    def test_force_driven_contact_and_release(self):
        # Upward traction expands the layer toward a fixed ceiling until it
        # reaches 1 mm. Above 12 kPa, additional traction transfers to the stop.
        model = patch()
        model["loads"] = [dict(face="top", traction=[0, 18e3])]
        model["stages"] = [
            {},
            dict(loads=[]),
            dict(loads=[dict(face="top", traction=[0, 6e3])]),
        ]
        closed, lifted, partial = solve(model)["states"]
        self.assertAlmostEqual(closed["contact"]["resultant"], 4 * (18e3 - 12e3), 6)
        self.assertEqual(lifted["contact"]["resultant"], 0)
        np.testing.assert_allclose(lifted["contact"]["gap"], 0.001, atol=1e-12)
        np.testing.assert_allclose(partial["contact"]["gap"], 0.0005, atol=1e-12)
        self.assertEqual(partial["contact"]["resultant"], 0)

    def test_nonconvergence_cannot_be_returned(self):
        m = skew()
        m["stages"].insert(0, {"advance": 0})
        m["maxIterations"] = 1
        with self.assertRaisesRegex(ValueError, "failed to converge"):
            solve(m)

    def test_contact_domain_guards(self):
        for field, value in [
            ("contact", None),
            ("contact", dict(face="top", gap=-0.0001)),
            ("contact", dict(face="top", gap=float("nan"))),
            ("contact", dict(face="top", nodes=[0])),
            ("contact", dict(face="top", nodes=[40, 40])),
            ("contact", dict(face="top", nodes=[True])),
            ("contact", dict(face="top", friction=0.3)),
            ("contact", dict(face="left")),
            ("contact", dict(face="back")),
            ("constraints", [dict(face="left", axis="x")]),
            ("mode", "axisymmetric"),
            ("maxIterations", True),
            ("stages", [dict(advance=False)]),
            ("stages", [dict(duration=1)]),
            ("stages", [dict(advance=0.1)] * 101),
            ("stages", []),
            ("loads", [dict(face="top", fluxIn=1)]),
        ]:
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                solve(dict(patch(), **{field: value}))
