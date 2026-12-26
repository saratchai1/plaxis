"""Replay the full wall history on nested meshes driven by MC cone duals."""

import numpy as np

from .flood import solve as wall
from .mesh import keys, number, require


def mark(mesh, activity, width, depth, fraction):
    x, z = np.array(mesh["nodes"]).T
    z = -z
    e = np.array(mesh["elements"])
    left = np.unique(x[x < 0])
    below = np.unique(z[z > depth])
    side = np.zeros(len(left) + 1)
    rows = np.zeros(len(below) + 1)
    # Final bin denotes the whole beam or the two embedded faces.
    cx, cz = x[e].mean(axis=1), z[e].mean(axis=1)
    ix = np.searchsorted(-left[::-1], np.maximum(-cx, cx - width))
    iz = np.searchsorted(below, cz)
    ix[(cx > 0) & (cx < width)] = len(left)
    iz[cz < depth] = len(below)
    np.add.at(side, ix, activity)
    np.add.at(rows, iz, activity)

    def pick(weights):
        order = np.argsort(-weights, kind="stable")
        k = np.searchsorted(np.cumsum(weights[order]), fraction * weights.sum())
        marked = set(order[: k + 1].tolist())
        group = len(weights) - 1
        return sorted(marked - {group}), group in marked

    s, base = pick(side)
    r, faces = pick(rows)
    return {"side": s, "rows": r, "base": base, "faces": faces}


def solve(model):
    keys(model, "units analysis section levels fraction")
    m = model["section"]
    require(m["analysis"] == "flood_wall" and m["units"] == "SI", "Need SI wall")
    require(
        "extension" not in m["mesh"] and "splits" not in m["mesh"],
        "Start with unrefined mesh",
    )
    levels = model["levels"]
    fraction = number(model["fraction"], True)
    require(
        type(levels) is int and 2 <= levels <= 6 and fraction < 1,
        "Invalid levels or marking fraction",
    )
    history = []
    splits = []
    for level in range(levels):
        deck = dict(m, mesh=dict(m["mesh"], splits=list(splits)), staticCheck=True)
        out = wall(deck)
        checks = []
        weights = []
        for s in out["states"]:
            if "staticReduction" not in s:
                continue
            t = s["staticReduction"]
            weights.append(t["cellActivity"])
            checks.append(
                {
                    "stage": s["stage"],
                    "time": s["time"],
                    "lower": t["lower"],
                    "upper": t["upper"],
                    "crestUx": s["crestUx"],
                    "baseUplift": s["baseUplift"],
                }
            )
        require(checks, "Need a wet stage with staticCheck")
        history.append(
            {
                "elements": len(out["mesh"]["elements"]),
                "checks": checks,
                "sha256": out["sha256"],
            }
        )
        if level + 1 < levels:
            splits.append(
                mark(
                    out["mesh"],
                    np.mean(weights, axis=0),
                    m["wall"]["width"],
                    m["wall"]["depth"],
                    fraction,
                )
            )
    # Keep the replayable final deck and the original adaptive request.
    import hashlib
    import json

    out["refinedSection"] = out["model"]
    out["model"] = model
    raw = json.dumps(model, sort_keys=True, separators=(",", ":"), allow_nan=False)
    out["sha256"] = hashlib.sha256(raw.encode()).hexdigest()
    out["refinement"] = history
    return out
