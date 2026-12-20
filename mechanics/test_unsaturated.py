import unittest
import json
from pathlib import Path
import numpy as np
from mechanics import solve
from mechanics.unsaturated import hydraulic

BASE = json.loads(
    (Path(__file__).with_name("examples") / "soil_water.json").read_text()
)


def history(**kw):
    return solve({**BASE, **kw})["history"]


def diffusion_error(elements, steps):
    # Positive pressure heads. Exact solution for constant storage and saturated K.
    z = np.linspace(0, 1, elements + 1)
    initial = 1.0 + z + 0.5 * np.sin(np.pi * z)
    exact = 1.0 + z + 0.5 * np.sin(np.pi * z) * np.exp(-0.1 * np.pi**2)
    final = history(
        segments=elements,
        initialHead=initial.tolist(),
        stages=[dict(topHead=1, bottomHead=2, steps=steps, seconds=10)],
    )[-1]
    return np.linalg.norm(exact - final["head"], np.inf)


class FlowTests(unittest.TestCase):
    def test_law_at_air_entry_scale(self):
        h = np.array([-0.5])
        theta, c, k, se = hydraulic(h, 2.0, 2.0, 0.1, 0.45, 1.0e-5)
        self.assertAlmostEqual(se[0], 2 ** (-0.5), places=12)
        self.assertAlmostEqual(theta[0], 0.1 + 0.35 / np.sqrt(2), places=12)
        self.assertAlmostEqual(
            k[0] / 1.0e-5, 2 ** (-0.25) * (1 - 2 ** (-0.5)) ** 2, places=12
        )
        for head in (-10.0, -2.0, -0.7, -0.1, -0.01):

            def prop(s):
                return hydraulic(np.array([s]), 3.0, 1.5, 0.1, 0.4, 1.0e-5)

            d = (prop(head + 1.0e-6)[0] - prop(head - 1.0e-6)[0]) / 2.0e-6
            np.testing.assert_allclose(prop(head)[1], d, rtol=1.0e-7)

    def test_hydrostatic_water_table(self):
        profile = np.linspace(-0.75, 0.25, 21)
        r = history(
            initialHead=profile.tolist(), stages=[dict(seconds=86400, steps=3)]
        )[-1]
        np.testing.assert_allclose(r["head"], profile, atol=1.0e-12)
        self.assertLess(np.max(np.abs(r["flux"])), 1.0e-18)

    def test_unsaturated_gravity_drainage(self):
        r = history(
            n=2, stages=[dict(seconds=1000, steps=1, topHead=-0.5, bottomHead=-0.5)]
        )[-1]
        K = 1.0e-6 * 2 ** (-0.25) * (1 - 2 ** (-0.5)) ** 2
        np.testing.assert_allclose(r["flux"], K, rtol=1.0e-10)
        self.assertAlmostEqual(r["inflow"], 1000 * K, places=12)
        self.assertAlmostEqual(r["outflow"], 1000 * K, places=12)

    def test_infiltration_and_redistribution(self):
        r = history()
        placed = 43200 * 1.0e-7
        self.assertAlmostEqual(sum(v["inflow"] for v in r), placed, places=12)
        self.assertAlmostEqual(sum(v["stored"] for v in r), placed, places=9)
        self.assertEqual(sum(v["outflow"] for v in r), 0.0)
        independent = (
            np.array(r[-1]["waterContent"])
            - hydraulic(np.array([-0.5]), 2.0, 1.8, 0.08, 0.43, 1e-6)[0]
        )
        independent += 0.0001 * (np.array(r[-1]["head"]) + 0.5)
        self.assertAlmostEqual(
            np.sum(independent[1:] + independent[:-1]) / 40, placed, places=9
        )
        self.assertGreater(r[11]["head"][0], r[-1]["head"][0])

        # Stronger wetting front requires bisection. Replaying explicit half
        # steps should reproduce the accepted state without failed-step residue.
        front = {
            **BASE,
            "initialHead": -2,
            "stages": [dict(topHead=0.25, seconds=10000, steps=1)],
        }
        run = solve(front)
        self.assertEqual(len(run["rejected"]), 1)
        accepted = run["history"][0]
        self.assertEqual(accepted["substeps"], 2)
        front["stages"][0]["steps"] = 2
        replay = solve(front)["history"]
        np.testing.assert_allclose(accepted["head"], replay[-1]["head"], atol=1.0e-12)
        self.assertAlmostEqual(
            accepted["inflow"], sum(v["inflow"] for v in replay), places=12
        )
        self.assertLess(abs(accepted["imbalance"]), 1.0e-9)

    def test_saturated_diffusion(self):
        e1 = diffusion_error(10, 20)
        e2 = diffusion_error(20, 80)
        e3 = diffusion_error(40, 320)
        self.assertLess(e3, 0.0005)
        self.assertLess(e2, e1 / 3)
        self.assertLess(e3, e2 / 3)

    def test_invalid_hydraulic_inputs(self):
        for bad in (
            dict(n=1),
            dict(thetaS=0.06),
            dict(ks=-0.01),
            dict(initialHead=[0] * 15),
            dict(stages=[dict(topHead=0.2, infiltration=0, seconds=10)]),
        ):
            with self.assertRaises(ValueError):
                history(**bad)
