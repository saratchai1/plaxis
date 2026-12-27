"""Independent ordinary slices diagnostic, EM 1110-2-1902 C-12, SI."""

from itertools import product

import numpy as np
from scipy.interpolate import RegularGridInterpolator

WATER = 9810.0


def field(result):
    # Rectangular Q4 grid with an excavated slot. Interpolate only in soil.
    nodes = np.array(result["mesh"]["nodes"])
    x, y = nodes.T
    a, i = np.unique(x, return_inverse=True)
    b, j = np.unique(-y, return_inverse=True)
    p = np.full((len(a), len(b)), np.nan)
    p[i, j] = result["states"][-1]["excessPressure"]
    return RegularGridInterpolator((a, b), p)


def ordinary(weight, pressure, width, sine, c, tanphi, moment_over_radius):
    cosine = np.sqrt(1 - sine * sine)
    effective = (weight - pressure * width) * cosine
    driving = float(weight @ sine + moment_over_radius)
    if driving <= 0 or np.min(effective) < -1e-7:
        return None
    resistance = float(np.sum(c * width / cosine + effective * tanphi))
    if not np.isfinite([driving, resistance]).all() or resistance <= 0:
        raise ValueError("Invalid slice forces")
    return resistance / driving


def arc(m, left, right, ratio, n, pore=None):
    if not (
        left > 0 and right > 0 and 0 < ratio < 1 and type(n) is int and 4 <= n <= 4096
    ):
        raise ValueError("Invalid arc geometry or slice count")
    w = m["wall"]
    B, d = w["width"], w["depth"]
    h = m["stages"][-1]["head"]
    layers = m["layers"]
    bottom = np.array([a["bottom"] for a in layers])
    span = (left + B + right) / 2
    center = span - left
    sag = ratio * span
    radius = (span**2 + sag**2) / (2 * sag)
    yc = radius - sag
    if sag > bottom[-1] or yc <= h / 3 or max(left, right) > m["mesh"]["reach"]:
        return None

    def depth(x):
        return np.sqrt(radius**2 - (x - center) ** 2) - yc

    if min(depth(0), depth(B)) <= d:
        return None
    # Split exactly at layer crossings and both footing edges.
    dx = np.sqrt(radius**2 - (yc + bottom[bottom < sag]) ** 2)
    edges = np.unique(
        np.r_[np.linspace(-left, B + right, n + 1), 0.0, B, center - dx, center + dx]
    )
    b = np.diff(edges)
    x = edges[:-1] + b / 2
    z = depth(x)
    k = np.searchsorted(bottom, z)
    weight = np.zeros_like(x)
    for a, top in zip(layers, np.r_[0.0, bottom[:-1]], strict=True):
        weight += a["saturatedWeight"] * np.clip(z - top, 0, a["bottom"] - top)
    weight += (
        ((x >= 0) & (x <= B))
        * w["baseThickness"]
        * (w["unitWeight"] - layers[0]["saturatedWeight"])
    )
    weight += (x >= 0) * WATER * h
    weight *= b
    # A separate vertical line load at x=0 preserves the stem moment.
    weight = np.r_[weight, w["area"] * w["unitWeight"] * w["height"]]
    b = np.r_[b, 0.0]
    x = np.r_[x, 0.0]
    z = np.r_[z, depth(0)]
    k = np.r_[k, np.searchsorted(bottom, z[-1])]
    u = WATER * z + (WATER * h * np.clip(x / B, 0, 1) if pore is None else pore((x, z)))
    c = np.array([a["material"]["c"] for a in layers])[k]
    friction = np.tan(np.deg2rad([a["material"]["phi"] for a in layers]))[k]
    lateral = WATER * h * h / 2 * (yc - h / 3) / radius
    value = ordinary(weight, u, b, (x - center) / radius, c, friction, lateral)
    if value is None:
        return None
    return {
        "factor": float(value),
        "left": left,
        "right": right,
        "sagRatio": ratio,
        "depth": sag,
        "radius": radius,
    }


def search(m, n, pore=None):
    if m["stages"][-1].get("insideHead", 0) or m["stages"][-1].get("surcharge", 0):
        raise ValueError("Only exterior water without surcharge")
    spans = (0.25, 0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 6.0, 8.0, 12.0, 16.0, 20.0)
    ratios = (0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95)
    candidates = [arc(m, l, r, t, n, pore) for l, r, t in product(spans, spans, ratios)]
    valid = [r for r in candidates if r is not None]
    if not valid:
        raise ValueError("No admissible circular arc")
    deep = [a for a in valid if a["depth"] > m["layers"][0]["bottom"]]
    best = min(valid, key=lambda r: r["factor"])
    refined = []
    for step in (0.25, 0.125, 0.0625):
        local = []
        for i, j, k in product(range(-2, 3), repeat=3):
            l = best["left"] + step * i
            r = best["right"] + step * j
            t = best["sagRatio"] + step * k / 5
            if min(l, r) > 0 and 0 < t < 1:
                trial = arc(m, l, r, t, n, pore)
                if trial:
                    local.append(trial)
        best = min(local, key=lambda a: a["factor"])
        refined.append(best)
    return {
        "refinements": refined,
        "deepGridMinimum": min(deep, key=lambda a: a["factor"]) if deep else None,
        "slices": n,
        "tested": len(candidates),
        "retained": len(valid),
        "minimum": min(valid, key=lambda r: r["factor"]),
    }
