import unittest
from math import pi
import numpy as np
from general import solve


def sample():
    return dict(
        units="SI",
        analysis="elastic",
        mode="axisymmetric",
        geometry=dict(size=[2, 4], cells=[4, 4]),
        materials=[dict(E=20e6, nu=0.25)],
        constraints=[
            dict(face="bottom", axis="y"),
            dict(face="left", axis="x"),
            dict(face="right", axis="x"),
        ],
        ties=[dict(axis="y", nodes=list(range(20, 25)))],
        loads=[dict(node=20, force=[0, -40000 * pi])],
        observations=[[0, 4], [2, 4]],
    )


class StaticTieTests(unittest.TestCase):
    def test_central_load_confined_column(self):
        # Rigid disk transmits uniform displacement to a confined column.
        # E_oed = E(1-nu)/((1+nu)(1-2nu)) = 24 MPa.
        m = sample()
        state = solve(m)["states"][0]
        dz = -10000 * 4 / 24e6
        np.testing.assert_allclose(np.array(state["u"])[20:25, 1], dz, rtol=1e-12)
        np.testing.assert_allclose(np.array(state["stress"])[:, 1], -10000, rtol=1e-12)
        self.assertAlmostEqual(sum(state["tieForces"][0]), 0, places=7)
        self.assertAlmostEqual(np.sum(state["reactions"], axis=0)[1], 40000 * pi)
        self.assertGreater(max(map(abs, state["tieForces"][0])), 0)

    def test_same_total_load(self):
        m = sample()
        m["ties"][0]["nodes"] = [20, 21, 22]
        a = solve(m)["states"][0]
        m["loads"] = [dict(face="top", range=[0, 1], traction=[0, -40000])]
        b = solve(m)["states"][0]
        np.testing.assert_allclose(a["u"], b["u"], atol=1e-13)
        self.assertGreater(abs(a["u"][22][0]), 1e-8)  # smooth, radial movement free

    def test_reject_overlap_or_invalid_mapping(self):
        for nodes in (
            [20, 21],
            [0, 1],
            [10, 10],
            [1],
            [20, 25],
            [20, False],
            [[5], [6]],
        ):
            m = sample()
            m["ties"].append(dict(nodes=nodes, axis="y"))
            with self.assertRaises(ValueError):
                solve(m)
        for ties in ([], None, [dict(nodes=[20, 21], axis="z")]):
            with self.assertRaises(ValueError):
                solve(dict(sample(), ties=ties))
        with self.assertRaises(ValueError):
            solve(dict(sample(), analysis="dynamic"))
