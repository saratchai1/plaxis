"""Rebuild full material histories and measure objective plastic increments."""

import json
from pathlib import Path

import numpy as np

from crossv6.wall57 import Coupled, model
from general.flood import weaken
from general.localization import shear, zones
from general.updated import polar, rotate
from mechanics.soil import History

ROOT = Path("runs/round58")


def plastic(w, u, ep):
    return increment(w.body.points, w.s.m.dofs, w.u, u, w.s.soil.ep, ep)


def increment(points, dofs, old, u, old_ep, ep):
    du = (u[:-3] - old[:-3])[dofs]
    delta = []
    for k, (_, B, _) in enumerate(points):
        R, _ = polar(np.eye(2) + (B @ du[:, :, None]).reshape(-1, 2, 2))
        delta.append(shear(ep[k] - rotate(old_ep[k], R, True)))
    return np.array(delta)


def save_state(w, file, previous):
    s = w.s.soil
    hist = np.array([(v.gamma, v.cap_strain) for v in s.hist.flat])
    np.savez_compressed(
        file,
        u=w.u,
        p=w.p,
        ep=s.ep,
        stress=s.sigma,
        hist=hist,
        slip=w.contact.slip,
        f=w.factor,
        previous=previous,
    )


def restore(w, file):
    with np.load(file) as z:
        s = w.s.soil
        w.u = z["u"]
        w.p = z["p"]
        w.contact.slip = z["slip"]
        w.factor = float(z["f"])
        weaken(w.s, w.ref, w.factor)
        hist = np.array([History(*v) for v in z["hist"]], dtype=object).reshape(
            s.hist.shape
        )
        w.body.accept(w.u[:-3], (z["stress"], hist, z["ep"], np.zeros_like(s.errors)))
        return z["previous"]


def run(k, t, corner=False, *, wall=None, root=ROOT):
    root.mkdir(parents=True, exist_ok=True)
    name = f"L{k}T{t:g}" + ("C" if corner else "")
    w = Coupled(k, t) if wall is None else wall
    if corner and wall is None:
        from general.corner58 import Corner

        w.contact = Corner(w.s.base)
        w.initial = w.evaluate(w.u, w.p, 1.0, False)[0]
    d = {
        "level": k,
        "T": t,
        "corner": corner,
        "history": [],
        "failed": [],
        "globalFS": None,
        "designApproval": False,
    }

    def save(stop=None):
        d["stop"] = stop
        (root / f"{name}.json").write_text(json.dumps(d, allow_nan=False))

    day = 0.0
    for i, a in enumerate(model(k)["stages"]):
        for j in range(a["steps"]):
            frac = (j + 1) / a["steps"]
            dt = a["duration"] / a["steps"]
            try:
                row = w.service(
                    dt,
                    a["head"] * (frac if a.get("ramp") else 1.0),
                    frac if i == 0 else 1.0,
                )
            except (ValueError, RuntimeError, FloatingPointError) as exc:
                d["failed"].append({"day": day + dt / 86400, "reason": str(exc)})
                return save("service")
            day += dt / 86400
            row["day"] = day
            d["history"].append(row)
            save()
    last = None
    while w.factor < 4.0:
        f = w.factor
        target = (int(f * 8) + 1) / 8
        old = w.u.copy()
        old_ep = w.s.soil.ep.copy()
        points = w.body.points
        while True:
            try:
                row = w.step(w.p, 1.4, 1.0, target)
                break
            except (ValueError, RuntimeError, FloatingPointError) as exc:
                d["failed"].append({"factor": target, "reason": str(exc)})
                if target - f <= 1 / 128:
                    return save("reduction")
                target = (target + f) / 2
        rate = increment(points, w.s.m.dofs, old, w.u, old_ep, w.s.soil.ep) / (
            target - f
        )
        if last is not None:
            shared = np.minimum(last, rate)
            row["plasticLinks"] = [
                zones(w.s.m, shared, 1.3, 0.7, q)["connected"]
                for q in (0.01, 0.02, 0.04)
            ]
        last = rate
        if corner:
            row.update(w.contact.diagnostics(w.u))
        d["history"].append(row)
        if target in (3.5, 3.875, 4.0):
            save_state(w, root / f"{name}-{target}.npz", old)
            np.save(root / f"{name}-{target}-rate.npy", rate)
        save()
    save("ready")


if __name__ == "__main__":
    import sys

    run(int(sys.argv[1]), float(sys.argv[2]), "--corner" in sys.argv)
