"""Independent hydrostatic quadrature and displacement-controlled continuation."""

import itertools
import json

import numpy as np

from crossv6.arc58 import advance, point
from crossv6.check57 import checked
from crossv6.check58 import equations
from crossv6.follower59 import Following
from crossv6.path58 import restore, save_state
from crossv6.recover59 import ROOT
from crossv6.wall53 import REFERENCE
from general.flood import WATER
from general.localization import zones
from general.mesh import require
from general.wall_limit import solve_envelope


def integrate(b, q, h, g):
    _, v, angle = q
    c, s = np.cos(angle), np.sin(angle)
    R = np.array([[c, -s], [s, c]])
    L, d, H = b.w["width"], b.w["depth"], b.w["height"]
    out = np.zeros(3)

    def add(r, force):
        out[:2] += force
        out[2] += r[0] * force[1] - r[1] * force[0]

    add(
        R @ [0.0, d + 0.5 * H],
        np.array([0.0, -g * H * b.w["area"] * b.w["unitWeight"]]),
    )
    add(R @ [0.5 * L, 0.5 * b.w["baseThickness"]], np.array([0.0, -g * L * b.net]))
    if h:
        for length, axis, normal in [(H, 1, [-1.0, 0.0]), (L, 0, [0.0, -1.0])]:
            a = R @ [0.0, d]
            direction = R[:, axis]
            edges = [0.0, length]
            if direction[1]:
                edge = (h + d - v - a[1]) / direction[1]
                if 0 < edge < length:
                    edges.insert(1, edge)
            for left, right in itertools.pairwise(edges):
                for xi in (-1 / np.sqrt(3), 1 / np.sqrt(3)):
                    r = a + direction * (left + right + xi * (right - left)) / 2
                    pressure = WATER * max(0.0, d + h - v - r[1])
                    add(r, (R @ normal) * pressure * (right - left) / 2)
    return out


def verify(w, static=False, fractions=False):
    b = w.s.base
    applied = integrate(b, w.u[-3:], 1.4, 1.0)
    old = w.map.T @ b.load(1.4, 1.0)[-b.size :]
    extra = applied - old
    require(max(abs(extra - w.correction(w.u[-3:]))) < 1e-6, "Load quadrature")
    A, rhs, g, n, err = equations(w, extra)
    result = {
        "factor": w.factor,
        "applied": applied.tolist(),
        "freeError": err,
        "active": n,
    }
    if static:
        for name, f, penalty in [
            ("same", w.factor, g),
            ("reference", REFERENCE, g),
            ("withoutJump", REFERENCE, 0.0),
        ]:
            result[name] = checked(solve_envelope, w.ref, A, rhs - penalty, n, f)
    if fractions:
        for pct in (25, 50, 75):
            result[f"jump{pct}"] = checked(
                solve_envelope, w.ref, A, rhs - (pct / 100) * g, n, REFERENCE
            )
    return result


def read(n):
    return json.loads((ROOT / f"{n}.json").read_text())


def restart(k, t, path):
    w = Following(k, t)
    w.head, w.gravity = 1.4, 1.0
    old = restore(w, path)
    return w, old


def drive(k, t, half=False, *, early=False):
    source = f"L{k}T{t:g}C"
    key = ("sweep" if early else "drive") + source + ("half" if half else "")
    d = read(source)
    start = 3.5 if early else 4.0
    idx = next(i for i, r in enumerate(d["history"]) if r["factor"] == start)
    w, old = restart(k, t, ROOT / f"{source}-{start}.npz")
    prev = old, d["history"][idx - 1]["factor"]
    r = {
        "source": source,
        "half": half,
        "history": [],
        "failed": [],
        "globalFS": None,
        "designApproval": False,
        "initial": verify(w),
    }

    def save(stop=None):
        r["stop"] = stop
        if stop:
            save_state(w, ROOT / f"{key}-end.npz", prev[0])
            np.savez_compressed(
                ROOT / f"{key}-grid.npz", updated=w.body.x, cells=w.s.m.e
            )
        (ROOT / f"{key}.json").write_text(json.dumps(r, allow_nan=False))

    last = None
    for mm in range(210, 391, 30):
        goal = mm / 1000
        current = point(w, w.u, w.factor)[0] * 0.15
        if goal <= current + 1e-9:
            continue
        nominal = (goal - current) / (2 if half else 1)
        while goal - current > 1e-9:
            size = min(nominal, goal - current)
            before = w.u.copy(), w.factor
            while True:
                try:
                    row, rate = advance(
                        w,
                        prev,
                        size / 0.15,
                        committed_start=True,
                        nonmonotone=True,
                        displacement=True,
                    )
                    break
                except (ValueError, FloatingPointError, RuntimeError) as exc:
                    r["failed"].append(
                        {"after": w.factor, "size": size, "reason": str(exc)}
                    )
                    if size <= 0.00375 + 1e-10:
                        return save("cutback")
                    size *= 0.5
                    save()
            prev = before
            current = -row["crestUx"]
            row.update(verify(w))
            if last is not None:
                shared = np.minimum(rate, last)
                row["links"] = [
                    zones(w.s.m, shared, 1.3, 0.7, q)["connected"]
                    for q in (0.01, 0.02, 0.04, 0.08)
                ]
                np.save(ROOT / f"{key}-plastic.npy", shared)
            last = rate
            if abs(goal - current) < 2e-9:
                row["mm"] = mm
                save_state(w, ROOT / f"{key}-{mm}.npz", prev[0])
                current = goal
            r["history"].append(row)
            save()
            if row["minScaled"] < 0.04:
                return save("quality")
    save("drift")
