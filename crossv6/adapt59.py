"""Choose among nested, independently replayed grids at matched controls."""

import numpy as np
from scipy.spatial import cKDTree

from crossv6.drive59 import ROOT, read, restart, verify
from general.mesh import require


def allowable(source, trial):
    return (
        source["minScaled"] < 0.20
        and trial["minScaled"] > source["minScaled"]
        and max(trial["crestPct"], trial["factorPct"]) < 1
        and trial["normalPct"] < 2
        and trial["pressurePct"] < 5
        and trial["freeError"] < 0.001
    )


def checkpoints(k, t):
    src = f"L{k}T{t:g}C"
    d = read(src)
    rows = {}
    for factor in [3.5]:
        found = [r for r in d["history"] if r["factor"] == factor]
        if found:
            rows[str(factor)] = (found[-1], ROOT / f"{src}-{factor}.npz")
    if "3.5" in rows:
        for r in read("sweep" + src)["history"]:
            if "mm" in r:
                mm = r["mm"]
                rows[f"{mm}mm"] = (r, ROOT / f"sweep{src}-{mm}.npz")
    return rows


def relative(a, b):
    return 100 * abs(a / b - 1)


def adaptive(t):
    grids = {k: checkpoints(k, t) for k in (6, 5, 4)}
    level = 6
    decisions = []
    for label in sorted(
        {x for g in grids.values() for x in g},
        key=lambda x: (x.endswith("mm"), float(x.removesuffix("mm"))),
    ):
        if label not in grids[level]:
            continue
        row, path = grids[level][label]
        info = {
            "label": label,
            "from": level,
            "selected": level,
            "minScaled": row["minScaled"],
            "candidates": [],
        }
        if row["minScaled"] < 0.20 and level > 4:
            w, _ = restart(level, t, path)
            info["freeError"] = verify(w)["freeError"]
            for k in range(level - 1, 3, -1):
                if label not in grids[k]:
                    continue
                candidate, file = grids[k][label]
                trial, _ = restart(k, t, file)
                dist, ids = cKDTree(w.s.m.x).query(trial.s.m.x)
                require(
                    dist.max() < 1.0e-11 and len(set(ids)) == len(ids),
                    "Non-nested transfer",
                )
                comp = {
                    "level": k,
                    "cells": trial.s.m.ne,
                    "minScaled": candidate["minScaled"],
                    "crestPct": relative(candidate["crestUx"], row["crestUx"]),
                    "factorPct": relative(candidate["factor"], row["factor"]),
                    "pressurePct": 100
                    * np.linalg.norm(w.p[ids] - trial.p)
                    / np.linalg.norm(w.p[ids]),
                    "normalPct": relative(candidate["normal"], row["normal"]),
                    "freeError": verify(trial)["freeError"],
                }
                comp["accepted"] = allowable(info, comp)
                info["candidates"].append(comp)
                if comp["accepted"]:
                    info["selected"] = level = k
                    break
        picked = grids[level][label][0]
        info.update(
            snapshot=grids[level][label][1].name,
            normal=picked["normal"],
            qualityAfter=picked["minScaled"],
            crestUx=picked["crestUx"],
            factor=picked["factor"],
        )
        decisions.append(info)
    return decisions
