import unittest
import numpy as np
from general import solve
from general.mesh import Mesh


class GradedMeshTests(unittest.TestCase):
    def test_axisymmetric_graded_mesh(self):
        result = solve(
            dict(
                units="SI",
                analysis="elastic",
                mode="axisymmetric",
                geometry=dict(axes=[[0, 0.1, 2, 6], [-4, -0.5, 0]], layerIds=[0, 1]),
                materials=[dict(E=10e6, nu=0), dict(E=20e6, nu=0)],
                constraints=[
                    dict(face="bottom", axis="y"),
                    dict(face="left", axis="x"),
                ],
                loads=[dict(face="top", traction=[0, -50000])],
                observations=[[0, 0]],
            )
        )
        state = result["states"][0]
        self.assertAlmostEqual(
            state["observations"][0]["u"][1], -50000 * (3.5 / 10e6 + 0.5 / 20e6)
        )
        self.assertAlmostEqual(
            np.sum(state["reactions"], axis=0)[1], np.pi * 36 * 50000
        )

    def test_cartesian_3d_indexing(self):
        mesh = Mesh(dict(axes=[[0, 0.2, 1], [-10, -2, 0], [0, 0.1, 5]]), "3d", 1)
        self.assertEqual(mesh.ne, 8)
        self.assertEqual(mesh.x[13].tolist(), [0.2, -2, 0.1])
        self.assertEqual(
            mesh.boundary("top").tolist(), [6, 7, 8, 15, 16, 17, 24, 25, 26]
        )

    def test_reject_invalid_input_before_tensor_allocation(self):
        for axes in (
            None,
            [[0, 1]],
            [[0, 1], [1, 2], [1, 2]],
            [[0, 0], [1, 2]],
            [[0, 1], [2, 1]],
            [[0, 1], [1, float("nan")]],
            [[False, 1], [1, 2]],
            [list(range(102))] * 2,
        ):
            with self.assertRaises(ValueError):
                Mesh(dict(axes=axes), "plane_strain", 1)
        with self.assertRaises(ValueError):
            Mesh(dict(axes=[[0, 1], [1, 2]], origin=[0, 0]), "plane_strain", 1)
