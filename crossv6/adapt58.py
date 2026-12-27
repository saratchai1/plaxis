"""Quality-triggered regridding by complete load-history replay on a nested grid."""

import numpy as np
from scipy.spatial import cKDTree

from crossv6.arc58 import read, start
from crossv6.check58 import equations
from crossv6.path58 import run
from general.mesh import require


def select(a, b, pct, normal, pressure):
    require(
        np.isfinite([a, b, pct, normal, pressure]).all() and min(a, b) > 0.02,
        "Invalid quality or transfer",
    )
    return a < 0.20 and b > a and pct < 1 and normal < 2 and pressure < 5


def choose(source, rebuild=False):
    d = read(source)
    require(d["level"] == 6 and d["stop"] == "ready", "Missing fine state")
    first = d["history"][-1]
    candidate = source.replace("L6", "L5")
    if first["minScaled"] >= 0.20:
        return {"selected": source, "reason": "quality adequate"}
    if rebuild:
        run(5, d["T"], d["corner"])
    other = read(candidate)
    if other["stop"] != "ready":
        return {"selected": source, "reason": "replay failed"}
    require(
        (other["T"], other["corner"], other["level"]) == (d["T"], d["corner"], 5),
        "Different loading model",
    )

    def schedule(path):
        return [(x.get("day"), x["factor"]) for x in path["history"]]

    if schedule(d) != schedule(other):
        return {"selected": source, "reason": "different cut history"}
    w, _ = start(source)
    trial, _ = start(candidate)
    fine = w.s.m
    coarse = trial.s.m
    distances, indices = cKDTree(fine.x).query(coarse.x)
    require(
        max(distances) < 1e-11
        and len(set(indices)) == coarse.n
        and fine.ne > coarse.ne,
        "Not nested",
    )
    b = other["history"][-1]
    pct = 100 * abs(b["crestUx"] / first["crestUx"] - 1)
    normal = 100 * abs(b["normal"] / first["normal"] - 1)
    pressure = (
        100 * np.linalg.norm(trial.p - w.p[indices]) / np.linalg.norm(w.p[indices])
    )
    a0 = w.body.quality(w.body.x)[1]
    a1 = trial.body.quality(trial.body.x)[1]
    errors = [equations(s)[-1] for s in (w, trial)]
    ok = select(a0, a1, pct, normal, pressure)
    return {
        "selected": candidate if ok else source,
        "candidate": candidate,
        "reason": "accepted" if ok else "quality or continuity guard",
        "minScaled": [a0, a1],
        "cells": [fine.ne, coarse.ne],
        "crestPct": pct,
        "normalPct": normal,
        "pressurePct": pressure,
        "residuals": errors,
    }


def adaptive(t, corner=True):
    """Standalone path. Build a second mesh only if the quality guard requests it."""
    from crossv6.arc58 import trace

    source = f"L6T{t:g}" + ("C" if corner else "")
    run(6, t, corner)
    selection = choose(source, rebuild=True)
    return selection, trace(selection["selected"])
