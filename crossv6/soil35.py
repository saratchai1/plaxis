"""Nava Nakorn multi-stage comparison and leave-one-hole-out cap study."""

import csv
import json
from math import radians, sin, tan
from pathlib import Path
from statistics import mean

from scipy.optimize import minimize_scalar

from general import solve

from .soil33 import HOLES
from .soil34 import cu

ROOT = Path("runs/soil35")
EXAMPLE = Path("examples/v7-adaptive-wall.json")
# SUT thesis, p. 87 figures 4.28 through 4.31, Type 3.
MONTHS = (6.730, 6.692, 6.657, 6.717)
PRESSURES = (50, 100, 200)


def slope(a):
    s = sin(radians(a["phi"]))
    return 6 * s / (3 - s)


def plateau(a, p):
    """Constant-volume intersection after drained preparation, in kPa."""
    shift = a["c"] / 1000 / tan(radians(a["phi"]))
    cap = max(p, a["pc"] / 1000)
    ratio = (cap + shift) / (p + shift)
    beta = 1 - a["kappaStar"] / a["lambdaStar"]
    s = slope(a)
    return s * (p + shift) * min(1.0, (ratio / (1 + (s / a["M"]) ** 2)) ** beta)


def fit(training):
    # Fit a common M across the four training holes.
    # The excluded hole supplies no peak measurement to this optimizer.
    def mse(M):
        return mean((plateau(dict(a, M=M), p) - q) ** 2 for a, p, q in training)

    opt = minimize_scalar(mse, bounds=(1.01, 2.5), method="bounded")
    if not opt.success:
        raise ValueError(opt.message)
    return float(opt.x)


def samples(exclude):
    return [
        (cu(i, p)["material"], p, q)
        for i, record in enumerate(HOLES, 1)
        if i != exclude
        for p, q in zip(PRESSURES, record[-1], strict=True)
    ]


def study():
    rows = []
    for i in range(1, 6):
        M = fit(samples(i))
        for j, p in enumerate(PRESSURES):
            m = cu(i, p)
            a = m["material"]
            control = plateau(a, p)
            a["M"] = M
            r = solve(m)
            q = r["peakQ"] / 1000
            if abs(q - plateau(a, p)) > 1e-4:
                raise ValueError("Plateau mismatch")
            rows.append(
                {
                    "hole": i,
                    "pressure_kPa": p,
                    "plot_kPa": HOLES[i - 1][-1][j],
                    "control_kPa": control,
                    "heldOut_kPa": q,
                    "M": a["M"],
                    "ratio": M / slope(a),
                    "excess_kPa": r["shearPath"][-1]["excessPressure"] / 1000,
                    "sha256": r["sha256"],
                }
            )
    return rows


def compare(r):
    rows = []
    for level in r["refinement"]:
        for month, (s, ref) in enumerate(zip(level["checks"], MONTHS, strict=True), 1):
            if s["time"] != (91 + 30 * month) * 86400:
                raise ValueError("Wrong monthly checkpoint")
            rows.append(
                {
                    "cells": level["elements"],
                    "month": month,
                    "reportedFS": ref,
                    "lower": s["lower"],
                    "upper": s["upper"],
                    "midpointGap": (s["lower"] + s["upper"]) / 2 - ref,
                    "crest_mm": s["crestUx"] * 1000,
                    "uplift_kN_per_m": s["baseUplift"] / 1000,
                }
            )
    return rows


def save(name, rows):
    ROOT.mkdir(parents=True, exist_ok=True)
    with (ROOT / name).open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def main():
    a = study()
    save("cells.csv", a)
    for p in (*PRESSURES, None):
        print(
            p,
            [
                mean(
                    abs(s[key] - s["plot_kPa"])
                    for s in a
                    if not p or s["pressure_kPa"] == p
                )
                for key in ("control_kPa", "heldOut_kPa")
            ],
            flush=True,
        )
    r = solve(json.loads(EXAMPLE.read_text()))
    (ROOT / "wall.json").write_text(json.dumps(r, allow_nan=False))
    extra = solve(transverse(r))
    (ROOT / "transverse.json").write_text(json.dumps(extra, allow_nan=False))
    report(a, r, extra)


def transverse(r):
    from copy import deepcopy

    m = deepcopy(r["refinedSection"])
    m["mesh"]["splits"].append(
        {"side": [], "rows": [0, 1], "faces": False, "base": True}
    )
    for s in m["stages"][2:-1]:
        s["staticCheck"] = False
    return m


def report(a, r, extra):
    if extra["model"] != transverse(r):
        raise ValueError("Transverse check used another model")
    last = extra["states"][-1]
    t = last["staticReduction"]
    check = {
        "cells": len(extra["mesh"]["elements"]),
        "lower": t["lower"],
        "upper": t["upper"],
        "crest_mm": 1000 * last["crestUx"],
    }
    b = compare(r)
    save("months.csv", b)
    data = json.dumps({"lab": a, "wall": b, "check": check}, allow_nan=False)
    template = Path(__file__).with_suffix(".html").read_text(encoding="utf8")
    (ROOT / "report.html").write_text(
        template.replace("__DATA__", data), encoding="utf8"
    )


if __name__ == "__main__":
    main()
