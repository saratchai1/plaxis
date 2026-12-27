"""Unilateral footing mechanism diagnostics, SI per metre, x right, y up."""

import numpy as np

from .mesh import require


def support(pressure, gap, width):
    """Integrate the same tributary widths as the contact discretization."""
    p = np.asarray(pressure, float)
    g = np.asarray(gap, float)
    require(
        p.ndim == 1
        and p.size >= 3
        and p.shape == g.shape
        and np.isfinite(width)
        and width > 0
        and np.isfinite(p).all()
        and np.isfinite(g).all()
        and min(p) >= 0
        and min(g) >= 0
        and not np.any((p > 1e-6) & (g > 1e-10)),
        "Invalid unilateral response",
    )
    x = np.linspace(0, width, len(p))
    w = np.full(len(p), width / (len(p) - 1))
    w[[0, -1]] *= 0.5
    total = float(p @ w)
    if not total:
        return {
            "contact": "detached",
            "normal": 0.0,
            "center": None,
            "edgeMoment": 0.0,
            "openWidth": float(width),
        }
    center = float((x * p) @ w / total)
    arm = min(center, width - center)
    return {
        "contact": "edge"
        if arm <= 1e-9 * width
        else "partial"
        if max(g) > 1e-9
        else "closed",
        "normal": total,
        "center": center,
        "edgeMoment": total * arm,
        "openWidth": float(w @ (g > 1e-9)),
    }


def path_screen(steps, width):
    """Separate kinematic warnings from a discrete loss of support."""
    accepted = [s for s in steps if s["accepted"]]
    rows = []
    for s in accepted:
        a = support(s["pressure"], s["gap"], width)
        require(
            a["center"] is not None
            and abs(a["center"] - s["center"]) < 1e-9
            and abs(a["normal"] - s["normal"]) < 1e-7 * max(1, a["normal"])
            and 0 <= s["residual"] <= 1e-8
            and 0 <= s["frictionUse"] <= 1 + 1e-8
            and np.isfinite([s[k] for k in ("factor", "chord", "slip", "maxGap")]).all()
            and abs(max(s["gap"]) - s["maxGap"]) < 1e-9,
            "Inconsistent footing state",
        )
        if rows:
            require(s["factor"] > rows[-1]["factor"], "Expected increasing reduction")
        a.update(
            factor=s["factor"],
            rocking=False,
            sliding=False,
            band=False,
            candidate=False,
        )
        i = len(rows)
        if i >= 2:
            u, v = accepted[i - 2 : i]
            direction = 1 if s["center"] < width / 2 else -1
            end = -1 if direction == 1 else 0
            a["rocking"] = bool(
                all(
                    direction * (q["chord"] - p["chord"]) > 1e-5
                    and q["gap"][end] - p["gap"][end] > 1e-5
                    for p, q in ((u, v), (v, s))
                )
            )
            a["sliding"] = bool(
                min(v["frictionUse"], s["frictionUse"]) >= 0.999
                and (s["slip"] - v["slip"]) * (v["slip"] - u["slip"]) > 1e-10
            )
            a["band"] = all(t.get("bands") == [True] * 3 for t in (v, s))
            a["candidate"] = a["band"] and (
                a["sliding"]
                or (
                    a["rocking"]
                    and a["contact"] == "edge"
                    and rows[-1]["contact"] == "edge"
                )
            )
        rows.append(a)
    return rows
