"""Rebuild the Round 33 evidence. Run from the repository root."""

import csv
import hashlib
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .soil33 import cell, compression, main, study, wall_case

ROOT = Path("runs/soil33")
NAMES = [
    "low",
    "mid",
    "high",
    "coarse",
    "fine",
    "finer",
    "maxmesh",
    "time",
    "wide",
    "wider",
    "friction",
    "stiff",
]


def write_csv(name, rows):
    with (ROOT / name).open("w", newline="", encoding="utf-8-sig") as f:
        out = csv.DictWriter(f, fieldnames=rows[0])
        out.writeheader()
        out.writerows(rows)


def digest(model):
    return hashlib.sha256(
        json.dumps(model, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def report():
    cells = json.loads((ROOT / "cells.json").read_text())
    fit = json.loads((ROOT / "fit.json").read_text())
    if len(cells) != 15 or len(fit) != 5:
        raise ValueError("Incomplete CU or oedometer study")
    sample = []
    for i, r in enumerate(cells):
        hole, p = i // 3 + 1, [50, 100, 200][i % 3]
        if (
            digest(cell(hole, p)) != r["sha256"]
            or abs(r["peak_kPa"] - r["limit_kPa"]) > 1e-4
            or abs(r["coarse_peak_kPa"] - r["peak_kPa"]) > 1e-4
        ):
            raise ValueError("CU replay mismatch")
        sample.append(
            {
                "hole": hole,
                "pressure_kPa": p,
                "estimated_peak_kPa": r["peak_plot_kPa"],
                "model_kPa": r["peak_kPa"],
                "fitted_kPa": fit[hole - 1]["cuPeaks"][i % 3],
            }
        )
    write_csv("strength.csv", sample)
    write_csv(
        "curves.csv",
        [
            {
                "hole": r["hole"],
                "pressure_kPa": r["p_kPa"],
                "strain_pct": y[0],
                "q_kPa": y[1],
                "excess_kPa": y[2],
                "pc_kPa": y[3],
            }
            for r in cells
            for y in r["path"]
        ],
    )
    write_csv(
        "compression.csv",
        [
            dict(
                hole=r["hole"],
                **r["fit"],
                e160_plot=r["e160Plot"],
                e160_fit=r["fitPath"][0],
                e320_fit=r["fitPath"][1],
                e80_unloaded_fit=r["fitPath"][3],
            )
            for r in fit
        ],
    )
    walls = []
    monthly = []
    for name in NAMES:
        r = json.loads((ROOT / (name + ".json")).read_text())
        m = study(name)
        if r["sha256"] != digest(m) or r["model"] != m or r["designApproval"]:
            raise ValueError("Stale wall study")
        ends = {s["stage"]: s for s in r["states"]}
        if len(ends) != 6 or len(r["states"]) != sum(v["steps"] for v in m["stages"]):
            raise ValueError("Incomplete wall path")
        err = max(abs(s["water"]["cumulativeError"]) for s in r["states"])
        if err > 1e-8 or any(s["iterations"][-1] > 1e-8 for s in r["states"]):
            raise ValueError("Wall conservation or convergence guard")
        for month in range(1, 5):
            s = ends[month + 1]
            lim = s.get("staticReduction", {})
            if (month == 4 or name in ("low", "mid", "high")) and not lim:
                raise ValueError("Missing reduction interval")
            row = {
                "case": name,
                "elements": len(r["mesh"]["elements"]),
                "month": month,
                "depth_m": s["head"],
                "crest_mm": 1000 * s["crestUx"],
                "flood_only_mm": 1000 * (s["crestUx"] - ends[0]["crestUx"]),
                "soil_max_abs_ux_mm": 1000 * max(abs(u[0]) for u in s["displacement"]),
                "stem_M_kNm_m": s["stemMoment"] / 1000,
                "stem_V_kN_m": s["stemShear"] / 1000,
                "max_opening_mm": 1000 * max(s["contactOpening"]),
                "static_low": lim.get("lower"),
                "static_high": lim.get("upper"),
                "max_water_error_m3": err,
                "drained_m3": sum(
                    a["water"]["leftOut"]
                    for a in r["states"]
                    if 2 <= a["stage"] <= month + 1
                ),
            }
            monthly.append(row)
            if month == 4:
                walls.append(row)
        if name == "high":
            path = r["strengthPath"]
    write_csv("walls.csv", monthly)
    data = {
        "strength": sample,
        "fit": fit,
        "cells": cells,
        "walls": walls,
        "monthly": monthly,
        "reduction": path,
    }
    template = Path("web/soil33.html").read_text(encoding="utf-8")
    raw = json.dumps(data, allow_nan=False)
    (ROOT / "summary.json").write_text(raw)
    (ROOT / "report.html").write_text(
        template.replace("__DATA__", raw), encoding="utf-8"
    )
    print("Verified 15 CU cases, 5 compression fits and", len(walls), "wall histories")


def run():
    ROOT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(max_workers=3) as pool:
        queued = [pool.submit(wall_case, name) for name in NAMES]
        main()
        fits = list(pool.map(compression, range(1, 6)))
        for task in queued:
            task.result()
    (ROOT / "fit.json").write_text(json.dumps(fits, allow_nan=False))
    report()


if __name__ == "__main__":
    run()
