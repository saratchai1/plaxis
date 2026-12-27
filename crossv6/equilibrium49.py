"""Force and moment equilibrium on piecewise linear slip surfaces in SI."""

import itertools

import numpy as np
from scipy.optimize import root


def slices(m, points, n):
    w = m["wall"]
    B = w["width"]
    h = m["stages"][-1]["head"]
    layers = m["layers"]
    bottom = np.array([l["bottom"] for l in layers])
    x, z = np.asarray(points, float).T
    if (
        not np.isfinite([x, z]).all()
        or not np.all(np.diff(x) > 0)
        or z[0] != 0
        or z[-1] < 0
        or z[-1] > w["depth"]
        or x[0] >= 0
        or x[-1] <= B
        or type(n) is not int
        or not 8 <= n <= 1024
        or not np.all(z[1:-1] > 0)
        or max(z) > bottom[-1]
        or max(-x[0], x[-1] - B) > m["mesh"]["reach"]
        or min(np.interp([0, B], x, z)) < w["depth"]
        or np.any((x > 0) & (x < B) & (z < w["depth"]))
        or m["stages"][-1].get("insideHead", 0)
        or m["stages"][-1].get("surcharge", 0)
    ):
        raise ValueError("Invalid slip geometry or loading")
    knots = [0.0, B, *x]
    for i, dz in enumerate(np.diff(z)):
        for d in bottom:
            if min(z[i : i + 2]) < d < max(z[i : i + 2]):
                knots.append(x[i] + (x[i + 1] - x[i]) * (d - z[i]) / dz)
    a = np.unique(np.round(np.r_[knots, np.linspace(x[0], x[-1], n + 1)], 11))
    depth = np.interp(a, x, z)
    b = np.diff(a)
    X = a[:-1] + b / 2
    Z = (depth[:-1] + depth[1:]) / 2
    L = np.hypot(b, np.diff(depth))
    W = np.zeros_like(b)
    for top, l in zip([0, *bottom[:-1]], layers, strict=True):
        W += l["saturatedWeight"] * np.clip(Z - top, 0, l["bottom"] - top)
    W += (
        ((X > 0) & (X < B))
        * w["baseThickness"]
        * (w["unitWeight"] - layers[0]["saturatedWeight"])
    )
    W += (X > 0) * 9810 * h
    W *= b
    moment = -X * W
    i = np.searchsorted(a, 0.0)
    W[i] += w["unitWeight"] * w["area"] * w["height"]
    H = np.zeros_like(b)
    H[i] = 9810 * h * h / 2
    moment[i] += H[i] * h / 3
    # Resolve known hydrostatic side pressures separately so that the
    # inclination law acts on effective interslice forces only.
    heads = h * np.clip(a / B, 0, 1)
    P = 9810 * depth * (heads + depth / 2)
    Mp = 9810 * depth**2 * (heads / 2 + depth / 3)
    H += np.diff(P)
    moment -= np.diff(Mp)
    U = L * (9810 * Z + 9810 * h * np.clip(X / B, 0, 1))
    index = np.searchsorted(bottom, Z)
    c = np.array([l["material"]["c"] for l in layers])[index]
    tan = np.tan(np.deg2rad([l["material"]["phi"] for l in layers]))[index]
    # A segment along the underside is frictional, with no soil cohesion.
    base = (X > 0) & (X < B) & (Z == w["depth"]) & (np.diff(depth) == 0)
    c[base] = 0
    tan[base] = w["friction"]
    return a, depth, X, Z, b / L, -np.diff(depth) / L, W, H, moment, U, c * L, tan


def balance(data, method):
    a, z, x, d, C, S, W, H, M, U, cl, tan = data
    span = a[-1] - a[0]
    shape = {"Spencer": np.ones_like(a), "MP": np.sin(np.pi * (a - a[0]) / span)}[
        method
    ]
    scale = W.sum()

    def equations(y, full=False):
        F, lam = y
        left, right = lam * shape[:-1], lam * shape[1:]
        ax = -S + C * tan / F
        ay = C + S * tan / F
        bx = -S * U + C * cl / F - H
        by = C * U + S * cl / F - W
        den = ay - right * ax
        # E_right = p E_left + q from slice force equilibrium.
        p = (ay - left * ax) / den
        q = (bx * ay - by * ax) / den
        product = np.cumprod(p)
        E = product * np.cumsum(q / product)
        old = np.r_[0.0, E[:-1]]
        N = (right * bx - by + (right - left) * old) / den
        fx = ax * N + bx + H
        fy = ay * N + by + W
        moments = np.cumsum(x * fy + d * fx + M)
        residual = np.array([E[-1] / scale, moments[-1] / (scale * span)])
        if full:
            force = (
                max(
                    abs(fx - H + old - E).max(),
                    abs(fy - W + left * old - right * E).max(),
                )
                / scale
            )
            thrust = moments[:-1] / E[:-1] - a[1:-1] * right[:-1]
            return residual, force, N, E[:-1], thrust, den
        return residual

    with np.errstate(all="ignore"):
        for guess in [(6.0, 0.2), (3.0, -0.1), (12.0, 0.5)]:
            opt = root(equations, guess, tol=1e-10)
            F, lam = opt.x
            if not opt.success or not 0 < F < 100 or abs(lam) > 2:
                continue
            r, force, N, E, t, den = equations(opt.x, True)
            if (
                not np.isfinite(np.r_[r, force, N, E, t, den]).all()
                or max(abs(r)) > 1e-8
                or force > 1e-8
                or den.min() < 1e-5
            ):
                continue
            reason = "ok"
            if N.min() < -1e-5 or E.min() <= 0:
                reason = "tension"
            elif t.min() < -1e-6 or (t - z[1:-1]).max() > 1e-6:
                reason = "thrustOutside"
            return {
                "factor": float(F),
                "lambda": float(lam),
                "residual": float(max(force, max(abs(r)))),
                "status": reason,
                "minNormal": float(N.min()),
                "minInterslice": float(E.min()),
                "thrustExcess": float(max(-t.min(), (t - z[1:-1]).max())),
            }
    return {"status": "unresolved"}


def paths(m):
    from itertools import product

    B = m["wall"]["width"]
    d0 = m["wall"]["depth"]
    for depth, l, r, bend, exit_bend, crack in product(
        (d0, 1.0, 1.5, 2.0, 3.0, 4.25, 5.5, 8.0, 10.0),
        (0.75, 1.5, 2.5, 4.0),
        (0.5, 1.0, 2.0, 3.0),
        (0.35, 0.5, 0.75),
        (0.35, 0.5, 0.75),
        (0.0, 0.5),
    ):
        L, R = l * depth, r * depth
        if max(L, R) > m["mesh"]["reach"]:
            continue
        yield [
            (-L, 0.0),
            (-L / 2, depth * bend),
            (0.0, depth),
            (B, depth),
            (B + R / 2, crack + (depth - crack) * exit_bend),
            (B + R, crack),
        ]


def search(m):
    rows = []
    for points in paths(m):
        data = slices(m, points, 48)
        for method in ("Spencer", "MP"):
            row = {
                "points": points,
                "method": method,
                "checks": [balance(data, method)],
            }
            for n in (96, 192, 384, 768):
                if row["checks"][-1]["status"] != "ok":
                    break
                row["checks"].append(balance(slices(m, points, n), method))
            row["status"] = row["checks"][-1]["status"]
            if row["status"] == "ok":
                vals = [s["factor"] for s in row["checks"]]
                if any(abs(a / b - 1) >= 0.01 for a, b in itertools.pairwise(vals)):
                    row["status"] = "sensitive"
            rows.append(row)
    return rows
