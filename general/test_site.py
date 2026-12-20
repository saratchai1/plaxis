"""Verification of the confined site model using limiting cases and series solutions."""

import copy
import hashlib
import json
from math import exp, pi
from pathlib import Path
import unittest
from unittest.mock import patch

import numpy as np

from general import solve
from general.site import build, solve as site_solve


def example():
    return json.loads(
        (Path(__file__).resolve().parents[1] / "examples/v7-site.json").read_text()
    )


def homogeneous(cells, steps):
    # Nonzero fluid compressibility and non-unit Biot coefficient.
    H, width, E, nu, k, alpha, storage, q = (
        5,
        1.83,
        18e6,
        0.32,
        1.7e-8,
        0.88,
        1.2e-8,
        72000,
    )
    M = E * (1 - nu) / (1 + nu) / (1 - 2 * nu)
    C = storage + alpha**2 / M
    cv = k / (9810 * C)
    T = 0.36
    layer = dict(
        thickness=H, cells=cells, E=E, nu=nu, k=k, alpha=alpha, storage=storage
    )
    model = dict(
        units="SI",
        analysis="site",
        mode="plane_strain",
        width=width,
        nx=1,
        layers=[layer],
        stages=[dict(duration=T * H**2 / cv, steps=steps, surcharge=q)],
    )
    # Drained at y=H, no flow at y=0. Integrate the Fourier series over height.
    modes = [(j + 0.5) * pi for j in range(40)]
    p0 = alpha * q / (M * C)
    mean_p = p0 * sum(2 / b**2 * exp(-b * b * T) for b in modes)
    base_p = p0 * sum(2 * (-1) ** j / b * exp(-b * b * T) for j, b in enumerate(modes))
    s = H * (q - alpha * mean_p) / M
    return model, np.array([s, base_p, width * (alpha * s - storage * H * mean_p)])


def errors(cells, steps):
    model, exact = homogeneous(cells, steps)
    out = solve(model)
    state = out["history"][-1]
    return abs(
        np.array([state["settlement"], state["pressure"], out["cumulativeOutflow"]])
        / exact
        - 1
    )


class SiteTests(unittest.TestCase):
    def test_expanded_deck_and_trace(self):
        model = example()
        deck = build(model)
        self.assertEqual(deck["geometry"]["layerIds"], [0] * 6 + [1] * 4)
        self.assertEqual(deck["geometry"]["axes"][1][6], 4)
        self.assertEqual(deck["stages"][1]["loads"][0]["traction"], [0, -70000])
        self.assertEqual(deck["observations"], [[4.5, 6], [4.5, 0]])
        self.assertEqual(deck["initial"]["pressure"], 0)
        out = solve(model)
        self.assertEqual(out["deckSha256"], solve(deck)["sha256"])
        self.assertEqual(
            out["sha256"],
            hashlib.sha256(
                json.dumps(model, sort_keys=True, separators=(",", ":")).encode()
            ).hexdigest(),
        )
        self.assertFalse(out["designApproved"])
        self.assertTrue(out["converged"])
        self.assertEqual(out["model"], model)
        self.assertEqual(out["mesh"], dict(type="Q4", elements=20, nodes=33, dof=99))
        self.assertEqual([r["stage"] for r in out["history"]], [1] * 8 + [2] * 12)
        self.assertEqual(out["history"][-1]["time"], 40 * 86400)
        model["layers"][0]["E"] *= 2
        self.assertNotEqual(model, out["model"])
        revised = solve(model)
        self.assertNotEqual(out["deckSha256"], revised["deckSha256"])
        self.assertLess(
            revised["history"][-1]["settlement"], out["history"][-1]["settlement"]
        )

    def test_3d_confinement_and_discharge_scaling(self):
        model = example()
        model["nx"] = 3
        plane = solve(model)
        spatial = solve(dict(model, mode="3d", depth=4.37, nz=3))
        self.assertEqual(
            spatial["mesh"], dict(type="H8", elements=90, nodes=176, dof=704)
        )
        for a, b in zip(plane["history"], spatial["history"], strict=True):
            self.assertAlmostEqual(a["settlement"], b["settlement"], 10)
            self.assertAlmostEqual(a["pressure"], b["pressure"], 6)
            self.assertAlmostEqual(a["outflow"] * 4.37, b["outflow"], 10)
            self.assertLess(b["forceBalanceError"], 1e-6)
            self.assertLess(b["waterBalanceError"], 1e-11)
            self.assertLess(b["relativeResidual"], 1e-10)

    def test_drained_layer_settlements(self):
        model = example()
        model["stages"] = [dict(duration=500 * 86400, steps=20, surcharge=56000)]
        out = solve(model)
        drained = []
        for layer in model["layers"]:
            nu = layer["nu"]
            drained.append(
                layer["thickness"]
                * 56000
                * (1 + nu)
                * (1 - 2 * nu)
                / (layer["E"] * (1 - nu))
            )
        np.testing.assert_allclose(out["finalLayerSettlement"], drained, rtol=1e-8)
        self.assertAlmostEqual(out["history"][-1]["settlement"], sum(drained), 9)
        self.assertLess(abs(out["history"][-1]["pressure"]), 1e-3)
        volume = model["width"] * sum(
            s * layer["alpha"] for s, layer in zip(drained, model["layers"])
        )
        self.assertAlmostEqual(out["cumulativeOutflow"], volume, 8)

    def test_stage_split_transfers_state(self):
        a = example()
        a["stages"] = [dict(steps=24, duration=24 * 86400, surcharge=35000)]
        b = dict(
            a,
            stages=[
                dict(steps=n, duration=n * 86400, surcharge=35000) for n in (5, 19)
            ],
        )
        single, split = solve(a), solve(b)
        for key in ["settlement", "pressure", "outflow"]:
            np.testing.assert_allclose(
                [s[key] for s in single["history"]],
                [s[key] for s in split["history"]],
                rtol=1e-10,
            )

    def test_unloading_and_recharge(self):
        model = example()
        model["stages"] = [
            dict(duration=30 * 86400, steps=15, surcharge=q)
            for q in (0, 75000, 30000, 0)
        ]
        h = solve(model)["history"]
        self.assertEqual(h[14]["settlement"], 0)
        self.assertGreater(h[29]["settlement"], h[15]["settlement"])
        self.assertLess(h[30]["settlement"], h[29]["settlement"])
        self.assertLess(h[30]["pressure"], 0)
        self.assertLess(h[30]["outflow"], 0)
        self.assertLess(abs(h[-1]["pressure"]), abs(h[45]["pressure"]))

    def test_reference_and_time_refinement(self):
        diffs = [errors(36, t) for t in (8, 64, 512)]
        for coarse, fine in zip(diffs, diffs[1:]):
            self.assertTrue((fine < coarse / 4).all())
        self.assertLess(diffs[-1].max(), 1e-3)

    def test_reference_and_vertical_refinement(self):
        diffs = [errors(n, 512) for n in (4, 8, 16)]
        for coarse, fine in zip(diffs, diffs[1:]):
            self.assertTrue((fine < coarse).all())
        self.assertLess(diffs[-1].max(), 1e-3)

    def test_layer_interface_order_matters(self):
        model = example()
        normal = solve(model)["history"][7]["settlement"]
        model["layers"].reverse()
        reversed_profile = solve(model)["history"][7]["settlement"]
        self.assertGreater(abs(normal - reversed_profile), 1e-4)

    def test_small_strain_warning(self):
        model = example()
        model["stages"][1]["surcharge"] = 1500000
        self.assertTrue(any("strain" in w for w in solve(model)["warnings"]))

    def test_reject_invalid_scalars_or_unrecognized_fields(self):
        cases = [
            ("site", "nx", True),
            ("site", "width", 0),
            ("site", "depth", 2),
            ("site", "mode", "axisymmetric"),
            ("site", "units", "kPa"),
            ("site", "stages", []),
            ("site", "layers", []),
            ("stages", "steps", 2.0),
            ("stages", "steps", 0),
            ("stages", "duration", -1),
            ("stages", "duration", float("nan")),
            ("stages", "surcharge", -5),
            ("stages", "ramp", True),
            ("layers", "E", float("inf")),
            ("layers", "nu", 0.5),
            ("layers", "thickness", False),
            ("layers", "k", [1e-8, 1e-8]),
            ("layers", "alpha", 0),
            ("layers", "storage", -1),
            ("layers", "cells", 0),
            ("layers", "units", "mm"),
        ]
        for group, key, value in cases:
            m = example()
            target = m if group == "site" else m[group][0]
            target[key] = value
            with (
                self.subTest(group=group, key=key, value=value),
                self.assertRaises(ValueError),
            ):
                build(m)
        m = example()
        with self.assertRaises(ValueError):
            build(dict(m, mode="3d"))
        del m["layers"][0]["storage"]
        with self.assertRaises(ValueError):
            solve(m)

    def test_combined_budget_rejection_before_assembly(self):
        m = example()
        with self.assertRaisesRegex(ValueError, "node limit"):
            build(dict(m, mode="3d", depth=3, nx=15, nz=10))
        m["layers"][0]["cells"] = 150
        m["stages"][0]["steps"] = 800
        with self.assertRaisesRegex(ValueError, "history budget"):
            solve(m)

    def test_reject_bad_balance_and_incomplete_history(self):
        m = example()
        original = solve(build(m))
        for kind in ("failed", "missing", "force", "water", "residual", "nan"):
            run = copy.deepcopy(original)
            s = run["states"][0]
            if kind == "failed":
                run["converged"] = False
            elif kind == "missing":
                run["states"].pop()
            elif kind == "force":
                s["reactions"][0][1] += 50
            elif kind == "water":
                s["fluidReaction"][-1] += 0.002
            elif kind == "residual":
                s["relativeResidual"] = 0.01
            elif kind == "nan":
                s["waterBalanceError"] = float("nan")
            with (
                self.subTest(kind=kind),
                patch("general.solve", return_value=run),
                self.assertRaises(ValueError),
            ):
                site_solve(m)
