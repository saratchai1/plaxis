"""Discrete static c-phi reduction check at fixed pore pressure.

Each crossed triangle has an independent plane-strain stress constrained by
the Mohr-Coulomb cone. Rigid footing at collapse. Equilibrium is weak,
so the interval brackets the discrete problem only.
"""

import clarabel as cb
import numpy as np
import scipy.sparse as sp

from .mesh import number, quadrature, require
from .system import sparse


def bracket(sys, h, inside=0.0):
    return _static(sys, h, inside, None)


def check_factor(sys, h, factor, inside=0.0):
    """One prescribed reduction, independent of the bracketing search."""
    require(1 <= number(factor) <= 128, "Invalid check factor")
    return _static(sys, h, inside, factor)


def _static(sys, h, inside, factor):
    m, b, soil = sys.m, sys.base, sys.soil
    # Rigid virtual displacements of the plate (x, y, rotation about toe).
    R = np.tile(np.eye(3), (b.b + 1, 1))
    R[1::3, 2] = np.arange(b.b + 1) * b.length
    free = np.ones(m.width, bool)
    free[list(sys.fixed)] = False
    virtual = sp.block_diag((sp.eye(m.width, format="csr")[free], R.T), format="csr")
    # Contact pressure and initial preload act on the common boundary.
    rhs = virtual @ (
        b.load(h, 1.0, inside) + b.N.T @ (b.wt * b.initial) - b.U.T @ sys.p
    )
    count = 4 * m.ne
    n = len(b.initial)
    scale = 1e5
    coords = np.vstack((m.x, m.X.mean(axis=1)))
    centre = m.n + np.arange(m.ne)
    tri = np.vstack(
        [np.column_stack((m.e[:, i], m.e[:, (i + 1) % 4], centre)) for i in range(4)]
    )
    X = coords[tri]
    T = np.concatenate((np.ones((count, 3, 1)), X), axis=2)
    areas = np.linalg.det(T) / 2
    require(areas.min() > 0, "Invalid crossed cell")
    grad = np.linalg.inv(T)[:, 1:, :]
    Bt = np.zeros((count, 6, 3))
    Bt[:, ::2, 0] = Bt[:, 1::2, 2] = grad[:, 0]
    Bt[:, 1::2, 1] = Bt[:, ::2, 2] = grad[:, 1]
    dofs = (2 * tri[:, :, None] + np.arange(2)).reshape(count, 6)
    stress = sparse(
        Bt * areas[:, None, None],
        dofs,
        np.arange(3 * count).reshape(count, 3),
        len(coords) * 2,
        3 * count,
    )
    rows = np.r_[np.flatnonzero(free), np.arange(m.width, 2 * len(coords))]
    # Integrate the Q4 pressure and initial stress on each subtriangle.
    # The three edge midpoints integrate quadratic fields exactly.
    influence = np.stack([m.station(p)[0] for p in quadrature(2)])
    ref = np.einsum(
        "ik,ked->eid", np.linalg.inv(influence), soil.initial[:, :, [0, 1, 3]]
    )
    ref[:, :, :2] += sys.p[m.e][:, :, None]
    weights = []
    for i in range(4):
        # On a rectangular Q4, evaluate N at the midpoints of triangle edges.
        vertices = np.array([m.sign[i], m.sign[(i + 1) % 4], np.zeros(2)])
        mid = (vertices + np.roll(vertices, 1, axis=0)) / 2
        weights.append(
            np.prod(1 + mid[:, None, :] * m.sign[None, :, :], axis=2).mean(0) / 4
        )
    loads = stress @ np.einsum("ti,eid->ted", np.array(weights), ref).ravel()
    rhs = np.r_[rhs[:-3], np.zeros(2 * m.ne), rhs[-3:]]
    rhs[:-3] += loads[rows]
    virtual = sp.vstack(
        [virtual[:-3], sp.csr_matrix((2 * m.ne, sys.n)), virtual[-3:]], format="csr"
    )
    # Unknowns in units of scale. Minimize uniform additive slack in shear strength.
    eq = sp.hstack(
        [
            sp.vstack([stress[rows], sp.csr_matrix((3, 3 * count))]),
            virtual @ b.N.T @ sp.diags(b.wt),
            virtual @ b.T.T @ sp.diags(b.wt),
            sp.csr_matrix((len(rhs), 1)),
        ],
        format="csr",
    )
    return solve_envelope(sys, eq, rhs, n, factor, scale)


def solve_envelope(sys, eq, rhs, n, factor, scale=1e5):
    """Certify a supplied weak equilibrium on four stations per element."""
    m, b, soil = sys.m, sys.base, sys.soil
    count = 4 * m.ne
    require(
        eq.shape == (len(rhs), 3 * count + 2 * n + 1), "Invalid equilibrium operator"
    )
    rhs = rhs / scale
    dim = eq.shape[1]
    eye = sp.eye(dim, format="csr")
    xx, yy, xy = [eye[i : 3 * count : 3] for i in range(3)]
    normal, shear = eye[3 * count : 3 * count + n], eye[3 * count + n : -1]
    slack = sp.csr_matrix(
        (np.ones(count), (np.arange(count), np.full(count, dim - 1))),
        shape=(count, dim),
    )
    c = (
        np.tile(
            [
                law.shift * law.sf / np.sqrt(1 - law.sf**2)
                if getattr(law, "soft", False)
                else law.limit / (2 * np.sqrt(1 - law.sf**2))
                for law in (soil.laws[i] for i in m.m)
            ],
            len(soil.stations),
        )
        / scale
    )
    tan = np.tile(
        [soil.laws[i].sf / np.sqrt(1 - soil.laws[i].sf ** 2) for i in m.m],
        len(soil.stations),
    )
    cones = [cb.ZeroConeT(len(rhs)), cb.NonnegativeConeT(3 * n)] + [
        cb.SecondOrderConeT(3) for _ in range(count)
    ]
    cfg = cb.DefaultSettings()
    cfg.verbose = False
    cfg.max_threads = 1
    path = []
    activity = None

    def margin(f):
        nonlocal activity
        mu = b.w["friction"] / f
        a = np.arctan(tan / f)
        intercept = c * np.cos(a) / f
        Y = sp.vstack(
            [sp.diags(0.5 * np.sin(a)) @ (xx + yy) - slack, 0.5 * (xx - yy), xy],
            format="csr",
        )[np.arange(3 * count).reshape(3, -1).T.ravel()]
        A = sp.vstack(
            [eq, -normal, shear - mu * normal, -shear - mu * normal, Y], format="csc"
        )
        target = np.r_[
            rhs,
            np.zeros(3 * n),
            np.column_stack([intercept, np.zeros((count, 2))]).ravel(),
        ]
        solver = cb.DefaultSolver(
            sp.csc_matrix((dim, dim)),
            np.r_[np.zeros(dim - 1), 1.0],
            A,
            target,
            cones,
            cfg,
        )
        sol = solver.solve()
        require(
            sol.status == cb.SolverStatus.Solved,
            f"Static reduction rejected {sol.status} at {f:g}",
        )
        x = np.asarray(sol.x)
        sig = x[: 3 * count].reshape(-1, 3)
        radius = np.hypot(0.5 * (sig[:, 0] - sig[:, 1]), sig[:, 2])
        violation = (
            radius + 0.5 * np.sin(a) * (sig[:, 0] + sig[:, 1]) - intercept - x[-1]
        )
        err = max(
            np.max(abs(eq @ x - rhs)),
            np.max(violation),
            np.max(abs(shear @ x) - mu * (normal @ x)),
            max(-(normal @ x)),
            sol.r_prim,
            sol.r_dual,
            abs(sol.obj_val - sol.obj_val_dual),
        )
        require(np.isfinite(x).all() and err < 1e-6, "Static certificate residual")
        # The first dual component of each yield cone measures sensitivity
        # to local strength. Stationarity in the common slack gives unit sum.
        dual = np.asarray(sol.z)
        blocks = dual[-3 * count :].reshape(count, 3)
        weights = blocks[:, 0]
        dual_error = max(
            np.max(np.abs(A.T @ dual + np.r_[np.zeros(dim - 1), 1.0])),
            np.max(np.linalg.norm(blocks[:, 1:], axis=1) - weights),
            -np.min(dual[len(rhs) : len(rhs) + 3 * n]),
            abs(weights.sum() - 1),
            abs(-target @ dual - x[-1]),
        )
        require(np.isfinite(dual).all() and dual_error < 1e-6, "Dual certificate")
        if x[-1] > 0:
            activity = weights.reshape(4, m.ne).sum(axis=0)
        path.append(
            {
                "factor": f,
                "slackPa": float(scale * x[-1]),
                "residual": float(err),
                "dualResidual": float(dual_error),
                "dualPa": float(-scale * (target @ dual)),
            }
        )
        return x[-1]

    if factor is not None:
        margin(factor)
        trial = path[-1]
        # Require agreement of the primal and dual signs outside the
        # certificate tolerance. Leave near-zero margins unresolved.
        tol = scale * 1e-6
        trial["feasible"] = (
            True
            if trial["slackPa"] < -tol
            else False
            if trial["dualPa"] > tol
            else None
        )
        return trial

    lo, hi = 1.0, 2.0
    require(margin(lo) < 0, "No static reserve at factor 1")
    while margin(hi) <= 0:
        lo, hi = hi, 2 * hi
        require(hi <= 128, "Unbounded safety search")
    while hi - lo > 0.005:
        mid = (lo + hi) / 2
        if margin(mid) <= 0:
            lo = mid
        else:
            hi = mid
    upper = next(t for t in path if t["factor"] == hi)
    lower = next(t for t in path if t["factor"] == lo)
    require(upper["dualPa"] > 0 > lower["slackPa"], "Unresolved reduction signs")
    return {
        "cellActivity": activity.tolist(),
        "lower": lo,
        "upper": hi,
        "method": "Discrete static MC envelope, frozen pressure",
        "trials": path,
    }
