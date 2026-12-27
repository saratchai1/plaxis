"""Independent replay with contact normals resolved on the accepted configuration."""

import numpy as np
from scipy.sparse import csr_matrix, diags, hstack

from crossv6.arc58 import Corner, Coupled, read, restore
from crossv6.check57 import checked
from crossv6.current56 import assemble
from crossv6.wall53 import REFERENCE
from general.mesh import require
from general.wall_limit import solve_envelope


def equations(w, extra=None):
    u = w.u
    c = w.contact
    b = w.s.base
    state = c.evaluate(u, w.p, w.factor, False)[2]
    N, T = state[1:3]
    A, rhs, g, n = assemble(w, u, w.p)
    if extra is not None:
        rhs[-3:] += extra
    active = N > 0
    if isinstance(c, Corner):
        # Rotate the reference face basis onto the current local normal.
        nx, ny = state[-2:]
        cos = c.nx * nx + c.ny * ny
        sin = c.nx * ny - c.ny * nx
        B, G = c.frame(u)[:2]
        W = diags(b.wt[active])

        def project(x, y):
            return ((diags(x) @ B + diags(y) @ G)[active].T @ W).tocsr()[w.free]

        n = int(active.sum())
        A = hstack(
            [
                A[:, : 12 * w.s.m.ne],
                project(cos, sin),
                project(-sin, cos),
                csr_matrix((len(rhs), 1)),
            ],
            format="csr",
        )
    require(active.sum() == n, "Contact mismatch")
    y = np.r_[w.s.soil.sigma[:, :, [0, 1, 3]].ravel(), N[active], T[active], 0.0]
    err = max(abs(A @ y + g - rhs))
    require(err < 0.001, "Free equation mismatch")
    return A, rhs, g, n, float(err)


def load(name, file):
    d = read(name)
    w = Coupled(d["level"], d["T"])
    if d["corner"]:
        w.contact = Corner(w.s.base)
        w.initial = w.evaluate(w.u, w.p, 1.0, False)[0]
    restore(w, file)
    return w


def check(name, file):
    w = load(name, file)
    A, rhs, g, n, err = equations(w)
    return {
        # The restart has already reduced w.s. The conic program scales virgin strengths itself.
        "materialBasis": "unreduced",
        "active": n,
        "error": err,
        "factor": w.factor,
        "same": checked(solve_envelope, w.ref, A, rhs - g, n, w.factor),
        "reference": checked(solve_envelope, w.ref, A, rhs - g, n, REFERENCE),
        "withoutJump": checked(solve_envelope, w.ref, A, rhs, n, REFERENCE),
    }
