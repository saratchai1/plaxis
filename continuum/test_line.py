import math
import unittest
from general import solve


def problem(physics, layers, **kwargs):
    return dict(units="SI", analysis="line", physics=physics, layers=layers, **kwargs)


class LineTests(unittest.TestCase):
    def test_flow(self):
        m = problem(
            "flow",
            [dict(length=1, cells=4, k=1e-5), dict(length=3, cells=6, k=2e-5)],
            constraints={"start": 2, "end": -1},
            observations=[0.5, 3],
            stages=[{}],
        )
        r = solve(m)["states"][0]
        self.assertAlmostEqual(r["observations"][0], 1.4)
        self.assertAlmostEqual(r["observations"][1], -0.4)
        self.assertLess(max(abs(q - 1.2e-5) for q in r["discharge"]), 1e-17)
        self.assertLess(abs(r["imbalance"]), 1e-17)
        for o in [-0.01, 4.1, True]:
            with self.assertRaises(ValueError):
                solve(dict(m, observations=[o]))

    def test_radial(self):
        m = problem(
            "flow",
            [dict(length=29, cells=200, k=2e-4)],
            radius=1,
            thickness=7,
            constraints={"end": 0},
            stages=[dict(inflow=-0.002)],
        )
        r = solve(m)["states"][0]
        self.assertAlmostEqual(
            r["values"][0], -0.002 * math.log(30) / (2 * math.pi * 7 * 2e-4), places=4
        )

    def test_consolidation(self):
        for h, p, k in [(3.3, 50e3, 2e-9), (5, 80e3, 3e-9)]:
            M = 4e6
            t = 0.2 * h * h * 9810 / (M * k)
            model = problem(
                "consolidation",
                [dict(length=h, cells=100, k=k, M=M)],
                constraints={"start": 0},
                stages=[dict(duration=t, steps=800, surcharge=p)],
            )
            r = solve(model)["states"][0]
            expected = 1 - sum(
                2 * math.exp(-0.2 * b * b) / b**2
                for b in [(i + 0.5) * math.pi for i in range(30)]
            )
            self.assertLess(abs(r["settlement"] / (p * h / M) - expected), 0.0002)
            self.assertLess(abs(r["imbalance"]), 1e-11)
            self.assertAlmostEqual(r["absoluteExchange"], r["settlement"], places=10)

    def test_modes(self):
        def modes(n):
            return solve(
                problem(
                    "shear_modes",
                    [dict(length=18, cells=n, Vs=134, rho=2100)],
                    constraints={"end": 0},
                    modes=3,
                )
            )

        coarse, r = modes(200), modes(400)
        for i, f in enumerate(r["frequencyHz"]):
            exact = (2 * i + 1) * 134 / 72
            self.assertLess(
                abs(f - exact), 0.26 * abs(coarse["frequencyHz"][i] - exact)
            )
            self.assertAlmostEqual(f, (2 * i + 1) * 134 / 72, places=3)
        self.assertLess(max(r["relativeResidual"]), 1e-8)

    def test_invalid(self):
        m = problem(
            "flow",
            [dict(length=1, cells=10, k=1e-6)],
            constraints={"start": 1},
            stages=[dict(duration=1)],
        )
        for bad in [
            m,
            dict(m, stages=[dict(inflow=1)]),
            dict(m, units="m/day"),
            dict(m, analysis="unrecognized"),
            dict(m, task="x"),
        ]:
            with self.assertRaises(ValueError):
                solve(bad)
