"""Bordered corrector for the updated plane-strain wall."""

import json

import numpy as np

from crossv6.path58 import ROOT, Coupled, plastic, restore, save_state
from general.corner58 import Corner
from general.flood import weaken
from general.localization import zones
from general.mesh import require
from general.wall_arc import bordered, plane


def point(w, u, f):
    b = w.s.base
    return np.array(
        [-(u[-3] - (b.w["depth"] + b.w["height"]) * np.sin(u[-1])) / 0.15, f]
    )


def advance(
    w, prev, ds, *, committed_start=False, nonmonotone=False, displacement=False
):
    old, fo = prev
    b = w.s.base
    last = point(w, old, fo)
    here = point(w, w.u, w.factor)
    v, target = plane(last, here, ds)
    u = w.u + ds / np.linalg.norm(here - last) * (w.u - old)
    if displacement:
        require(here[0] > last[0], "Non-increasing crest excursion")
        v = np.array([1.0, 0.0])
        target = here + ds * (here - last) / (here[0] - last[0])
        u = w.u + ds / (here[0] - last[0]) * (w.u - old)
    f = float(target[1])
    if committed_start:
        u = w.u.copy()
    force = b.load(1.4, 1.0)
    rhs = w.initial + np.r_[force[: -b.size], w.map.T @ force[-b.size :]]
    scale = max(1.0, max(abs(force)))

    def evaluate(x, a, tangent):
        require(1 <= a <= 10, "Invalid strength factor")
        weaken(w.s, w.ref, a)
        r, K, state, contact, q = w.evaluate(x, w.p, a, tangent)
        gap = v @ (point(w, x, a) - target)
        r = (r - rhs)[w.free] / scale
        return r, gap, max(max(abs(r)), abs(gap)), K, state, contact, q

    errors = []
    try:
        for i in range(24):
            r, gap, err, K, state, contact, q = evaluate(u, f, True)
            errors.append(err)
            if err <= 1.0e-8:
                break
            h = 1.0e-6 * f
            column = (evaluate(u, f + h, False)[0] - evaluate(u, f - h, False)[0]) / (
                2 * h
            )
            row = np.zeros_like(u)
            row[-3] = -v[0] / 0.15
            row[-1] = v[0] * (b.w["depth"] + b.w["height"]) * np.cos(u[-1]) / 0.15
            delta = bordered(
                K[w.free][:, w.free] / scale,
                column,
                row[w.free],
                v[1],
                r,
                gap,
                refine=True,
            )
            for j in range(10):
                y = u.copy()
                y[w.free] += 0.5**j * delta[:-1]
                a = f + 0.5**j * delta[-1]
                try:
                    trial = evaluate(y, a, False)[2]
                except (ValueError, FloatingPointError):
                    continue
                if trial < err or (nonmonotone and trial < max(0.05, 5 * err)):
                    u, f = y, a
                    break
            else:
                raise ValueError(f"Arc search {err:g}")
        else:
            raise ValueError(f"Arc iteration limit {err:g}")
        dx = point(w, u, f) - here
        require(
            v @ dx > 0
            and np.linalg.norm(dx)
            < 2 * (np.linalg.norm(target - here) if displacement else ds),
            "Off arc branch",
        )
        out = w.contact.describe(contact, f)
        if isinstance(w.contact, Corner):
            out.update(w.contact.diagnostics(u))
        else:
            out.update(w.contact.metrics(u, contact))
        gamma = plastic(w, u, state[2])
        out.update(
            ds=ds,
            crestUx=-0.15 * point(w, u, f)[0],
            factor=f,
            df=f - w.factor,
            rotation=u[-1],
            minJ=q[0],
            minScaled=q[1],
            residual=err,
            iterations=i + 1,
            slope=dx[1] / np.linalg.norm(dx),
            peakPlastic=gamma.max(),
        )
    except Exception:
        weaken(w.s, w.ref, w.factor)
        raise
    if nonmonotone:
        out["errors"] = errors
    w.body.accept(u[:-3], state)
    w.contact.slip = contact[0]
    w.u = u
    w.factor = f
    return out, gamma / ds


def read(name):
    return json.loads((ROOT / f"{name}.json").read_text())


def start(name):
    d = read(name)
    require(d["stop"] == "ready", "No equilibrated checkpoint")
    w = Coupled(d["level"], d["T"])
    if d["corner"]:
        w.contact = Corner(w.s.base)
        w.initial = w.evaluate(w.u, w.p, 1.0, False)[0]
    previous = restore(w, ROOT / f"{name}-4.0.npz")
    require(
        w.factor == 4
        and abs(point(w, w.u, w.factor)[0] * 0.15 + d["history"][-1]["crestUx"])
        < 1e-12,
        "Bad restart",
    )
    return w, (previous, d["history"][-2]["factor"])


def trace(name, half=False):
    w, prev = start(name)
    key = "arc" + name + ("half" if half else "")
    result = {
        "source": name,
        "half": half,
        "history": [],
        "failed": [],
        "globalFS": None,
        "designApproval": False,
    }
    last = None

    def save(stop=None):
        result["stop"] = stop
        (ROOT / f"{key}.json").write_text(json.dumps(result, allow_nan=False))
        if stop:
            save_state(w, ROOT / f"{key}.npz", prev[0])
            np.savez_compressed(ROOT / f"{key}-grid.npz", x=w.body.x, cells=w.s.m.e)
        return result

    ds = 0.11 if half else 0.22
    for _ in range(18 if half else 9):
        while True:
            before = (w.u.copy(), w.factor)
            try:
                row, rate = advance(w, prev, ds)
                break
            except (ValueError, RuntimeError, FloatingPointError) as exc:
                result["failed"].append(
                    {"ds": ds, "after": w.factor, "reason": str(exc)}
                )
                save()
                if ds <= 0.0275:
                    return save("cutback")
                ds *= 0.5
        prev = before
        if last is not None:
            shared = np.minimum(last, rate)
            row["plasticLinks"] = [
                zones(w.s.m, shared, 1.3, 0.7, q)["connected"]
                for q in (0.01, 0.02, 0.04, 0.08)
            ]
            np.save(ROOT / f"{key}-plastic.npy", shared)
        last = rate
        result["history"].append(row)
        save()
        if row["minScaled"] < 0.04:
            return save("quality")
        if abs(row["crestUx"]) > 0.39:
            return save("drift")
    return save("budget")


if __name__ == "__main__":
    import sys

    trace(sys.argv[1], "--half" in sys.argv)
