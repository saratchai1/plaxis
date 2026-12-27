"""Nava Nakorn wall, integrated mechanical contact. SI per metre."""

import json
from copy import deepcopy
from pathlib import Path

import numpy as np
from scipy.sparse import csr_matrix

from crossv6.wall53 import model, penalty
from general.flood import WallSystem, weaken
from general.localization import shear
from general.wall_mechanism import persistence

ROOT = Path("runs/round54")


def integrate(b, order):
    """Replace the mechanical trace only, before any slip has accumulated."""
    if order not in (2, 3, 4) or np.any(b.slip) or b.transfer != "consistent":
        raise ValueError("Expected virgin contact and consistent pressure transfer")
    nv = len(b.face_lengths)
    points, weights = np.polynomial.legendre.leggauss(order)
    rows = []
    widths = []
    for start, lengths in [
        (0, [b.length] * b.b),
        (b.b + 1, b.face_lengths),
        (b.b + nv + 2, b.face_lengths),
    ]:
        for j, L in enumerate(lengths):
            for t, w in zip((1 + points) / 2, weights, strict=True):
                row = np.zeros(b.N.shape[0])
                row[start + j : start + j + 2] = 1 - t, t
                rows.append(row)
                widths.append(w * L / 2)
    P = csr_matrix(rows)
    N = (P @ b.N).tolil()
    for j in range(b.b):
        col = b.m.width + 3 * j
        for k, t in enumerate((1 + points) / 2):
            N[order * j + k, col + 1 : col + 6] = [
                -((1 - t) ** 2) * (1 + 2 * t),
                -b.length * t * (1 - t) ** 2,
                0,
                -t * t * (3 - 2 * t),
                b.length * t * t * (1 - t),
            ]
    b.N = N.tocsr()
    b.T = P @ b.T
    b.initial = P @ b.initial
    b.wt = np.array(widths)
    b.slip = np.zeros_like(b.wt)
    b.trace = P
    b.count = order * b.b
    b.abscissa = P[: b.count, : b.b + 1] @ np.linspace(0, b.w["width"], b.b + 1)


def setup(level, order, ratio, length, radius=None):
    m = model(level)
    m["layers"][0]["material"]["tensileStrength"] *= ratio
    s = WallSystem(m, relative_beam=True, nested=True)
    s.soil.batch = True
    s.soil.laws[0].screen = True
    if length:
        s.jump = penalty(s, length, radius=radius)
    if order:
        integrate(s.base, order)
    else:
        s.base.count = s.base.b + 1
        s.base.abscissa = np.linspace(0, 1.3, s.base.count)
    return m, s


def measure(system, f, residual):
    b = system.base
    n = b.count
    w = b.wt[:n]
    normal = np.maximum(0, b.initial + b.w["kn"] * (b.N @ system.u))
    tang = b.w["kt"] * (b.T @ system.u - b.slip)
    if np.any(abs(tang) > normal * b.w["friction"] / f + 1e-6):
        raise ValueError("Friction envelope")
    N = normal[:n] @ w
    if N <= 0:
        raise ValueError("Detached base")
    gap = np.maximum(0, -(b.N @ system.u)[:n] - b.initial[:n] / b.w["kn"])
    q = system.u[-b.size :].reshape(-1, 3)
    return {
        "factor": f,
        "residual": residual,
        "crestUx": b.outputs(system.u, 1.4, 1.0)["crestUx"],
        "settlement": -float(np.trapezoid(q[:, 1], dx=b.length) / 1.3),
        "rotation": q[0, 2],
        "normal": N,
        "center": (b.abscissa * normal[:n]) @ w / N,
        "frictionUse": abs(tang[:n] @ w) * f / (b.w["friction"] * N),
        "maxGap": max(gap),
        "openWidth": w @ (gap > 1.0e-9),
        "slip": (b.slip[:n] * normal[:n]) @ w / N,
    }


def follow(ref, s, previous, f, last, arc, r, save, refine):
    from general.wall_arc import advance

    ds = 0.15
    r["arc"] = []
    for _ in range(arc):
        while True:
            try:
                trial, info = advance(
                    ref, s, previous, f, 1.4, ds, relative=True, refine=refine
                )
                break
            except (RuntimeError, ValueError, FloatingPointError) as e:
                r["failed"].append({"ds": ds, "after": f, "reason": str(e)})
                if ds <= 0.01875:
                    r["arcStop"] = "cutback"
                    return
                ds /= 2
        target = info["factor"]
        row = measure(trial, target, info["residuals"][-1])
        gamma = shear(trial.soil.ep - s.soil.ep)
        row.update(
            ds=ds,
            bands=persistence(s.m, last, gamma, 1.3, 0.7, 1.0e-4),
            work=info["directionWork"],
            lagged=info["laggedDirectionWork"],
        )
        r["arc"].append(row)
        save()
        last = gamma
        previous = (s.u, f)
        s, f = trial, target
        if abs(row["crestUx"]) > 0.13:
            r["arcStop"] = "10% width drift"
            return
    r["arcStop"] = "budget"


def run(name, level, order, ratio, length, arc=0, radius=None, refine=False):
    ROOT.mkdir(exist_ok=True, parents=True)
    m, s = setup(level, order, ratio, length, radius)
    r = {
        "name": name,
        "refine": refine,
        "model": m,
        "order": order,
        "length": length,
        "cells": s.m.ne,
        "radius": radius,
        "history": [],
        "failed": [],
        "globalFS": None,
        "designApproval": False,
    }

    def save(stop=None):
        r["stop"] = stop
        (ROOT / f"{name}.json").write_text(json.dumps(r, allow_nan=False))
        return r

    day = 0.0
    for i, stage in enumerate(m["stages"]):
        for j in range(stage["steps"]):
            dt = stage["duration"] / stage["steps"]
            frac = (j + 1) / stage["steps"]
            h = stage["head"] * (frac if stage.get("ramp") else 1.0)
            try:
                out = s.step(h, 1.0 if i else frac, dt, robust=True)
            except (ValueError, RuntimeError, FloatingPointError) as exc:
                r["failed"].append({"stage": i, "step": j, "reason": str(exc)})
                return save("service")
            day += dt / 86400
            r["history"].append(
                {
                    "day": day,
                    "crestUx": out["crestUx"],
                    "residual": out["iterations"][-1],
                    "water": out["water"]["cumulativeError"],
                }
            )
            save()
    ref = s
    r["service"] = measure(s, 1.0, out["iterations"][-1])
    r["pressure"] = s.p.tolist()
    save()
    last = None
    f = 1.0
    while f < 2.5:
        target = (int(f * 4) + 1) / 4
        while True:
            trial = deepcopy(s)
            weaken(trial, ref, target)
            try:
                out = trial.step(h, 1.0, 0.0, target, robust=True, subdivide=True)
            except (ValueError, RuntimeError, FloatingPointError) as exc:
                r["failed"].append({"factor": target, "reason": str(exc)})
                save()
                if target - f <= 1 / 128:
                    return save("reduction")
                target = (target + f) / 2
                continue
            break
        if not np.array_equal(trial.p, ref.p):
            raise ValueError("Pressure drift")
        row = measure(trial, target, out["iterations"][-1])
        gamma = shear(trial.soil.ep - s.soil.ep)
        if last is not None:
            row["bands"] = persistence(s.m, last, gamma, 1.3, 0.7, 1.0e-4)
        last = gamma
        previous = (s.u, f)
        s, f = trial, target
        r["history"].append(row)
        save()
    if arc:
        follow(ref, s, previous, f, last, arc, r, save, refine)
    return save("budget")
