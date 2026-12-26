"""Synthetic saturated column checks, SI. No field data."""

import json
from pathlib import Path

import numpy as np

from general import solve

from .soil31 import deck

MC = "mohr_coulomb"
HS = "hardening_soil"


def column(law=MC, cells=4):
    model = deck(law, pressure=50000, confined=True)
    mat = model["materials"][0]
    mat.update(alpha=1.0, storage=1e-9, k=1e-7)
    if law == MC:
        mat.update(E=30e6, phi=20.0, c=2000.0, psi=2.0)
    else:
        mat.update(pc=110000.0)
    model.update(
        analysis="soil_consolidation",
        law=law,
        waterLevel=3.0,
        mode="plane_strain",
        geometry={"size": [1, 2], "cells": [1, cells]},
        observations=[[0.5, 2], [0.5, 0]],
    )
    model["constraints"][2] = {"face": "top", "axis": "head", "value": 3.0}
    model["loads"] = [{"face": "top", "traction": [0, -200000]}]
    model["stages"] = [
        {"duration": 5000, "steps": 5, "ramp": True},
        {"duration": 40000, "steps": 8},
        {
            "duration": 30000,
            "steps": 6,
            "constraints": [
                dict(c, value=2.0) if c["axis"] == "head" else c
                for c in model["constraints"]
            ],
        },
        {
            "duration": 50000,
            "steps": 10,
            "ramp": True,
            "loads": [{"face": "top", "traction": [0, -100000]}],
        },
    ]
    return model


def reference(cells, steps):
    model = column(MC, cells)
    model["loads"][0]["traction"][1] = -10000
    mat = model["materials"][0]
    mat.update(c=1e6)
    # Confined modulus for nu=0.2. Single drainage at the top.
    M = 30e6 * 0.8 / (1.2 * 0.6)
    storage = 1 / M + mat["storage"]
    cv = mat["k"] / 9810 / storage
    model["stages"] = [{"duration": 0.25 * 4 / cv, "steps": steps}]
    state = solve(model)["states"][-1]
    lam = (np.arange(100) + 0.5) * np.pi
    modes = 2 * np.exp(-0.25 * lam**2) / lam
    p0 = 10000 / (M * storage)
    bottom = p0 * (modes * (-1.0) ** np.arange(100)).sum()
    settlement = 2 * (10000 - p0 * (modes / lam).sum()) / M
    top, base = state["observations"]
    return {
        "cells": cells,
        "steps": steps,
        "pressureError": abs(base["pressure"] / bottom - 1),
        "settlementError": abs(-top["u"][1] / settlement - 1),
    }


def path(law, cells=4, factor=1):
    model = column(law, cells)
    for stage in model["stages"]:
        stage["steps"] *= factor
    rows = []
    for s in solve(model)["states"]:
        top, base = s["observations"]
        w = s["water"]
        rows.append(
            {
                "time_s": s["time"],
                "stage": s["stage"],
                "settlement_mm": -1000 * top["u"][1],
                "excess_kPa": base["pressure"] / 1000,
                "head_m": top["head"],
                "netIn_m3": w["cumulativeIn"],
                "balance_m3": w["cumulativeChange"] - w["cumulativeIn"],
                "residual": s["relativeResidual"],
            }
        )
    return rows


def sensitivity(base, refined):
    def ends(rows):
        return {r["stage"]: r for r in rows}

    a, b = ends(base), ends(refined)
    return {
        key: max(abs(a[i][key] - b[i][key]) for i in a)
        / max(abs(v[key]) for v in b.values())
        for key in ("settlement_mm", "excess_kPa")
    }


def main():
    series = [reference(n, 2 * n) for n in (4, 8, 16)]
    for key in ("pressureError", "settlementError"):
        if (
            not series[0][key] > series[1][key] > series[2][key]
            or series[-1][key] > 0.005
        ):
            raise ValueError("Column refinement failed")
    report = {"series": series, "paths": {}, "sensitivity": {}}
    for law in (MC, HS):
        base = path(law, 4, 4)
        mesh = path(law, 8, 4)
        time = path(law, 4, 8)
        report["paths"][law] = base
        report["sensitivity"][law] = {
            "mesh": sensitivity(base, mesh),
            "time": sensitivity(base, time),
        }
        for rows in (base, mesh, time):
            if max(abs(r["balance_m3"]) for r in rows) > 1e-10:
                raise ValueError("Cumulative water balance failed")
    raw = json.dumps(report, allow_nan=False, indent=2)
    out = Path("runs")
    out.mkdir(exist_ok=True)
    (out / "soil32.json").write_text(raw + "\n")
    html = Path("web/soil32.html").read_text(encoding="utf-8")
    (out / "soil32.html").write_text(html.replace("__DATA__", raw), encoding="utf-8")
    print(series, report["sensitivity"])


if __name__ == "__main__":
    main()
