"""Under-base resolution and motion at common strength factors. SI."""

import json
from copy import deepcopy
from pathlib import Path

import numpy as np

from crossv6.wall50 import case
from general.flood import WallSystem, weaken
from general.localization import shear
from general.wall_mechanism import persistence

ROOT = Path("runs/round51/relative")
BASES = (8, 16, 32, 48, 64, 96, 128)


def motion(sys, s, factor):
    b = sys.base
    u = sys.u[-b.size :].reshape(-1, 3)
    k = b.b + 1
    w = b.wt[:k]
    x = np.linspace(0, b.w["width"], k)
    p = np.array(s["contactNormal"][:k])
    t = np.array(s["contactShear"][:k])
    total = p @ w
    capacity = total * b.w["friction"] / factor
    if capacity <= 0 or np.any(abs(t) > p * b.w["friction"] / factor + 1e-6):
        raise ValueError("Lost contact or invalid shear")
    slip = np.array(s["contactSlip"][:k])
    H = b.w["depth"] + b.w["height"]
    return {
        "factor": factor,
        "crestUx": s["crestUx"],
        "toeUx": u[0, 0],
        "rotation": u[0, 2],
        "rotationUx": -H * u[0, 2],
        "flexUx": s["crestUx"] - u[0, 0] + H * u[0, 2],
        "chord": (u[-1, 1] - u[0, 1]) / x[-1],
        "settlement": -w @ u[:, 1] / x[-1],
        "frictionUse": abs(t @ w) / capacity,
        "localUse": abs(t) @ w / capacity,
        "normal": total,
        "shear": t @ w,
        "center": (x * p) @ w / total,
        "slip": (slip * p) @ w / total,
        "maxGap": max(s["contactOpening"][:k]),
        "residual": s["iterations"][-1],
    }


def run(n, level=1, ratio=1, maximum=3.5):
    ROOT.mkdir(exist_ok=True, parents=True)
    m = case(0.3, ratio, level)
    m["mesh"]["base"] = n
    if level == 3 or n > 64:
        maximum = min(maximum, 2.5)
    if ratio == 0:
        # Repeat the no-tension sensitivity on a common finer time grid.
        maximum = min(maximum, 2.5)
        for stage in m["stages"][1:]:
            stage["steps"] *= 2
    sys = WallSystem(m, relative_beam=True)
    report = {
        "model": m,
        "cells": sys.m.ne,
        "history": [],
        "globalFS": None,
        "designApproval": False,
    }
    path = ROOT / f"base{n}_{level}_{ratio}.json"

    def save():
        path.write_text(json.dumps(report, indent=2, allow_nan=False))

    old = 0.0
    try:
        for i, stage in enumerate(m["stages"]):
            h, count = stage["head"], stage["steps"]
            for j in range(1, count + 1):
                head = old + (h - old) * j / count if stage.get("ramp") else h
                s = sys.step(head, 1.0 if i else j / count, stage["duration"] / count)
            old = h
            report["history"].append(dict(motion(sys, s, 1.0), stage=i, accepted=True))
            save()
    except (ValueError, RuntimeError, FloatingPointError) as exc:
        report["stop"] = str(exc)
        save()
        return report
    current = sys
    last = None
    f = 1.0
    while f < maximum:
        step = 0.25 if f < 2.5 else 0.125
        target = min(maximum, (int(f / step) + 1) * step)
        while True:
            trial = deepcopy(current)
            weaken(trial, sys, target)
            try:
                s = trial.step(h, 1.0, 0.0, target)
                row = motion(trial, s, target)
            except (ValueError, RuntimeError, FloatingPointError) as exc:
                report["history"].append(
                    {"accepted": False, "factor": target, "error": str(exc)}
                )
                save()
                if target - f <= 1 / 64:
                    report["stop"] = "cutback"
                    save()
                    return report
                target = (target + f) / 2
                continue
            if not np.array_equal(trial.p, sys.p):
                raise ValueError("Pressure changed")
            gamma = shear(trial.soil.ep - current.soil.ep)
            if last is not None:
                row["bands"] = persistence(
                    trial.m, last, gamma, m["wall"]["width"], m["wall"]["depth"], 0.0001
                )
            last = gamma
            report["history"].append(dict(row, accepted=True))
            save()
            current, f = trial, target
            break
    report["stop"] = "budget"
    save()
    return report


CASES = [(n, 1, 1) for n in BASES] + [
    (32, 2, 1),
    (64, 2, 1),
    (64, 3, 1),
    (32, 1, 0),
    (64, 1, 0),
]


def review(report):
    if (
        report["globalFS"] is not None
        or report["designApproval"] is not False
        or "stop" not in report
    ):
        raise ValueError("Invalid study status")
    accepted = [r for r in report["history"] if r["accepted"]]
    if [r.get("stage") for r in accepted[:6]] != list(range(6)):
        if report["stop"] in ("budget", "cutback"):
            raise ValueError("Missing service history")
        return {
            "cells": report["cells"],
            "stop": report["stop"],
            "events": [],
            "accepted": len(accepted),
            "rejected": len(report["history"]) - len(accepted),
            "last": None,
            "samples": {},
        }
    records = accepted[5:]
    events = []
    for i, r in enumerate(records):
        if not (
            0 <= r["residual"] <= 1e-8
            and 0 <= r["frictionUse"] <= r["localUse"] + 1e-9 <= 1 + 2e-9
            and r["normal"] > 0
            and 0 <= r["center"] <= report["model"]["wall"]["width"]
            and (i == 0 or r["factor"] > records[i - 1]["factor"])
        ):
            raise ValueError("Invalid motion or equilibrium")
        if i < 2:
            continue
        a, b, c = records[i - 2 : i + 1]
        sliding = (
            all(t["frictionUse"] >= 0.999 for t in (b, c))
            and (b["slip"] - a["slip"]) * (c["slip"] - b["slip"]) > 1e-10
        )
        rocking = (
            all(t["maxGap"] > 1e-5 for t in (b, c))
            and c["maxGap"] > b["maxGap"] > a["maxGap"]
            and (b["chord"] - a["chord"]) * (c["chord"] - b["chord"]) > 1e-10
        )
        band = all(t.get("bands") == [True] * 3 for t in (b, c))
        if rocking or sliding:
            events.append(
                {
                    "factor": c["factor"],
                    "sliding": sliding,
                    "rotation": rocking,
                    "band": band,
                }
            )
    return {
        "cells": report["cells"],
        "stop": report["stop"],
        "events": events,
        "accepted": len(accepted),
        "rejected": len(report["history"]) - len(accepted),
        "last": records[-1]["factor"],
        "samples": {str(t["factor"]): t for t in records},
    }


def difference(a, b):
    return {
        f: {
            k: 100 * abs(a["samples"][f][k] / t[k] - 1) if t[k] else None
            for k in ("crestUx", "settlement", "toeUx", "rotation")
        }
        for f, t in b["samples"].items()
        if f in a["samples"]
    }


def summarize():
    from crossv6.crack51 import scenarios
    from crossv6.report51 import export

    def read(name):
        return json.loads((ROOT / (name + ".json")).read_text())

    paths = {}
    for n, level, t in CASES:
        name = f"base{n}_{level}_{t}"
        report = read(name)
        expected = case(0.3, t, level)
        expected["mesh"]["base"] = n
        if t == 0:
            for stage in expected["stages"][1:]:
                stage["steps"] *= 2
        if report["model"] != expected:
            raise ValueError("Model mismatch")
        paths[name] = review(report)
    changes = {}
    for left, right in [
        (f"base{a}_1_1", f"base{b}_1_1")
        for a, b in (
            (8, 16),
            (16, 32),
            (32, 64),
            (48, 64),
            (64, 96),
            (96, 128),
            (64, 128),
        )
    ] + [
        ("base32_2_1", "base64_2_1"),
        ("base64_1_1", "base64_2_1"),
        ("base32_1_0", "base64_1_0"),
        ("base64_2_1", "base64_3_1"),
    ]:
        changes[left + "-" + right] = difference(paths[left], paths[right])
    cracks = {}
    for name in [f"crack{d}_{c}" for d, c in scenarios()] + ["local0.5", "local0.7"]:
        r = read(name)
        valid = r["valid"]
        if len(valid) != r["counts"].get("shared", 0):
            raise ValueError("Path count mismatch")
        minima = []
        for i in (0, 1):
            if valid:
                best = min(valid, key=lambda t: t["checks"][-1][i]["factor"])
                minima.append(
                    {
                        "points": best["points"],
                        "pair": [c["factor"] for c in best["checks"][-1]],
                    }
                )
        cracks[name] = {
            "shared": len(valid),
            "tested": sum(r["counts"].values()),
            "minima": minima,
        }
    result = {
        "paths": paths,
        "changesPct": changes,
        "cracks": cracks,
        "globalFS": None,
        "designApproval": False,
    }
    (ROOT / "summary.json").write_text(json.dumps(result, indent=2, allow_nan=False))
    export(ROOT, result)
    return result


if __name__ == "__main__":
    for args in CASES:
        run(*args)
    summarize()
