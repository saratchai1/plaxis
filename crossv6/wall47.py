"""Nava Nakorn service mesh and independent strength diagnostics, SI."""

import json
from pathlib import Path

from general import solve
from general.flood import WallSystem
from general.wall_limit import check_factor

from .soil33 import wall
from .soil35 import MONTHS

ROOT = Path("runs/round47")


def model(n, deep=2):
    m = dict(wall(), hydraulicTransfer="consistent")
    m["mesh"].update(
        side=2 * n, base=n, vertical=deep, grading={"faces": n // 2, "below": n}
    )
    return m


def strength(name, m):
    m = dict(
        m,
        staticCheck=True,
        failureSearch={
            "maximum": 8.0,
            "step": 0.5,
            "tolerance": 0.025,
            "drift": 0.2,
            "localization": 1e-4,
        },
    )
    r = solve(m)
    (ROOT / f"{name}.json").write_text(json.dumps(r, allow_nan=False))
    return diagnostic(r)


def diagnostic(r):
    # Reuse the service pressure only. The static formulation uses K0
    # reference stresses and a rigid plate, with no strain history.
    m = r["model"]
    system = WallSystem(m)
    final = m["stages"][-1]
    if (
        final.get("surcharge", 0)
        or not r["converged"]
        or r["globalFS"] is not None
        or r["designApproval"] is not False
    ):
        raise ValueError("Unexpected strength study state")
    system.p[:] = r["states"][-1]["excessPressure"]
    trial = check_factor(
        system, final["head"], MONTHS[-1], final.get("insideHead", 0.0)
    )
    path = r["failureSearch"]
    s = r["states"][-1]["staticReduction"]

    row = {
        "cells": len(r["mesh"]["elements"]),
        "status": path["status"],
        "lastAccepted": path["lastAccepted"],
        "interval": path["interval"],
        "static": [s["lower"], s["upper"]],
        "globalFS": r["globalFS"],
        "reference": MONTHS[-1],
        "staticAtReference": trial,
        "relativeError": None,
        "sha256": r["sha256"],
    }
    print(row, flush=True)
    return row


def stability():
    ROOT.mkdir(exist_ok=True, parents=True)
    rows = []
    for name, m in [
        ("coarse", wall()),
        ("medium", wall(side=6, base=6, vertical=2)),
        ("graded", model(8)),
    ]:
        rows.append(strength(name, dict(m, hydraulicTransfer="consistent")))
    (ROOT / "strength.json").write_text(json.dumps(rows, indent=2))


FIELDS = ("crestUx", "settlement", "baseUplift")
LEVELS = ((14, 2), (18, 3), (22, 4), (26, 5))


def service(n, deep):
    ROOT.mkdir(exist_ok=True, parents=True)
    m = model(n, deep)
    r = solve(m)
    states = r["states"]
    ends = [
        s
        for i, s in enumerate(states)
        if i == len(states) - 1 or s["stage"] != states[i + 1]["stage"]
    ]
    row = {
        "model": m,
        "sha256": r["sha256"],
        "cells": len(r["mesh"]["elements"]),
        "residual": max(abs(s["iterations"][-1]) for s in states),
        "water": max(abs(s["water"]["cumulativeError"]) for s in states),
        "checks": [{key: s[key] for key in ("stage", "time", *FIELDS)} for s in ends],
    }
    if not r["converged"] or not row["residual"] <= 1e-8 or not row["water"] <= 1e-8:
        raise ValueError("Equilibrium or water check failed")
    (ROOT / f"level-{n}-{deep}.json").write_text(
        json.dumps(row, allow_nan=False, indent=2)
    )
    print(n, deep, row["cells"], row["checks"][-1], flush=True)
    return row


def convergence(levels):
    from itertools import pairwise
    from math import isfinite

    if len(levels) < 3:
        raise ValueError("Require two successive refinements")
    changes = []
    for a, b in pairwise(levels):
        if (
            a["cells"] >= b["cells"]
            or a["model"]["mesh"]["reach"] != b["model"]["mesh"]["reach"]
            or any(
                a["model"].get(k) != b["model"].get(k)
                for k in set(a["model"]) | set(b["model"])
                if k != "mesh"
            )
        ):
            raise ValueError("Require fixed case and increasing resolution")
        x, y = a["checks"], b["checks"]
        t = 0
        for i, (u, v, stage) in enumerate(zip(x, y, a["model"]["stages"], strict=True)):
            t += stage["duration"]
            if any(
                (r["stage"], r["time"]) != (i, t)
                or not all(isfinite(r[k]) for k in FIELDS)
                for r in (u, v)
            ):
                raise ValueError("Invalid comparison checkpoint")
        changes.append(
            {
                k: max(abs(u[k] - v[k]) for u, v in zip(x, y, strict=True))
                / max(1e-12, max(abs(v[k]) for v in y))
                for k in FIELDS
            }
        )
    return {
        "changes": changes,
        "passed": all(max(row.values()) < 0.01 for row in changes[-2:]),
    }


def report(levels, strength_rows):
    import csv

    from .cu47 import evaluate, scores
    from .report47 import render

    cells = evaluate()
    result = {
        "service": convergence(levels),
        "cells": [r["cells"] for r in levels],
        "cu_kPa": scores(cells),
        "strength": strength_rows,
        "designApproval": False,
    }
    with (ROOT / "cu.csv").open("w", newline="") as f:
        out = csv.DictWriter(f, fieldnames=cells[0])
        out.writeheader()
        out.writerows(cells)
    (ROOT / "summary.json").write_text(json.dumps(result, indent=2, allow_nan=False))
    (ROOT / "Round47.html").write_text(render(result, levels), encoding="utf-8")
    print(result["service"], result["cu_kPa"], flush=True)
    return result


if __name__ == "__main__":
    levels = [service(*pair) for pair in LEVELS]
    stability()
    summary = report(levels, json.loads((ROOT / "strength.json").read_text()))
    if not summary["service"]["passed"]:
        raise SystemExit("Service mesh criterion missed")
