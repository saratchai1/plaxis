"""Frictionless comparison at fixed H27 resolution. SI units."""

import clarabel
import numpy as np
from scipy.optimize import linprog
from scipy.sparse import csc_matrix, triu

from .square_faces import face_map, minimum


def rows(axis, divisions, controls):
    """Map global Bernstein ordinates to sampled values or child coefficients."""
    if divisions not in (1, 2, 4, 8):
        raise ValueError("Invalid face refinement")
    t = np.linspace(0.0, 1.0, 2 * divisions + 1)
    local = np.column_stack(((1 - t) ** 2, 2 * (1 - t) * t, t**2))
    if controls:
        local[1::2] = 2 * local[1::2] - 0.5 * (local[:-1:2] + local[2::2])
    size = len(np.unique(np.round(axis, 13)))
    result = np.zeros(((size - 1) * divisions + 1, size))
    for j in range(0, size - 1, 2):
        result[j * divisions : (j + 2) * divisions + 1, j : j + 3] = local
    return result


def constraints(x, z, T, divisions, controls):
    order = np.lexsort((np.round(x, 13), np.round(z, 13)))
    return csc_matrix(
        np.kron(rows(z, divisions, controls), rows(x, divisions, controls))
    ) @ csc_matrix(T[order])


def onset(A, K, x):
    """Last fully compressed slope. LP uses kN, mm and milliradians."""
    f = K @ np.full(len(x), 1.5)
    slope = K @ x
    from scipy.sparse import hstack

    eq = hstack([A.T, csc_matrix(-slope[:, None])], format="csc")
    result = linprog(
        np.r_[np.zeros(A.shape[0]), -1.0],
        A_eq=eq,
        b_eq=f,
        bounds=(0, None),
        method="highs",
    )
    if (
        not result.success
        or abs(eq @ result.x - f).max() > 1e-7
        or result.x.min() < -1e-7
    ):
        raise ValueError("Separation LP failed")
    return float(result.x[-1] * 0.001)


def solve_bound(A, K, x, T, faces):
    """Minimise elastic energy subject to A(u-d)>=0, with mm and kN."""
    d = 1.5 + 6 * x
    settings = clarabel.DefaultSettings()
    settings.verbose = False
    settings.tol_gap_abs = settings.tol_gap_rel = settings.tol_feas = 1e-10
    solver = clarabel.DefaultSolver(
        triu(csc_matrix(K), format="csc"),
        np.zeros(len(x)),
        -A,
        -A @ d,
        [clarabel.NonnegativeConeT(A.shape[0])],
        settings,
    )
    result = solver.solve()
    if result.status != clarabel.SolverStatus.Solved:
        raise ValueError(f"Contact QP failed: {result.status}")
    u = np.array(result.x)
    reaction = np.array(result.z)
    gap = A @ (u - d)
    if (
        not np.isfinite(u).all()
        or not np.isfinite(reaction).all()
        or gap.min() < -1e-7
        or reaction.min() < -1e-7
        or abs(K @ u - A.T @ reaction).max() > 1e-6
        or abs(gap @ reaction) > 1e-6
    ):
        raise ValueError("Failed equilibrium or contact feasibility")
    # Full-domain energy is twice the half-model objective. Any nonnegative dual
    # gives a lower bound for sampled constraints. Repair tiny primal violations
    # by a uniform indentation shift before computing the feasible upper bound.
    f = A.T @ np.maximum(reaction, 0)
    lower = 2 * d @ f - f @ np.linalg.solve(K, f)
    feasible = u + max(0.0, -gap.min()) + 1e-12
    upper = feasible @ K @ feasible
    low, high = minimum((T @ (u - d))[faces], tol=1e-6)
    return {
        "lastClosedSlope": onset(A, K, x),
        "dual_J": float(lower),
        "feasible_J": float(upper),
        "force_kN": float(2 * f.sum()),
        "moment_kNm": float(2 * x @ f),
        "minGapBracket_mm": [low, high],
    }


def bounds(mesh, divisions=(1, 2, 4)):
    x, C, z = mesh
    T, faces = face_map(x, z)
    K = np.linalg.inv(C[::3, ::3]) * 1e-6
    out = []
    for m in divisions:
        sample, control = [
            solve_bound(constraints(x, z, T, m, method), K, x, T, faces)
            for method in (False, True)
        ]
        if (
            sample["dual_J"] > control["feasible_J"] + 1e-6
            or sample["lastClosedSlope"] > control["lastClosedSlope"] + 1e-9
        ):
            raise ValueError("Inverted bounds")
        out.append({"divisions": m, "sample": sample, "control": control})
    return out
