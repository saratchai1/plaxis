"""Nava Nakorn Soft Soil screens, SI solver and kPa lab reports."""

import json
from math import log, radians, sin, tan
from pathlib import Path

from general import solve

from .soil31 import deck

# SUT 123456789/7734 pp. 73–79, plots 4.6–4.16. Visual estimates.
# c', phi', e80, e320, e80(unload), CU peaks at initial 50,100,200 kPa.
HOLES = [
    (11, 23.1, 1.10, 0.36, 0.42, [52, 81, 122]),
    (10, 23.9, 1.26, 0.46, 0.52, [50, 79, 116]),
    (12, 20.7, 1.28, 0.59, 0.63, [56, 79, 122]),
    (11, 20.1, 1.23, 0.67, 0.74, [56, 79, 121]),
    (11, 22.3, 1.23, 0.52, 0.61, [45, 81, 133]),
]


def material(hole, p, ocr=1.25):
    c, phi, e0, e1, er, _ = HOLES[hole - 1]
    # Approximate log slopes from the loading and unloading branches,
    # not the inverted indices in table 4.5. No CU peak used here.
    scale = (1 + e0) * log(320 / 80)
    return {
        "c": c * 1000.0,
        "phi": phi,
        "nu": 0.2,
        "initialPressure": p,
        "pc": p * ocr,
        "M": 1.4,
        "lambdaStar": (e0 - e1) / scale,
        "kappaStar": 2 * (er - e1) / scale,
    }


def cell(hole, pressure, steps=40, ocr=1.25):
    p = pressure * 1000.0
    model = deck("mohr_coulomb", pressure=p, axial=0.10, steps=steps)
    model.update(analysis="soil_consolidation", law="soft_soil", waterLevel=1.0)
    model["materials"] = [
        dict(material(hole, p, ocr), alpha=1.0, storage=0.0, k=[5.4e-10, 2.7e-10])
    ]
    model["stages"] = [{"duration": 3600, "steps": steps, "ramp": True}]
    return model


def run_cell(hole, p, steps=40, ocr=1.25, params=None):
    m = cell(hole, p, steps, ocr)
    m["materials"][0].update(params or {})
    r = solve(m)
    path = []
    for s in r["states"]:
        xx, yy, zz = s["stress"][0][:3]
        q = (xx - yy) / 1000
        u = sum(s["pressure"]) / 4000
        if (
            abs(s["water"]["cumulativeChange"]) > 1e-10
            or abs(xx - zz) > 0.01
            or abs(xx / 1000 - u + p) > 1e-4
        ):
            raise ValueError("CU balance failed")
        path.append([s["time"] / 360, q, u, s["capPressure"][0] / 1000])
    a = m["materials"][0]
    phi = radians(a["phi"])
    slope = 6 * sin(phi) / (3 - sin(phi))
    shift = a["c"] / 1000 / tan(phi)
    beta = 1 - a["kappaStar"] / a["lambdaStar"]
    ratio = (a["pc"] / 1000 + shift) / (p + shift)
    # At constant volume, P/P0 = (initial cap ratio / final ratio)^beta.
    limit = (
        slope * (p + shift) * min(1.0, (ratio / (1 + (slope / a["M"]) ** 2)) ** beta)
    )
    return {
        "hole": hole,
        "p_kPa": p,
        "steps": steps,
        "ocr": ocr,
        "peak_kPa": max(row[1] for row in path),
        "limit_kPa": limit,
        "peak_plot_kPa": HOLES[hole - 1][-1][[50, 100, 200].index(p)],
        "sha256": r["sha256"],
        "path": path,
    }


def main():
    folder = Path("runs/soil33")
    folder.mkdir(parents=True, exist_ok=True)
    results = []
    for i in range(1, 6):
        for p in (50, 100, 200):
            a = run_cell(i, p, 20)
            b = run_cell(i, p, 40)
            b["coarse_peak_kPa"] = a["peak_kPa"]
            b["parameters"] = material(i, p * 1000.0)
            print(
                i,
                p,
                b["peak_plot_kPa"],
                round(b["peak_kPa"], 3),
                round(b["limit_kPa"], 3),
                flush=True,
            )
            results.append(b)
    (folder / "cells.json").write_text(json.dumps(results, indent=2, allow_nan=False))


def wall(head=1.4, side=4, base=4, vertical=1, reach=20.0, steps=2):
    clay = material(3, 1e5)
    clay.update(law="soft_soil", c=10000.0, phi=22.0)
    layers = []
    for bottom, weight, kind in zip(
        [4.0, 11.5, 13.0, 17.5, 19.0, 25.0, 28.0, 30.0],
        [18, 17, 18, 19, 18, 19, 18, 19],
        [0, 1, 2, 3, 2, 3, 2, 4],
    ):
        if kind in (1, 2):
            a = dict(clay, pc=125000.0 if kind == 1 else 156000.0)
            if kind == 2:
                a.update(c=12000.0, phi=23.0)
        else:
            E, c, phi = [
                (4e6, 30000, 25),
                None,
                None,
                (30e6, 1000, 35),
                (40e6, 1000, 40),
            ][kind]
            a = {
                "law": "mohr_coulomb",
                "c": c,
                "phi": phi,
                "nu": 0.3,
                "E": E,
                "initialPressure": 1e5,
            }
        k = [
            [5.44e-4, 2.67e-4],
            [4.66e-5, 2.33e-5],
            [4.66e-5, 2.33e-5],
            [3.456, 3.456],
            [7.085, 7.085],
        ][kind]
        a.update(alpha=1.0, storage=1e-9, k=[v / 86400 for v in k])
        layers.append(
            {"bottom": bottom, "saturatedWeight": weight * 1000, "material": a}
        )
    return {
        "units": "SI",
        "analysis": "flood_wall",
        "layers": layers,
        "wall": {
            "width": 1.3,
            "depth": 0.7,
            "height": 1.7,
            "E": 25.5e9,
            "area": 0.2,
            "inertia": 6.67e-4,
            "baseThickness": 0.4,
            "unitWeight": 24000.0,
            "kn": 1e8,
            "kt": 5e7,
            "friction": 0.45,
        },
        "mesh": {"reach": reach, "side": side, "vertical": vertical, "base": base},
        "stages": [
            {"head": 0.0, "duration": 90 * 86400, "steps": 3},
            {"head": head, "duration": 86400, "steps": 4, "ramp": True},
        ]
        + [{"head": head, "duration": 30 * 86400, "steps": steps} for _ in range(4)],
    }


def study(name):
    cases = {
        "low": (0.4, 6, 2),
        "mid": (0.9, 6, 2),
        "high": (1.4, 6, 2),
        "time": (1.4, 6, 2),
        "wide": (1.4, 6, 2),
        "wider": (1.4, 6, 2),
        "stiff": (1.4, 6, 2),
        "maxmesh": (1.4, 11, 5),
        "coarse": (1.4, 4, 1),
        "fine": (1.4, 8, 3),
        "finer": (1.4, 10, 4),
        "friction": (1.4, 6, 2),
    }
    h, n, v = cases[name]
    m = wall(h, n, n, v)
    m["staticCheck"] = True
    if name in ("low", "mid", "high"):
        for stage in m["stages"][2:]:
            stage["staticCheck"] = True
    if name == "high":
        m["reduction"] = [1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 7.0]
    if name == "wider":
        m["mesh"]["extension"] = 60.0
    if name == "stiff":
        for key in ["kn", "kt"]:
            m["wall"][key] *= 2
    if name == "wide":
        m["mesh"]["extension"] = 20.0
    if name == "friction":
        m["wall"]["friction"] = 0.3
    if name == "time":
        for s in m["stages"]:
            s["steps"] *= 2
    return m


def wall_case(name):
    folder = Path("runs/soil33")
    folder.mkdir(parents=True, exist_ok=True)
    r = solve(study(name))
    (folder / (name + ".json")).write_text(json.dumps(r, allow_nan=False))
    end = r["states"][-1]
    print(
        name,
        len(r["mesh"]["elements"]),
        end["crestUx"],
        end["staticReduction"]["lower"],
        flush=True,
    )


def oedometer(hole, steps, params=None):
    # High strain screen on a unit cell, prescribed effective vertical load.
    m = deck("mohr_coulomb", pressure=80000.0, confined=True)
    m.update(
        analysis="soft_soil",
        materials=[dict(material(hole, 80000.0, 1.0), **(params or {}))],
    )
    del m["constraints"][2]
    m["stages"] = [
        {
            "steps": steps,
            "loads": [{"face": "top", "traction": [0.0, 80000.0 - target]}],
        }
        for target in [160000.0, 320000.0, 160000.0, 80000.0]
    ]
    r = solve(m)
    e80 = HOLES[hole - 1][2]
    return [e80 + (1 + e80) * s["u"][-1][1] for s in r["states"][steps - 1 :: steps]]


def compression(hole):
    import math

    import numpy as np
    from scipy.optimize import root

    _, _, e0, e1, er, _ = HOLES[hole - 1]
    m = material(hole, 80000.0)

    def params(x):
        k = math.exp(x[0])
        return {"kappaStar": k, "lambdaStar": k + math.exp(x[1])}

    def errors(x):
        _, pred, _, unload = oedometer(hole, 8, params(x))
        return [unload - er, pred - e1]

    x0 = np.log([m["kappaStar"], m["lambdaStar"] - m["kappaStar"]])
    fit = root(errors, x0)
    if not fit.success or np.max(np.abs(fit.fun)) > 1e-5:
        raise ValueError("Compression fit failed")
    values = params(fit.x)
    fine = oedometer(hole, 16, values)
    if max(abs(fine[1] - e1), abs(fine[3] - er)) > 0.005:
        raise ValueError("Compression replay failed")
    return {
        "hole": hole,
        "e80": e0,
        "e320": e1,
        "e80Unload": er,
        "e160Plot": [0.75, 0.87, 1.01, 1.01, 0.91][hole - 1],
        "initialPath": oedometer(hole, 16),
        "fitPath": fine,
        "fit": values,
        "cuPeaks": [
            run_cell(hole, p, 40, params=values)["peak_kPa"] for p in (50, 100, 200)
        ],
    }


if __name__ == "__main__":
    import sys

    if len(sys.argv) == 1:
        main()
    else:
        wall_case(sys.argv[1])
