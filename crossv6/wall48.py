"""Nava Nakorn wall stability investigation."""

import json
from pathlib import Path

from general import solve

from .soil33 import wall
from .wall47 import model

ROOT = Path("runs/round48")
CASES = {
    "coarse": (4, 0.45, 0.5),
    "medium": (6, 0.45, 0.5),
    "graded": (8, 0.45, 0.5),
    "quarter": (8, 0.45, 0.125),
    "smooth": (8, 0.30, 0.5),
    "smoothSmall": (8, 0.30, 0.25),
    "rough": (8, 0.60, 0.5),
    "fine": (10, 0.45, 0.5),
}


def run(name):
    ROOT.mkdir(parents=True, exist_ok=True)
    n, mu, step = CASES[name]
    m = (
        model(n)
        if n >= 8
        else dict(
            wall(side=n, base=n, vertical=1 if n == 4 else 2),
            hydraulicTransfer="consistent",
        )
    )
    m["wall"]["friction"] = mu
    m["failureSearch"] = {
        "maximum": 8.0,
        "step": step,
        "tolerance": 0.005 if name == "smoothSmall" else 0.025,
        "drift": 0.2,
        "localization": 1e-4,
    }
    r = solve(m)
    (ROOT / f"{name}.json").write_text(json.dumps(r, allow_nan=False))
    path = r["failureSearch"]
    print(name, path["status"], path["interval"], flush=True)
    return r


def audit(name, r):
    import math

    f = r["failureSearch"]
    n, mu, step = CASES[name]
    m = r["model"]
    if (m["mesh"]["base"], m["wall"]["friction"], m["failureSearch"]["step"]) != (
        n,
        mu,
        step,
    ):
        raise ValueError("Wrong case")
    if (
        r["designApproval"]
        or r["globalFS"] is not None
        or f["collapseConfirmed"]
        or not r["converged"]
    ):
        raise ValueError("Unexpected collapse claim or incomplete service")
    accepted = []
    checks = [f["initial"]]
    previous = 1.0
    for t in f["trials"]:
        if t["fromFactor"] != previous or t["accepted"] != ("persistentBand" in t):
            raise ValueError("Inconsistent committed history")
        if t["converged"]:
            checks.append(t)
        if t["accepted"]:
            if (
                not t["converged"]
                or t["event"]
                or t["localization"]["pressure"] != r["states"][-1]["excessPressure"]
            ):
                raise ValueError("Unverified increment")
            accepted.append(t)
            previous = t["factor"]
    for s in checks:
        if not math.isclose(sum(s["modalWork"].values()), s["minWork"], abs_tol=1e-10):
            raise ValueError("Work mismatch")
    events = [t for t in checks if t["event"]]
    stop = events[-1] if f["interval"] else None
    return {
        "case": name,
        "cells": len(r["mesh"]["elements"]),
        "mu": mu,
        "step": step,
        "status": f["status"],
        "interval": f["interval"],
        "lastAccepted": previous,
        "lastError": f["trials"][-1].get("error") if f["trials"] else None,
        "accepted": len(accepted),
        "rejected": len(f["trials"]) - len(accepted),
        "service": f["initial"]["interface"],
        "serviceUse": f["initial"]["frictionUse"],
        "firstPersistent": [
            next(
                (
                    t["factor"]
                    for t in accepted
                    if t["persistentBand"] and t["persistentBand"][i]
                ),
                None,
            )
            for i in range(3)
        ],
        "maxBalanceError": max(abs(t["interface"]["horizontalError"]) for t in checks),
        "eventUse": stop["frictionUse"] if stop else None,
        "eventWork": stop["modalWork"] if stop else None,
        "inputHash": r["sha256"],
    }


def summarize():
    from .report48 import render, section
    from .slices48 import field, search

    rows = []
    figures = []
    for name in CASES:
        r = json.loads((ROOT / f"{name}.json").read_text())
        rows.append(audit(name, r))
        if name in ("graded", "fine", "smooth", "smoothSmall"):
            figures.append(f"<div>{name} · μ {CASES[name][1]}<br>{section(r)}</div>")
        if name == "graded":
            base = r
    independent = [search(base["model"], n) for n in (80, 160, 320, 640)]
    coupled = [search(base["model"], n, field(base)) for n in (80, 160, 320, 640)]
    for series in [independent, coupled]:
        a, b = (s["refinements"][-1]["factor"] for s in series[-2:])
        if not abs(a / b - 1) < 0.01:
            raise ValueError("Slice resolution unresolved")
    # Reference is consulted only after both diagnostic searches.
    from .soil35 import MONTHS

    result = {
        "cases": rows,
        "independent": independent,
        "withFEMPressure": coupled,
        "reference": MONTHS[-1],
        "globalFS": None,
        "designApproval": False,
    }
    (ROOT / "summary.json").write_text(json.dumps(result, indent=2, allow_nan=False))
    (ROOT / "Round48.html").write_text(
        render(result, "".join(figures)), encoding="utf-8"
    )
    return result


if __name__ == "__main__":
    for case in CASES:
        run(case)
    summarize()
