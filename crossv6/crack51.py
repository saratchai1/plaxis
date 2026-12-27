"""Prescribed vertical exit crack in limit equilibrium, SI and unit thickness."""

import json
from collections import Counter
from itertools import pairwise
from math import isfinite

from crossv6.equilibrium49 import balance, paths, slices
from crossv6.wall50 import case
from crossv6.wall51 import ROOT


def water(depth, level):
    """Level above grade in m. Return leftward N/m and clockwise N m/m about grade."""
    if not all(map(isfinite, (depth, level))) or depth < 0 or level < -depth:
        raise ValueError("Invalid crack water geometry")
    top = max(0.0, -level)
    length = depth - top
    uniform = 9810 * max(level, 0) * length
    triangle = 9810 * length**2 / 2
    return uniform + triangle, uniform * (top + length / 2) + triangle * (
        top + 2 * length / 3
    )


def cracked(m, points, n, level):
    d = points[-1][1]
    h = m["stages"][-1]["head"]
    if level > h:
        raise ValueError("Above flood level")
    data = slices(m, points, n)
    H, M = data[7:9]
    # The old boundary already includes the fully connected water column.
    F0, J0 = water(d, h)
    F, J = water(d, level)
    H[-1] += F - F0
    M[-1] -= J - J0
    return data


def check_path(m, p, level, counts, valid):
    checks = []
    for n in (48, 96, 192, 384, 768):
        data = cracked(m, p, n, level)
        pair = [balance(data, method) for method in ("Spencer", "MP")]
        checks.append(pair)
        if any(a["status"] != "ok" for a in pair):
            counts["/".join(a["status"] for a in pair)] += 1
            break
    else:
        if any(
            abs(a[k]["factor"] / b[k]["factor"] - 1) >= 0.01
            for a, b in pairwise(checks)
            for k in (0, 1)
        ):
            counts["sensitive"] += 1
        else:
            counts["shared"] += 1
            valid.append({"points": p, "checks": checks})


def sweep(depth, condition):
    m = case(0.3, 1, 1)
    level = {"isolatedDry": -depth, "toGrade": 0.0, "flood": m["stages"][-1]["head"]}[
        condition
    ]
    counts = Counter()
    valid = []
    for p in paths(m):
        if p[-1][1] != 0:
            continue
        x, z = p[-2]
        p[-2] = (x, depth + (p[2][1] - depth) * z / p[2][1])
        p[-1] = (p[-1][0], depth)
        check_path(m, p, level, counts, valid)
    result = {
        "depth": depth,
        "condition": condition,
        "level": level,
        "load": water(depth, level),
        "counts": counts,
        "valid": valid,
        "globalFS": None,
        "designApproval": False,
    }
    ROOT.mkdir(exist_ok=True, parents=True)
    (ROOT / f"crack{depth}_{condition}.json").write_text(
        json.dumps(result, allow_nan=False)
    )
    return counts


def scenarios():
    yield 0.0, "flood"
    for d in (0.25, 0.5, 0.7):
        for c in ("isolatedDry", "toGrade", "flood"):
            yield d, c


def refine(depth):
    """Vary width on each side, deepest elevation and both bends independently."""
    from itertools import product

    m = case(0.3, 1, 1)
    width = m["wall"]["width"]
    h = m["stages"][-1]["head"]
    seeds = json.loads((ROOT / f"crack{depth}_flood.json").read_text())["valid"]
    counts = Counter()
    valid = []
    seen = set()
    if not seeds:
        raise ValueError("Missing admissible seed")
    for i in (0, 1):
        seed = min(seeds, key=lambda r: r["checks"][-1][i]["factor"])["points"]
        for dl, dr, dz, di, dj in product((0.9, 1.0, 1.1), repeat=5):
            L = -seed[0][0] * dl
            R = (seed[-1][0] - width) * dr
            z = seed[2][1] * dz
            if max(L, R) > m["mesh"]["reach"] or z < m["wall"]["depth"]:
                continue
            p = (
                (-L, 0.0),
                (-L / 2, seed[1][1] * dz * di),
                (0.0, z),
                (width, z),
                (
                    width + R / 2,
                    depth
                    + (seed[-2][1] - depth) * dj * (z - depth) / (seed[2][1] - depth),
                ),
                (width + R, depth),
            )
            if p in seen:
                continue
            seen.add(p)
            check_path(m, p, h, counts, valid)
    (ROOT / f"local{depth}.json").write_text(
        json.dumps(
            {
                "depth": depth,
                "condition": "flood",
                "counts": counts,
                "valid": valid,
                "globalFS": None,
                "designApproval": False,
            },
            allow_nan=False,
        )
    )
    return counts


if __name__ == "__main__":
    for args in scenarios():
        print(args, sweep(*args), flush=True)

    for d in (0.5, 0.7):
        print(d, refine(d))
