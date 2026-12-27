"""Continue selected corner paths after a verified predictor change."""

import json

import numpy as np

from crossv6.arc58 import ROOT, advance, read, save_state
from crossv6.check58 import check, load
from general.localization import zones


def resume(key):
    d = read(key)
    if d["stop"] != "cutback" or not d["history"]:
        return
    probe = read("retry-" + key)
    if not probe["accepted"]:
        return
    file = ROOT / f"retry-{key}.npz"
    w = load(d["source"], file)
    with np.load(file) as z:
        prev = z["previous"], d["history"][-1]["factor"]
    result = {
        "source": key,
        "history": [],
        "failed": [],
        "globalFS": None,
        "designApproval": False,
    }
    name = "resume-" + key

    def save(stop=None):
        result["stop"] = stop
        if stop:
            path = ROOT / f"{name}.npz"
            save_state(w, path, prev[0])
            result["static"] = check(d["source"], path)
        (ROOT / f"{name}.json").write_text(json.dumps(result, allow_nan=False))
        return result

    last = None
    for _ in range(6):
        ds = 0.22
        before = w.u.copy(), w.factor
        while True:
            try:
                r, rate = advance(w, prev, ds, committed_start=True)
                break
            except (ValueError, RuntimeError, FloatingPointError) as exc:
                result["failed"].append(
                    {"after": w.factor, "ds": ds, "reason": str(exc)}
                )
                if ds <= 0.0275:
                    return save("cutback")
                ds /= 2
        prev = before
        if last is not None:
            shared = np.minimum(last, rate)
            r["plasticLinks"] = [
                zones(w.s.m, shared, 1.3, 0.7, q)["connected"]
                for q in (0.01, 0.02, 0.04, 0.08)
            ]
            np.save(ROOT / f"{name}-plastic.npy", shared)
        last = rate
        result["history"].append(r)
        save()
        if r["minScaled"] < 0.04:
            return save("quality")
        if abs(r["crestUx"]) > 0.39:
            return save("drift")
    return save("budget")
