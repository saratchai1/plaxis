"""Repeat the same rejected arc plane from the last accepted geometry."""

import json

import numpy as np

from crossv6.arc58 import ROOT, advance, read, save_state
from crossv6.check58 import equations, load
from general.mesh import require


def retry(key):
    d = read(key)
    if d["stop"] != "cutback" or not d["history"]:
        return
    failure = d["failed"][-1]
    file = ROOT / f"{key}.npz"
    w = load(d["source"], file)
    with np.load(file) as z:
        old = z["previous"]
    fo = d["history"][-2]["factor"] if len(d["history"]) > 1 else 4.0
    require(
        w.factor == failure["after"] and len(d["history"]) >= 1, "No previous secant"
    )
    result = {"key": key, "attempt": failure, "accepted": False, "globalFS": None}
    u = w.u.copy()
    try:
        row, _ = advance(w, (old, fo), failure["ds"], committed_start=True)
    except (ValueError, RuntimeError, FloatingPointError) as exc:
        result["reason"] = str(exc)
    else:
        result.update(accepted=True, row=row, error=equations(w)[-1])
        save_state(w, ROOT / f"retry-{key}.npz", u)
    (ROOT / f"retry-{key}.json").write_text(json.dumps(result, allow_nan=False))
    return result
