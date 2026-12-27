"""Stress feasibility and a separate rigid free body on saved configurations."""

import json

import numpy as np

from crossv6.current56 import assemble
from crossv6.wall53 import REFERENCE
from crossv6.wall54 import setup
from crossv6.wall57 import ROOT, Coupled
from general.localization import zones
from general.mesh import require
from general.updated import polar
from general.wall_limit import check_factor, solve_envelope


def balance(w, u, p, slip, f):
    b = w.s.base
    c = w.contact
    c.slip = slip.copy()
    _, N, T, _ = c.evaluate(u, p, f, False)[2]
    # Directly resolve individual forces in global x,y then sum about the toe.
    a = u[-1]
    R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    xy = c.x + (b.trace @ u[:-3].reshape(-1, 2)[b.nodes]) - u[-3:-1]
    n = np.column_stack((c.nx, c.ny))
    normal = n @ R.T
    tangent = normal[:, ::-1] * [-1.0, 1.0]
    force = -b.wt[:, None] * (
        (N + b.trace @ p[b.nodes])[:, None] * normal + T[:, None] * tangent
    )
    ref = -b.wt[:, None] * b.initial[:, None] * n

    def result(x, v):
        return np.r_[v.sum(axis=0), x[:, 0] @ v[:, 1] - x[:, 1] @ v[:, 0]]

    load = b.load(1.4, 1.0)[-b.size :].reshape(-1, 3)
    applied = load.sum(axis=0)
    applied[2] += np.arange(len(load)) @ load[:, 1] * b.length
    err = result(xy, force) - result(c.x, ref) - applied
    require(max(abs(err)) < 1e-3, "Failed rigid equilibrium")
    k = b.count
    return {
        "error": err.tolist(),
        "baseX": force[:k, 0].sum(),
        "facesX": force[k:, 0].sum(),
        "stemX": applied[0],
        "peakLoadedSlip": max(abs(slip[:k][N[:k] > 0])),
    }


def deformation(w, start, end):
    # Kinematic shear from incremental right stretch, without inferring plastic yield.
    w.s.soil.u = start[:-3].copy()
    w.body.reload()
    du = (end[:-3] - start[:-3])[w.s.m.dofs]
    values = []
    for _, B, _ in w.body.points:
        _, U = polar(np.eye(2) + (B @ du[:, :, None]).reshape(-1, 2, 2))
        values.append(np.hypot(U[:, 0, 0] - U[:, 1, 1], 2 * U[:, 0, 1]))
    return np.array(values)


def checked(fn, *args):
    try:
        return fn(*args)
    except ValueError as exc:
        return {"factor": args[-1], "feasible": None, "rejected": str(exc)}


def inspect(name):
    d = json.loads((ROOT / f"{name}.json").read_text())
    require(d["stop"] in ("cap", "drift", "reduction"), "No completed reduction")
    k, t = d["level"], d["T"]
    w = Coupled(k, t)
    _, s = setup(k, 3, 1.0, 0)
    out = {}
    grids = []
    for label, f in [
        ("service", 1.0),
        ("2.5", 2.5),
        ("4.0", 4.0),
        ("end", d["history"][-1]["factor"]),
    ]:
        if f > d["history"][-1]["factor"]:
            continue
        with np.load(ROOT / f"{name}-{label}.npz") as z:
            u, p, slip = z["u"], z["p"], z["slip"]
            np.testing.assert_allclose(w.s.m.x + u[:-3].reshape(-1, 2), z["updated"])
            np.testing.assert_array_equal(z["ids"], w.contact.projection(u)[1])
        if not grids:
            s.p[:] = p
            out["crossed"] = [
                checked(check_factor, s, 1.4, x) for x in (4.0, REFERENCE)
            ]
        else:
            np.testing.assert_array_equal(p, s.p)
        grids.append(u)
        row = balance(w, u, p, slip, f)
        A, rhs, g, n = assemble(w, u, p)
        row["active"] = n
        row["checks"] = [
            checked(solve_envelope, w.s, A, rhs - g, n, f),
            checked(solve_envelope, w.s, A, rhs - g, n, REFERENCE),
            checked(solve_envelope, w.s, A, rhs, n, REFERENCE),
        ]
        out[label] = row
    if len(grids) == 4 and f > 4.0:
        values = [
            deformation(w, x, y) / (b - a)
            for x, y, a, b in zip(
                grids[1:3], grids[2:], (2.5, 4.0), (4.0, f), strict=True
            )
        ]
        shared = np.minimum(*values)
        out["persistentKinematics"] = [
            zones(w.s.m, shared, 1.3, 0.7, q)["connected"] for q in (0.01, 0.02, 0.04)
        ]
        out["peakSharedRate"] = float(shared.max())
        np.save(ROOT / f"{name}-shear.npy", shared)
    (ROOT / f"check-{name}.json").write_text(json.dumps(out, allow_nan=False))
    return out


if __name__ == "__main__":
    import sys

    inspect(sys.argv[1])


def replay(w, name, label, row):
    """Reassemble all free DOFs from the saved Cauchy stress and contact history."""
    with np.load(ROOT / f"{name}-{label}.npz") as z:
        u, p, stress = z["u"], z["p"], z["stress"]
        w.contact.slip = z["slip"]
        np.testing.assert_array_equal(z["cells"], w.s.m.e)
        np.testing.assert_allclose(z["updated"], w.s.m.x + u[:-3].reshape(-1, 2))
        np.testing.assert_array_equal(z["ids"], w.contact.projection(u)[1])
    A, rhs, g, n = assemble(w, u, p)
    f = row["factor"]
    b = w.s.base
    _, N, T, _ = w.contact.evaluate(u, p, f, False)[2]
    active = N > 0
    require(active.sum() == n, "Saved active set mismatch")
    y = np.r_[stress[:, :, [0, 1, 3]].ravel(), N[active], T[active], 0.0]
    peak = max(abs(A @ y + g - rhs))
    require(
        peak < 1e-3
        and np.isclose(
            u[-3] - (b.w["depth"] + b.w["height"]) * np.sin(u[-1]),
            row["crestUx"],
            rtol=0,
            atol=1e-12,
        ),
        "Snapshot equilibrium",
    )
    return float(peak)
