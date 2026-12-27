"""Static admissibility on the last accepted grid, without a displacement solve."""

import json

import numpy as np
import scipy.sparse as sp

from crossv6.pressure56 import ROOT
from crossv6.wall53 import REFERENCE
from crossv6.wall56 import Wall
from general.mesh import require
from general.system import sparse
from general.wall_limit import solve_envelope


def assemble(w, u, p):
    s = w.s
    b, m = s.base, s.m
    w.body.quality(m.x + u[:-3].reshape(-1, 2))
    s.soil.u = u[:-3].copy()
    w.body.reload()
    load = b.load(1.4, 1.0)
    rhs = w.initial + np.r_[load[: -b.size], w.map.T @ load[-b.size :]]
    penalty = np.r_[s.jump @ u[:-3], 0.0, 0.0, 0.0]
    ops = []
    for N, B, area in w.body.points:
        D = B[:, [0, 3, 1]].copy()
        D[:, 2] += B[:, 2]
        op = sparse(
            D.transpose(0, 2, 1) * area[:, None, None],
            m.dofs,
            np.arange(m.ne * 3).reshape(-1, 3),
            len(u),
            m.ne * 3,
        )
        ops.append(op)
        rhs += op @ np.outer(p[m.e] @ N, [1.0, 1.0, 0.0]).ravel()
    B, G, gap, *_, t = w.contact.frame(u)
    rhs -= B.T @ (b.wt * (b.trace @ p[b.nodes]))
    active = (b.initial + b.w["kn"] * gap > 0) & (w.contact.coverage(t)[0] > 0)
    n = int(active.sum())
    require(n > 0, "Detached")
    eq = sp.hstack(
        [
            *ops,
            B[active].T @ sp.diags(b.wt[active]),
            G[active].T @ sp.diags(b.wt[active]),
            sp.csr_matrix((len(u), 1)),
        ],
        format="csr",
    )
    return eq[w.free], rhs[w.free], penalty[w.free], n


def current(k, t):
    name = f"wall{k}_{t:g}"
    w = Wall(k)
    with np.load(ROOT / f"{name}.npz") as z:
        u = z["u"]
    p = np.load(ROOT / f"water{k}_{t:g}.npy")[-1, 5:]
    f = json.loads((ROOT / f"{name}.json").read_text())["history"][-1]["factor"]
    A, rhs, g, n = assemble(w, u, p)
    data = {"active": n, "trials": []}
    for with_jump in [True, False]:
        for target in [f, REFERENCE]:
            row = {"factor": target, "withJump": with_jump, "feasible": None}
            try:
                row.update(solve_envelope(w.s, A, rhs - g * with_jump, n, target))
            except ValueError as exc:
                row["rejected"] = str(exc)
            data["trials"].append(row)
    (ROOT / f"current-{name}.json").write_text(json.dumps(data, allow_nan=False))
    return data


def initial(k, t):
    """Undeformed Q4 control to separate the change of discrete spaces."""
    w = Wall(k)
    p = np.load(ROOT / f"water{k}_{t:g}.npy")[-1, 5:]
    A, rhs, _, n = assemble(w, w.u, p)
    trials = []
    for f in (4.0, REFERENCE):
        try:
            trials.append(solve_envelope(w.s, A, rhs, n, f))
        except ValueError as exc:
            trials.append({"factor": f, "feasible": None, "rejected": str(exc)})
    (ROOT / f"initial-wall{k}_{t:g}.json").write_text(
        json.dumps(trials, allow_nan=False)
    )
    return trials
