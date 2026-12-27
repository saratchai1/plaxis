"""Repeat the two rejected half-step planes without changing the contact model."""

import json
from pathlib import Path

import numpy as np

from crossv6.arc58 import ROOT as OLD
from crossv6.arc58 import advance, read, save_state
from crossv6.check58 import equations, load
from general.mesh import require

ROOT = Path("runs/round59")


def recover(t):
    ROOT.mkdir(parents=True, exist_ok=True)
    name = f"arcL6T{t:g}Chalf"
    d = read(name)
    fail = d["failed"][-1]
    file = OLD / f"{name}.npz"
    w = load(d["source"], file)
    require(
        w.factor == fail["after"] and not read("retry-" + name)["accepted"],
        "Not the rejected half step",
    )
    with np.load(file) as z:
        prev = z["previous"], d["history"][-2]["factor"]
    data = {
        "source": name,
        "failed": [],
        "history": [],
        "globalFS": None,
        "designApproval": False,
        "prior": fail,
    }
    key = f"recover{t:g}"

    def save(stop=None):
        data["stop"] = stop
        (ROOT / f"{key}.json").write_text(json.dumps(data, allow_nan=False))

    for i in range(6):
        ds = 0.11 if i else fail["ds"]
        before = w.u.copy(), w.factor
        while True:
            try:
                row, _ = advance(w, prev, ds, committed_start=True, nonmonotone=True)
                break
            except (ValueError, FloatingPointError, RuntimeError) as exc:
                data["failed"].append({"ds": ds, "after": w.factor, "reason": str(exc)})
                if ds <= 0.0275:
                    return save("cutback")
                ds /= 2
        row["freeError"] = equations(w)[-1]
        data["history"].append(row)
        prev = before
        save_state(w, ROOT / f"{key}-{i}.npz", before[0])
        save()
        if abs(row["crestUx"]) >= 0.26:
            return save("comparison")
    save("budget")


if __name__ == "__main__":
    import sys

    recover(float(sys.argv[1]))


def control(t):
    # Same plane and committed state as recover, different initial displacement.
    name = f"arcL6T{t:g}Chalf"
    d = read(name)
    file = OLD / f"{name}.npz"
    w = load(d["source"], file)
    with np.load(file) as z:
        prev = z["previous"], d["history"][-2]["factor"]
    ds = d["failed"][-1]["ds"]
    trials = []
    for step in (ds / 2, ds):
        try:
            row, _ = advance(w, prev, step, nonmonotone=step == ds)
        except (ValueError, RuntimeError, FloatingPointError) as exc:
            trials.append({"ds": step, "rejected": str(exc)})
        else:
            row["freeError"] = equations(w)[-1]
            trials.append(row)
            if step != ds:
                w = load(d["source"], file)
            else:
                save_state(w, ROOT / f"alternate{t:g}.npz", prev[0])
    (ROOT / f"control{t:g}.json").write_text(json.dumps(trials, allow_nan=False))
