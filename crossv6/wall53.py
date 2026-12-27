"""Matched-grid wall continuation in SI units."""

import json
from copy import deepcopy
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix, diags, eye, kron

from crossv6.wall50 import case
from crossv6.wall51 import motion
from general.flood import WallSystem, weaken
from general.localization import shear
from general.wall_mechanism import interface, persistence
from general.wall_rocking import support

ROOT = Path("runs/round53")


def model(level):
    m = case(0.3, 1, level)
    m["mesh"]["base"] = 64
    for split in m["mesh"]["grading"]["refine"][1:]:
        split.update(faces=False, tip=True)
    return m


def penalty(sys, length, *, radius=None):
    """Integrate jumps of both normal derivatives along shared top-layer edges."""
    if not np.isfinite(length) or length <= 0:
        raise ValueError("Positive stabilization length required")
    if radius is not None and (not np.isfinite(radius) or radius <= 0):
        raise ValueError("Positive patch radius required")
    m = sys.m
    rows, cols, values, weights = [], [], [], []
    edges = {}
    for i, nodes in enumerate(m.e):
        if m.m[i] != 0:
            continue
        for j in range(4):
            a, b = nodes[j], nodes[(j + 1) % 4]
            c, d = nodes[(j + 2) % 4], nodes[(j + 3) % 4]
            edges[a, b] = c, d
            if (b, a) not in edges:
                continue
            e, f = edges[b, a]
            if radius is not None:
                x, y = (m.x[a] + m.x[b]) / 2
                wall = sys.base.w
                distance = np.hypot(
                    min(abs(x), abs(x - wall["width"])), y + wall["depth"]
                )
                if distance >= radius:
                    continue
            L = np.linalg.norm(m.x[b] - m.x[a])
            h = np.linalg.norm(m.x[a] - m.x[d])
            g = np.linalg.norm(m.x[a] - m.x[e])
            for t in [0.5 - 0.5 / np.sqrt(3), 0.5 + 0.5 / np.sqrt(3)]:
                for v, n, p, q in [(t, a, d, e), (1 - t, b, c, f)]:
                    rows.extend([len(weights)] * 3)
                    cols.extend([n, p, q])
                    values.extend([-(1 / g + 1 / h) * v, v / h, v / g])
                scale = (h + g) / 2
                weights.append(L / 2 * length**2 / scale)
    D = coo_matrix((values, (rows, cols)), shape=(len(weights), m.n)).tocsr()
    mat = sys.soil.laws[0]
    G = mat.E / (2 * (1 + mat.nu))
    return kron(D.T @ diags(np.array(weights) * G) @ D, eye(2), format="csr")


REFERENCE = 6.717
SPAN = 1.3 / 64


def run(name, level, time=1, step=0.25, maximum=2.5, length=0.0, static=False):
    if step not in (0.25, 0.125, 0.0625) or time not in (1, 2) or not 1 <= maximum <= 8:
        raise ValueError("Unsupported wall continuation grid")
    m = model(level)
    current = WallSystem(m, relative_beam=True, nested=True)
    current.soil.batch = True
    if length:
        current.jump = penalty(current, length)
    ROOT.mkdir(parents=True, exist_ok=True)
    file = ROOT / f"{name}.json"
    r = {
        "name": name,
        "length": length,
        "model": m,
        "cells": current.m.ne,
        "time": time,
        "step": step,
        "maximum": maximum,
        "history": [],
        "globalFS": None,
        "designApproval": False,
    }

    def save():
        file.write_text(json.dumps(r, allow_nan=False))

    def stop(reason):
        r["stop"] = reason
        save()
        return r

    def record(trial, s, f):
        row = motion(trial, s, f)
        row.update(
            iterations=s["iterations"],
            water=s["water"],
            forceError=s["equilibriumResidual"],
            retries=s["searchRetries"],
            accepted=True,
            interface=interface(s, trial.base, f),
            pressure=s["contactNormal"][:65],
            gap=s["contactOpening"][:65],
        )
        if length:
            v = trial.u[: trial.m.width]
            row["jumpEnergy"] = float(v @ (trial.jump @ v)) / 2
        return row

    start = 0.0
    h = 0.0
    for i, stage in enumerate(m["stages"]):
        old = h
        h = stage["head"]
        count = stage["steps"] * (time if i else 1)
        for j in range(count):
            left = j / count
            end = (j + 1) / count
            target = end
            while left < end:
                head = old + (h - old) * target if stage.get("ramp") else h
                dt = (target - left) * stage["duration"]
                trial = deepcopy(current)
                meta = {
                    "stage": i,
                    "day": (start + target * stage["duration"]) / 86400,
                    "dt": dt,
                    "head": head,
                }
                try:
                    s = trial.step(
                        head, 1.0 if i else target, dt, robust=True, subdivide=True
                    )
                except (ValueError, RuntimeError, FloatingPointError) as exc:
                    r["history"].append(dict(meta, accepted=False, reason=str(exc)))
                    save()
                    if target - left <= 1 / (count * 128):
                        return stop("time cutback")
                    target = (target + left) / 2
                    continue
                r["history"].append(dict(record(trial, s, 1.0), **meta))
                save()
                current = trial
                left, target = target, min(end, 2 * target - left)
        start += stage["duration"]
    if static:
        from general.wall_limit import bracket, check_factor

        r["servicePressure"] = current.p.tolist()
        save()
        try:
            r["referenceCheck"] = check_factor(current, h, REFERENCE)
            save()
            bounds = bracket(current, h)
            a = np.array(bounds.pop("cellActivity"))
            i = int(a.argmax())
            r["static"] = dict(
                bounds, peak=float(a[i]), location=current.m.X[i].mean(axis=0).tolist()
            )
        except (ValueError, RuntimeError) as e:
            r["staticFailure"] = str(e)
        save()
    ref = current
    last = None
    f = 1.0
    while f < maximum:
        target = min(maximum, (int(f / step) + 1) * step)
        while True:
            trial = deepcopy(current)
            weaken(trial, ref, target)
            try:
                s = trial.step(h, 1.0, 0.0, target, robust=True, subdivide=True)
            except (ValueError, RuntimeError, FloatingPointError) as exc:
                r["history"].append(
                    {
                        "stage": 6,
                        "factor": target,
                        "accepted": False,
                        "reason": str(exc),
                    }
                )
                save()
                if target - f <= 1 / 512:
                    return stop("factor cutback")
                target = (target + f) / 2
                continue
            if not np.array_equal(trial.p, ref.p):
                raise ValueError("Pressure changed")
            if (
                support(s["contactNormal"][:65], s["contactOpening"][:65], 1.3)[
                    "contact"
                ]
                == "detached"
            ):
                return stop("detached")
            row = record(trial, s, target)
            gamma = shear(trial.soil.ep - current.soil.ep)
            if last is not None:
                row["bands"] = persistence(trial.m, last, gamma, 1.3, 0.7, 0.0001)
            last = gamma
            r["history"].append(dict(row, stage=6))
            save()
            current, f = trial, target
            break
    return stop("budget")


FAMILIES = {"mesh": 1.0, "half": 0.5, "quarter": 0.25, "eighth": 0.125}
CASES = {
    f"{family}{k}": (k, 1, 0.25, 2.5, SPAN * scale, family == "mesh")
    for family, scale in FAMILIES.items()
    for k in range(3, 7)
}
CASES.update({f"time{k}": (k, 2, 0.125, 2.5, SPAN, False) for k in (5, 6)})
CASES.update({f"tip{k}": (k, 1, 0.125, 2.5, 0.0, False) for k in (5, 6)})


CASES.update({f"local{k}": (k, 1, 0.25, 2.5, 0.0, False) for k in (5, 6)})


def audit(r):
    from general.wall_rocking import path_screen

    k, time, step, end, length, static = CASES[r["name"]]
    if (
        r["model"] != model(k)
        or r["time"] != time
        or r["step"] != step
        or r["maximum"] != end
        or r.get("length", 0) != length
        or r["globalFS"] is not None
        or r["designApproval"] is not False
    ):
        raise ValueError("Unexpected study metadata")
    history = r["history"]
    accepted = [v for v in history if v["accepted"]]
    service = [v for v in accepted if v["stage"] < 6]
    reduction = accepted[len(service) :]
    stages = r["model"]["stages"]
    ends = np.cumsum([stage["duration"] for stage in stages])
    day = 0.0
    for v in service:
        i = int(np.searchsorted(ends, day * 86400 + 1.0e-5))
        day += v["dt"] / 86400
        if i >= len(stages) or i != v["stage"] or day * 86400 > ends[i] + 1.0e-5:
            raise ValueError("Stage sequence mismatch")
        head = stages[i]["head"] * ((day - 90) if stages[i].get("ramp") else 1)
        if abs(v["head"] - head) > 1e-8:
            raise ValueError("Stage head mismatch")
        if v["dt"] <= 0 or abs(v["day"] - day) > 1.0e-9 or v["factor"] != 1:
            raise ValueError("Invalid time history")
    complete = r["stop"] == "budget"
    if (
        not service
        or accepted[: len(service)] != service
        or ((complete or reduction) and abs(day - 211) > 1.0e-9)
        or (complete and accepted[-1]["factor"] != end)
        or (not complete and history[-1]["accepted"])
        or not all(0 <= v["residual"] <= 1e-8 for v in accepted)
    ):
        raise ValueError("Incomplete wall history")
    path = [service[-1], *reduction] if abs(day - 211) < 1.0e-9 else []
    samples = {}
    for v, screen in zip(path, path_screen(path, 1.3), strict=True):
        samples[str(v["factor"])] = {
            **{
                key: v[key]
                for key in [
                    "crestUx",
                    "settlement",
                    "maxGap",
                    "frictionUse",
                    "slip",
                    "residual",
                    "chord",
                    "rotation",
                ]
            },
            **screen,
            "jumpEnergy": v.get("jumpEnergy", 0.0),
        }
    result = {
        "cells": r["cells"],
        "length": length,
        "stop": r["stop"],
        "accepted": len(accepted),
        "rejected": len(history) - len(accepted),
        "lastDay": day,
        "samples": samples,
        "maxResidual": max(t["residual"] for t in accepted),
        "maxWaterError": max(abs(t["water"]["cumulativeError"]) for t in service),
        "maxHorizontalError": max(
            abs(t["interface"]["horizontalError"]) for t in accepted
        ),
        "schedule": [[t.get("day"), t["factor"]] for t in accepted],
    }
    if static:
        b = r["static"]
        c = r["referenceCheck"]
        trials = {v["factor"]: v for v in b["trials"]}
        if not (
            c["factor"] == REFERENCE
            and c["feasible"] is False
            and c["dualPa"] > 0.1
            and abs(c["dualPa"] - c["slackPa"]) < 0.1
            and 0 < b["upper"] - b["lower"] <= 0.005
            and trials[b["lower"]]["slackPa"] < 0 < trials[b["upper"]]["dualPa"]
            and all(
                max(v["residual"], v["dualResidual"]) < 1e-6 for v in [*b["trials"], c]
            )
        ):
            raise ValueError("Static certificate mismatch")
        result.update(static=b, referenceCheck=c)
    return result


def compare(a, b):
    fields = ["crestUx", "settlement"]
    return {
        f: {
            key: 100 * abs(row[key] - b[f][key]) / abs(b[f][key])
            for key in fields
            if b[f][key]
        }
        for f, row in a.items()
        if f in b
    }


def summarize():
    from crossv6.report53 import export

    cases = {}
    for name in CASES:
        r = json.loads((ROOT / f"{name}.json").read_text())
        if r["name"] != name:
            raise ValueError("Case name mismatch")
        cases[name] = audit(r)
    pairs = {}
    for family in [*FAMILIES, "time", "tip", "local"]:
        for k in range(3 if family in FAMILIES else 5, 6):
            a, b = (cases[f"{family}{j}"] for j in (k, k + 1))
            delta = compare(a["samples"], b["samples"])
            pairs[f"{family}{k}-{k + 1}"] = {
                "matched": a["schedule"] == b["schedule"],
                "percent": delta,
            }
    passed = all(
        p["matched"] and p["percent"].get("2.5", {}).get("crestUx", np.inf) < 1
        for name, p in pairs.items()
        if name.startswith("mesh")
    )
    sensitivity = {
        key: compare(cases[key + "6"]["samples"], cases["mesh6"]["samples"])
        for key in ("half", "quarter", "eighth", "time")
    }
    summary = {
        "cases": cases,
        "pairs": pairs,
        "sensitivity": sensitivity,
        "meshPass": passed,
        "reference": REFERENCE,
        "globalFS": None,
        "relativeError": None,
        "designApproval": False,
    }
    (ROOT / "summary.json").write_text(json.dumps(summary, indent=2, allow_nan=False))
    export(ROOT, summary)
    return summary


if __name__ == "__main__":
    import argparse
    from concurrent.futures import ProcessPoolExecutor

    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, choices=range(1, 17), default=1)
    parser.add_argument("--summarize-only", action="store_true")
    args = parser.parse_args()
    if not args.summarize_only:
        with ProcessPoolExecutor(args.workers) as pool:
            jobs = [pool.submit(run, name, *cfg) for name, cfg in CASES.items()]
            for job in jobs:
                job.result()
    if not summarize()["meshPass"]:
        raise SystemExit("Matched primary crest tolerance missed")
