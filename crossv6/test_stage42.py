import unittest

import numpy as np

from crossv6.soil33 import wall
from general import solve
from general.flood import WallSystem


class Stage(unittest.TestCase):
    def test_surface_resultant(self):
        m = wall()
        sys = WallSystem(m)
        b = sys.base
        b.surcharge = 2000
        force = b.load(0, 0)
        self.assertAlmostEqual(
            force[1 : sys.m.width : 2].sum() + force[sys.m.width + 1 :: 3].sum(),
            -2000 * 21.3,
        )
        self.assertAlmostEqual(force[: sys.m.width : 2].sum(), 0.0)

    def test_ramp_unload(self):
        m = wall()
        m["stages"] = m["stages"][:1] + [
            {"duration": 86400, "head": 0, "surcharge": q, "steps": 2, "ramp": True}
            for q in [1500, 0]
        ]
        r = solve(m)
        self.assertEqual(
            [s["surcharge"] for s in r["states"][-4:]], [750, 1500, 750, 0]
        )
        for s in r["states"]:
            self.assertLess(abs(s["water"]["cumulativeError"]), 1e-8)
            self.assertTrue(np.isfinite(s["settlement"]))
