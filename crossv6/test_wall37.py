import unittest

import numpy as np

from crossv6.soil33 import wall
from general import solve
from general.flood import WallSystem
from general.localization import shear, zones


class Localization(unittest.TestCase):
    def test_rotation(self):
        np.testing.assert_allclose(
            shear(
                np.array([[1, -1, 0, 0, 0, 0], [0, 0, 0, 2, 0, 0], [2, 2, 2, 0, 0, 0]])
            ),
            [2, 2, 0],
        )

    def test_edge(self):
        m = WallSystem(wall(vertical=2)).m
        values = np.zeros((4, m.ne))
        values[0, 0] = values[1, 9] = 1
        self.assertEqual(len(zones(m, values, 1.3, 0.7, 0.5)["components"]), 2)
        values[0, 8] = 1
        self.assertEqual(len(zones(m, values, 1.3, 0.7, 0.5)["components"]), 1)
        values[:] = 1
        self.assertTrue(zones(m, values, 1.3, 0.7, 0.5)["connected"])
        self.assertFalse(zones(m, values, 1.3, 0.7, 2)["connected"])

    def test_history(self):
        m = wall()
        m["stages"] = m["stages"][:2]
        m.update(
            staticCheck=True,
            failureSearch={
                "maximum": 1.5,
                "step": 0.5,
                "tolerance": 0.05,
                "drift": 0.03,
                "localization": 1e-5,
            },
        )
        r = solve(m)
        row = r["failureSearch"]["trials"][0]
        self.assertTrue(row["accepted"])
        z = row["localization"]
        self.assertEqual(z["pressure"], r["states"][-1]["excessPressure"])
        self.assertEqual(np.shape(z["deltaPlastic"]), (104, 4, 6))
        self.assertGreater(max(z["maxShear"]), 0)
        self.assertIsNone(r["globalFS"])
        self.assertIn("staticReduction", r["states"][-1])
