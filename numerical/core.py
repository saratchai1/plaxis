"""SI-derived coherent kN, m, s, tonne system. Linear finite element primitives."""

from contextvars import ContextVar

import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import splu


def assemble(conn, local):
    idx = np.asarray(conn)
    rows = np.broadcast_to(idx[:, :, None], (*idx.shape, idx.shape[1]))
    return sp.coo_matrix(
        (
            np.broadcast_to(local, rows.shape).ravel(),
            (rows.ravel(), rows.swapaxes(1, 2).ravel()),
        )
    ).tocsc()


def line(x, modulus, density=1):
    h = np.diff(x)
    if not np.all(h > 0):
        raise ValueError("Inverted element")
    conn = np.arange(len(h))[:, None] + np.arange(2)
    return (
        assemble(conn, (modulus / h)[:, None, None] * np.array([[1, -1], [-1, 1]])),
        assemble(conn, (density * h / 6)[:, None, None] * np.array([[2, 1], [1, 2]])),
    )


def check(residual, scale, tol=1e-6):
    err = float(np.max(np.abs(residual)) / max(np.max(np.abs(scale)), 1e-16))
    if not err <= tol:
        raise ArithmeticError(f"Residual {err} exceeds {tol}")
    return err


def solve(K, F, trace, fixed=(), values=0):
    free = np.ones(len(F), bool)
    indices = np.asarray(fixed)
    if indices.ndim != 1 or (indices.size and indices.dtype.kind not in "iu"):
        raise ValueError("Expected a sequence of integer Dirichlet DOFs")
    if (
        (indices < 0).any()
        or (indices >= len(F)).any()
        or len(indices) != len(np.unique(indices))
    ):
        raise ValueError("Invalid or duplicate Dirichlet DOF")
    indices = indices.astype(int)
    free[indices] = False
    u = np.zeros(len(F))
    u[indices] = values
    rhs = (F - K @ u)[free]
    if free.any():
        u[free] = splu(K[free, :][:, free].tocsc()).solve(rhs)
        error = check((K @ u - F)[free], rhs)
    else:
        error = 0.0
    if not np.isfinite(u).all():
        raise ArithmeticError("Non-finite FE solution")
    trace.update(dofs=len(u), relativeResidual=error)
    capture("last_primary", u)
    capture("last_reaction", K @ u - F)
    return u


def model(trace, elements, formulation, **kw):
    trace.update(elements=int(elements), formulation=formulation, **kw)


# Save the last state of each named field only when the development runner
# explicitly requests evidence. Remain side-effect free in library calls.
fields = ContextVar("fields", default=None)


def capture(name, values):
    if fields.get() is not None:
        fields.get()[name] = np.asarray(values).copy()
