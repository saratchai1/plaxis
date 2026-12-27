"""Finite base projection, coupled service and frozen reduction."""

import json
from pathlib import Path

import numpy as np

from crossv6.coupled57 import Coupled
from crossv6.wall53 import model

ROOT = Path("runs/round57")


def run(k, t, half=False):
    ROOT.mkdir(parents=True, exist_ok=True)
    name = f"L{k}T{t:g}" + ("half" if half else "")
    w = Coupled(k, t)
    d = {
        "level": k,
        "T": t,
        "half": half,
        "history": [],
        "failed": [],
        "globalFS": None,
        "designApproval": False,
    }

    def save(stop=None):
        d["stop"] = stop
        (ROOT / f"{name}.json").write_text(json.dumps(d, allow_nan=False))

    def snapshot(tag):
        np.savez_compressed(
            ROOT / f"{name}-{tag}.npz",
            u=w.u,
            p=w.p,
            slip=w.contact.slip,
            stress=w.s.soil.sigma,
            updated=w.body.x,
            cells=w.s.m.e,
            ids=w.contact.projection(w.u)[1],
        )

    day = h = g = 0.0
    for i, a in enumerate(model(k)["stages"]):
        for j in range(a["steps"]):
            end = (j + 1) / a["steps"]
            H = a["head"] * (end if a.get("ramp") else 1.0)
            G = end if i == 0 else 1.0
            duration = a["duration"] / a["steps"]
            left, right = 0.0, 1.0
            while left < 1:
                try:
                    row = w.service(
                        (right - left) * duration,
                        h + (H - h) * right,
                        g + (G - g) * right,
                    )
                except (ValueError, RuntimeError, FloatingPointError) as exc:
                    d["failed"].append(
                        {"day": day + right * duration / 86400, "reason": str(exc)}
                    )
                    if right - left <= 1 / 64:
                        return save("service")
                    right = (left + right) / 2
                    save()
                    continue
                row["day"] = day + right * duration / 86400
                d["history"].append(row)
                save()
                left, right = right, min(1.0, 2 * right - left)
            day += duration / 86400
            h, g = H, G
    snapshot("service")
    f = 1.0
    while f < 4.75:
        m = 16 if half and f >= 2.5 else 8
        target = (int(f * m) + 1) / m
        while True:
            try:
                row = w.step(w.p, h, g, target)
                break
            except (ValueError, RuntimeError, FloatingPointError) as exc:
                d["failed"].append({"factor": target, "reason": str(exc)})
                if target - f <= 1 / 128:
                    snapshot("end")
                    return save("reduction")
                target = (target + f) / 2
                save()
        f = target
        state = w.contact.evaluate(w.u, w.p, f, False)[2]
        row.update(w.contact.metrics(w.u, state))
        d["history"].append(row)
        if f in (2.5, 4.0):
            snapshot(str(f))
        save()
        if abs(row["crestUx"]) > 0.26:
            snapshot("end")
            return save("drift")
    snapshot("end")
    save("cap")


if __name__ == "__main__":
    import sys

    run(int(sys.argv[1]), float(sys.argv[2]), "--half" in sys.argv)
