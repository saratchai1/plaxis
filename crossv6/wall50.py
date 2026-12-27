"""Offline tensile cutoff experiment. All forces in SI."""

import json
from copy import deepcopy
from pathlib import Path

import numpy as np

from general.flood import WallSystem, weaken
from general.localization import shear
from general.wall_arc import advance
from general.wall_collapse import consistent, screen
from general.wall_mechanism import persistence

from .wall47 import model

ROOT = Path("runs/round50")


def case(mu, ratio, levels):
    m = model(8)
    m["wall"]["friction"] = mu
    mat = m["layers"][0]["material"]
    mat["tensileStrength"] = float(ratio * mat["c"] / np.tan(np.deg2rad(mat["phi"])))
    # The Round 49 active cell coincides with the left basal corner.
    m["mesh"]["grading"]["refine"] = [
        {"side": [0], "rows": [0], "faces": True, "base": False} for _ in range(levels)
    ]
    return m


def study(name, mu, ratio, levels, ds=0.04, count=16):
    ROOT.mkdir(exist_ok=True, parents=True)
    m = case(mu, ratio, levels)
    sys = WallSystem(m)
    report = {
        "model": m,
        "cells": sys.m.ne,
        "states": [],
        "trials": [],
        "globalFS": None,
        "designApproval": False,
    }

    def save():
        (ROOT / f"{name}.json").write_text(
            json.dumps(report, allow_nan=False, indent=2)
        )

    def snapshot(system, f, s):
        X = system.m.X
        corner = (
            (X[:, :, 0].min(axis=1) < 0)
            & (X[:, :, 0].max(axis=1) == 0)
            & (X[:, :, 1].min(axis=1) == -m["wall"]["depth"])
        )
        index = int(np.flatnonzero(corner)[0])
        tension = np.linalg.eigvalsh(
            np.stack(
                [
                    np.array([[a, b, d], [b, c, e], [d, e, g]])
                    for a, c, g, b, e, d in system.soil.sigma[:, index]
                ]
            )
        )[:, -1]
        return {
            "factor": float(f),
            "crestUx": s["crestUx"],
            "settlement": s["settlement"],
            "corner": index,
            "cornerMaxPa": float(tension.max()),
        }

    old = 0.0
    try:
        for i, stage in enumerate(m["stages"]):
            h, n = stage["head"], stage["steps"]
            for j in range(1, n + 1):
                head = old + (h - old) * j / n if stage.get("ramp") else h
                s = sys.step(head, 1.0 if i else j / n, stage["duration"] / n)
            old = h
            report["states"].append(snapshot(sys, 1, s))
            save()
        current = sys
        factor = 1.0
        last = None
        for f in [1.25, 1.5, 1.75, 2.0, 2.25, 2.5]:
            trial = deepcopy(current)
            weaken(trial, sys, f)
            state = trial.step(h, 1.0, 0.0, f)
            previous = (current.u.copy(), factor)
            last = shear(trial.soil.ep - current.soil.ep)
            current, factor = trial, f
            report["states"].append(snapshot(current, f, state))
            save()
    except (ValueError, RuntimeError, FloatingPointError) as exc:
        report["stop"] = str(exc)
        save()
        return report
    size = ds
    for _ in range(count + 5):
        try:
            trial, row = advance(sys, current, previous, factor, h, size)
        except (ValueError, RuntimeError, FloatingPointError) as exc:
            report["trials"].append({"accepted": False, "ds": size, "error": str(exc)})
            save()
            size *= 0.5
            if size < ds / 16:
                report["stop"] = "cutback"
                break
            continue
        if not np.array_equal(trial.p, sys.p):
            raise ValueError("Unfrozen pressures")
        gamma = shear(trial.soil.ep - current.soil.ep)
        bands = persistence(
            trial.m, last, gamma, m["wall"]["width"], m["wall"]["depth"], 0.0001
        )
        row.update(snapshot(trial, row["factor"], row))
        row.update(accepted=True, ds=size, bands=bands)
        report["trials"].append(row)
        save()
        last = gamma
        previous = (current.u.copy(), factor)
        current, factor = trial, row["factor"]
        if sum(t["accepted"] for t in report["trials"]) >= count:
            report["stop"] = "budget"
            break
    report.setdefault("stop", "attempt limit")
    save()
    return report


def sliding_check(mu=0.3):
    """Rigid translation on a horizontal plane. Ignore vertical side faces."""
    sys = WallSystem(case(mu, 1, 0))
    b = sys.base
    mask = slice(0, b.b + 1)
    u = sys.u.copy()
    pressure = 50000.0
    thrust = 10000.0
    u[sys.m.width :: 3] = 0.01
    u[sys.m.width + 1 :: 3] = (b.initial[mask] - pressure) / b.w["kn"]
    exact = mu * pressure * b.w["width"] / thrust
    lo, hi = 1.0, 10.0

    def capacity(f):
        return float(b.contact(u, False, f)[4][mask] @ b.wt[mask])

    if not capacity(lo) > thrust > capacity(hi):
        raise ValueError("No sliding bracket")
    for _ in range(50):
        mid = (lo + hi) / 2
        if capacity(mid) > thrust:
            lo = mid
        else:
            hi = mid
    if abs(mid - exact) > 1e-10:
        raise ValueError("Sliding check failed")
    return {"exact": exact, "numerical": mid}


def marked(r):
    cap = r["model"]["layers"][0]["material"]["tensileStrength"]
    return any(t["cornerMaxPa"] >= 0.5 * cap - 1e-6 for t in r["states"])


def adaptive(names, ratio):
    for level, name in enumerate(names):
        r = study(name, 0.3, ratio, level, 0.08, 22)
        if not marked(r) and level + 1 < len(names):
            raise ValueError("Refinement not triggered")


CASES = {
    "apex": (0.3, 1, 0, 0.08, 22),
    "refined": (0.3, 1, 1, 0.08, 22),
    "finer": (0.3, 1, 2, 0.08, 22),
    "half": (0.3, 1, 0, 0.04, 44),
    "zero": (0.3, 0, 0, 0.08, 22),
    "zeroFine": (0.3, 0, 1, 0.08, 22),
    "nominal": (0.45, 1, 0, 0.08, 22),
}


def delta(a, b):
    return {k: 100 * abs(a[k] - b[k]) / abs(b[k]) for k in ("settlement", "crestUx")}


def summarize():
    from .report50 import export

    paths = {}
    rows = {}
    for name, (mu, ratio, levels, ds, count) in CASES.items():
        r = json.loads((ROOT / f"{name}.json").read_text())
        if (
            r["model"] != case(mu, ratio, levels)
            or r["globalFS"] is not None
            or r["designApproval"] is not False
            or not r.get("stop")
            or len(r["states"]) != 12
            or not r["trials"]
            or r["trials"][0]["ds"] != ds
        ):
            raise ValueError(f"Incomplete or incompatible study {name}")
        if name in ("apex", "refined", "zero") and not marked(r):
            raise ValueError("Missing refinement indicator")
        paths[name] = r["trials"]
        arc = [t for t in paths[name] if t["accepted"]]
        if not arc or (r["stop"] == "budget" and len(arc) != count):
            raise ValueError("Invalid path length")
        cap = r["model"]["layers"][0]["material"]["tensileStrength"]
        if any(t["cornerMaxPa"] > cap + 1e-4 for t in r["states"] + arc):
            raise ValueError("Corner tension violation")
        rows[name] = {
            "cells": r["cells"],
            "mu": mu,
            "limitPa": cap,
            "step": ds,
            "day211": r["states"][5],
            "factor2_5": r["states"][-1],
            "accepted": len(arc),
            "rejected": len(paths[name]) - len(arc),
            "last": arc[-1]["factor"],
            "stop": r["stop"],
            "screen": screen(paths[name]),
            "worstResidual": max(t["residuals"][-1] for t in arc),
        }
    s = {
        "paths": rows,
        "sliding": [sliding_check(mu) for mu in (0.3, 0.45)],
        "consistent": consistent(
            [rows[n]["screen"] for n in ("apex", "refined", "finer", "half")]
        ),
        "globalFS": None,
        "designApproval": False,
        "changesPct": {
            a + "-" + b: {
                k: delta(rows[a][k], rows[b][k]) for k in ("day211", "factor2_5")
            }
            for a, b in (
                ("apex", "refined"),
                ("refined", "finer"),
                ("zero", "zeroFine"),
            )
        },
        "stepEndpointPct": 100 * abs(rows["apex"]["last"] / rows["half"]["last"] - 1),
    }
    (ROOT / "summary.json").write_text(json.dumps(s, allow_nan=False, indent=2))
    export(ROOT, s, paths)
    return s


if __name__ == "__main__":
    adaptive(["apex", "refined", "finer"], 1)
    adaptive(["zero", "zeroFine"], 0)
    for name in ("half", "nominal"):
        study(name, *CASES[name])
    print(summarize()["changesPct"])
