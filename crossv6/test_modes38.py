import unittest

import numpy as np
from scipy.sparse import diags

from general.wall_search import work_mode


class WorkModes(unittest.TestCase):
    def test_sparse_reference(self):
        for off in (0.3, 1.2):
            a = diags([-off, 2.0, -off], [-1, 0, 1], shape=(620, 620))
            r = work_mode(a)
            self.assertEqual(r["modeSolver"], "sparse")
            self.assertAlmostEqual(
                r["minWork"], 1 - off * np.cos(np.pi / 621), places=9
            )
            self.assertAlmostEqual(
                r["minWork"], work_mode(a.toarray())["minWork"], places=9
            )
            self.assertLess(r["modeResidual"], 1e-7)

    def test_two_pairs(self):
        from general.adaptive import changes

        def record(x):
            return {
                "checks": [
                    {
                        "stage": 2,
                        "time": 1,
                        "crestUx": x,
                        "baseUplift": 1,
                        "lower": 1,
                        "upper": 1.002,
                    }
                ]
            }

        self.assertFalse(changes([record(1), record(1)])["withinOnePercent"])
        self.assertTrue(
            changes([record(1), record(1.004), record(1.006)])["withinOnePercent"]
        )
        self.assertFalse(
            changes([record(0.9), record(1), record(1)])["withinOnePercent"]
        )
