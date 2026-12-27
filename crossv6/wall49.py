"""Offline frozen pressure case study for the Nava Nakorn wall."""

import json
from copy import deepcopy
from pathlib import Path

from general.flood import WallSystem, weaken

from .wall47 import model

ROOT = Path("runs/round49")


def start(mu):
    m = model(8)
    m["wall"]["friction"] = mu
    sys = WallSystem(m)
    old = 0.0
    for i, stage in enumerate(m["stages"]):
        h, n = stage["head"], stage["steps"]
        for j in range(1, n + 1):
            head = old + (h - old) * j / n if stage.get("ramp") else h
            service = sys.step(head, 1.0 if i else j / n, stage["duration"] / n)
        old = h
    current = sys
    factor = 1.0
    steps = [1.25, 1.5, 1.75, 2.0, 2.25, 2.5, 2.625] if mu == 0.30 else [1.125, 1.25]
    for f in steps:
        trial = deepcopy(current)
        weaken(trial, sys, f)
        state = trial.step(h, 1.0, 0.0, f)
        print(mu, f, state["crestUx"], state["settlement"], flush=True)
        previous = (current.u.copy(), factor)
        current, factor = trial, f
    return m, sys, current, previous, factor, service["crestUx"]


def trace(data, step, count, *, lag_first=False):
    import numpy as np

    from general.wall_arc import advance

    m, ref, current, previous, factor, crest = data
    mu = m["wall"]["friction"]
    path = ROOT / (f"arc-{mu}-{step}" + ("-lag" if lag_first else "") + ".json")
    ROOT.mkdir(exist_ok=True, parents=True)
    rows = []
    ds = step
    for _ in range(count + 5):
        try:
            trial, row = advance(
                ref,
                current,
                previous,
                factor,
                m["stages"][-1]["head"],
                ds,
                lag_first=lag_first,
            )
        except (ValueError, RuntimeError, FloatingPointError) as exc:
            row = {"accepted": False, "error": str(exc), "ds": ds}
            ds *= 0.5
        else:
            if not np.array_equal(trial.p, ref.p):
                raise ValueError("Pressure changed")
            previous = (current.u.copy(), factor)
            current, factor = trial, row["factor"]
            row.update(accepted=True, ds=ds)
        rows.append(row)
        print(row, flush=True)
        result = {
            "model": m,
            "serviceCrest": crest,
            "lagFirst": lag_first,
            "steps": rows,
            "globalFS": None,
            "designApproval": False,
        }
        path.write_text(json.dumps(result, allow_nan=False, indent=2))
        if ds < step / 16 or sum(t["accepted"] for t in rows) >= count:
            break
    return result


CASES = (
    (0.45, 0.05, 5, False),
    (0.45, 0.05, 5, True),
    (0.45, 0.025, 10, False),
    (0.45, 0.1, 48, False),
    (0.3, 0.04, 9, False),
    (0.3, 0.02, 9, False),
)


def summarize():
    from collections import Counter

    from .equilibrium49 import search
    from .report49 import render
    from .soil35 import MONTHS

    arcs = []
    for mu, step, count, lag in CASES:
        p = ROOT / (f"arc-{mu}-{step}" + ("-lag" if lag else "") + ".json")
        r = json.loads(p.read_text())
        accepted = [s for s in r["steps"] if s["accepted"]]
        if (
            r["model"]["wall"]["friction"] != mu
            or lag != r["lagFirst"]
            or r["designApproval"]
            or r["globalFS"] is not None
            or not accepted
            or any(
                not t["residuals"][-1] < 1e-8 or not 0 <= t["frictionUse"] <= 1 + 1e-7
                for t in accepted
            )
        ):
            raise ValueError("Invalid arc history")
        last = r["steps"][-1]
        if len(accepted) != count and last["accepted"]:
            raise ValueError("Incomplete arc study")
        arcs.append(
            {
                "mu": mu,
                "step": step,
                "lag": lag,
                "accepted": len(accepted),
                "rejected": len(r["steps"]) - len(accepted),
                "last": accepted[-1],
                "negative": sum(t["exactWork"] < -1e-8 for t in accepted),
                "stop": last.get("error", "step budget"),
            }
        )
    if abs(arcs[0]["last"]["crestUx"] - arcs[1]["last"]["crestUx"]) > 1e-8:
        raise ValueError("Contact iterations disagree")
    rows = search(model(8))
    (ROOT / "surfaces.json").write_text(json.dumps(rows, allow_nan=False))
    results = []
    for crack in (0.0, 0.5):
        for method in ("Spencer", "MP"):
            subset = [
                r for r in rows if r["method"] == method and r["points"][-1][1] == crack
            ]
            eligible = [r for r in subset if r["status"] == "ok"]
            best = min(eligible, key=lambda r: r["checks"][-1]["factor"], default=None)
            results.append(
                {
                    "method": method,
                    "crack": crack,
                    "counts": dict(Counter(r["status"] for r in subset)),
                    "minimum": best,
                }
            )
    common = [
        (a, b)
        for a, b in zip(rows[::2], rows[1::2], strict=True)
        if a["points"] == b["points"] and a["status"] == b["status"] == "ok"
    ]
    pair = min(
        common, key=lambda p: max(r["checks"][-1]["factor"] for r in p), default=None
    )
    summary = {
        "arcs": arcs,
        "methods": results,
        "shared": len(common),
        "pair": pair,
        "reference": MONTHS[-1],
        "globalFS": None,
        "designApproval": False,
    }
    (ROOT / "summary.json").write_text(json.dumps(summary, allow_nan=False, indent=2))
    (ROOT / "Round49.html").write_text(render(summary), encoding="utf-8")
    return summary


if __name__ == "__main__":
    for mu in (0.45, 0.3):
        data = start(mu)
        for key, step, count, lag in CASES:
            if mu == key:
                trace(data, step, count, lag_first=lag)
    summarize()
