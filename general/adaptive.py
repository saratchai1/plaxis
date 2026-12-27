"""Replay the full wall history on nested meshes driven by MC cone duals."""

import itertools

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


def footing_split(mesh, width, depth, target):
    # Split rows beneath the plate within one footing width of its underside.
    # Include the adjacent side strips to resolve the corner gradients.
    x, y = np.array(mesh["nodes"]).T
    x = np.unique(x)
    z = np.unique(-y)
    z = z[z >= depth]
    off = np.r_[0.0, -x[x < 0][::-1]]
    n = np.count_nonzero((x >= 0) & (x <= width)) - 1

    def choose(axis):
        return np.flatnonzero(
            (axis[:-1] < width) & (np.diff(axis) > target * (1 + 1e-10))
        ).tolist()

    return {
        "base": bool(width / n > target * (1 + 1e-10)),
        "faces": False,
        "side": choose(off),
        "rows": choose(z - depth),
    }


def changes(history):
    pairs = []
    for a, b in itertools.pairwise(history):
        diffs = []
        for u, v in zip(a["checks"], b["checks"], strict=True):
            require(
                (u["time"], u["stage"]) == (v["time"], v["stage"]),
                "Unmatched checkpoints",
            )

            def relative(old, new):
                return abs(old - new) / max(abs(new), 1e-12)

            diffs.append(
                {
                    "stage": v["stage"],
                    "crest": relative(u["crestUx"], v["crestUx"]),
                    "uplift": relative(u["baseUplift"], v["baseUplift"]),
                    "static": relative(
                        u["lower"] + u["upper"], v["lower"] + v["upper"]
                    ),
                }
            )
        pairs.append(diffs)
    return {
        "pairs": pairs,
        "withinOnePercent": len(pairs) >= 2
        and all(
            row[k] <= 0.01
            for pair in pairs[-2:]
            for row in pair
            for k in ("crest", "uplift", "static")
        ),
    }


def solve(model):
    keys(model, "units analysis section levels fraction footingTarget")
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
    target = number(model["footingTarget"], True) if "footingTarget" in model else None
    history = []
    splits = []
    for level in range(7):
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
        elif target is not None:
            step = footing_split(
                out["mesh"], m["wall"]["width"], m["wall"]["depth"], target
            )
            if not any(step.values()):
                break
            require(len(splits) < 6, "Footing target needs more than six refinements")
            splits.append(step)
        else:
            break
    # Keep the replayable final deck and the original adaptive request.
    import hashlib
    import json

    out["refinedSection"] = out["model"]
    out["model"] = model
    raw = json.dumps(model, sort_keys=True, separators=(",", ":"), allow_nan=False)
    out["sha256"] = hashlib.sha256(raw.encode()).hexdigest()
    out["refinement"] = history
    out["sensitivity"] = changes(history)
    return out
