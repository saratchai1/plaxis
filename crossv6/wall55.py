"""Coupled interface seepage and wall continuation. SI per metre."""

import json
from copy import deepcopy
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix

from crossv6.study54 import CASES
from crossv6.wall54 import follow, measure, setup
from general.flood import WATER, weaken
from general.localization import shear
from general.wall_mechanism import persistence

ROOT = Path("runs/round55")
FAILED = ("g05", "g06", "patch146", "patch216", "patch226", "patch246", "limit256_6")


def channel(s, T):
    """Continuous saturated interface, two faces connected by the underside."""
    if not np.isfinite(T) or T < 0:
        raise ValueError("Invalid transmissivity")
    b = s.base
    left, right = np.split(b.nodes[b.b + 1 :], 2)
    ids = np.r_[left, b.nodes[1 : b.b], right[::-1]]
    ds = np.linalg.norm(np.diff(s.m.x[ids], axis=0), axis=1)
    a = np.arange(len(ds))
    D = coo_matrix(
        (
            np.tile([-1.0, 1.0], len(ds)),
            (np.repeat(a, 2), np.column_stack([ids[:-1], ids[1:]]).ravel()),
        ),
        shape=(len(ds), s.m.n),
    ).tocsr()
    if T:
        s.s.H = s.s.H + D.T @ D.multiply((T / WATER / ds)[:, None])
    return ids, ds


def run(
    name,
    source,
    T=0.0,
    window=4,
    maximum=1.0,
    arc=0,
    divisions=1,
    fast=False,
    step=0.25,
    ramp=0,
    hold=0,
):
    if (
        not name
        or Path(name).name != name
        or step not in (0.125, 0.25)
        or maximum not in (1.0, 2.5)
        or divisions not in (1, 2)
        or not all(type(v) is int and 0 <= v <= 32 for v in (ramp, hold, arc))
        or (arc and maximum != 2.5)
    ):
        raise ValueError("Invalid offline wall study")
    level, order, ratio, length, _, radius, *_ = CASES[source]
    m, s = setup(level, order, ratio, length, radius)
    s.soil.batch_return = fast
    ids, ds = channel(s, T)
    ROOT.mkdir(exist_ok=True, parents=True)
    path = ROOT / (name + ".json")
    r = {
        "name": name,
        "ramp": ramp,
        "hold": hold,
        "fast": fast,
        "step": step,
        "source": source,
        "T": T,
        "window": window,
        "maximum": maximum,
        "divisions": divisions,
        "history": [],
        "failed": [],
        "globalFS": None,
        "designApproval": False,
    }

    def save(stop=None):
        r["stop"] = stop
        path.write_text(json.dumps(r, allow_nan=False))
        return r

    start = 0.0
    for i, stage in enumerate(m["stages"]):
        count = stage["steps"] * (divisions if i else 1)
        if i == 1 and ramp:
            count = ramp
        if i >= 2 and hold:
            count = hold
        for j in range(count):
            left = j / count
            end = target = (j + 1) / count
            while left < end:
                dt = (target - left) * stage["duration"]
                h = stage["head"] * (target if stage.get("ramp") else 1.0)
                trial = deepcopy(s)
                try:
                    out = trial.step(
                        h,
                        1.0 if i else target,
                        dt,
                        robust=True,
                        window=window,
                        max_iterations=120 if fast and window == 1 else None,
                    )
                except (ValueError, RuntimeError, FloatingPointError) as e:
                    r["failed"].append(
                        {"stage": i, "dt": dt, "head": h, "reason": str(e)}
                    )
                    if target - left <= 1 / (count * 32):
                        return save("service")
                    target = (left + target) / 2
                    save()
                    continue
                s = trial
                q = -T * np.diff(s.p[ids]) / ds / WATER
                ledger = out["water"]
                r["history"].append(
                    {
                        "day": (start + stage["duration"] * target) / 86400,
                        "dt": dt,
                        "head": h,
                        "crest": out["crestUx"],
                        "iterations": len(out["iterations"]),
                        "residual": out["iterations"][-1],
                        "water": ledger,
                        "uplift": out["baseUplift"],
                        "qMid": q[len(q) // 2],
                        "toe": s.p[s.base.nodes[0]],
                        "heel": s.p[s.base.nodes[s.base.b]],
                    }
                )
                left, target = target, min(end, 2 * target - left)
                save()
        start += stage["duration"]
    r["pressure"] = s.p.tolist()
    r["service"] = measure(s, 1.0, out["iterations"][-1])
    r["trace"] = (s.p[ids] / WATER).tolist()
    r["distance"] = np.r_[0.0, np.cumsum(ds)].tolist()
    save()
    if maximum == 1.0:
        return save("budget")
    ref = s
    f = 1.0
    last = None
    r["reduction"] = []
    while f < maximum:
        target = min(maximum, (int(f / step) + 1) * step)
        while True:
            trial = deepcopy(s)
            weaken(trial, ref, target)
            try:
                out = trial.step(h, 1.0, 0.0, target, robust=True, subdivide=True)
            except (ValueError, RuntimeError, FloatingPointError) as e:
                r["failed"].append({"factor": target, "reason": str(e)})
                if target - f <= 1 / 128:
                    return save("reduction")
                target = (target + f) / 2
                save()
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
        r["reduction"].append(row)
        save()
    if arc:
        follow(ref, s, previous, f, last, arc, r, save, True)
    return save("budget")
