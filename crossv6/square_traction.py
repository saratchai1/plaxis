"""Minimum Euclidean norm sticking control forces, kN and mm."""

import clarabel
import numpy as np
from scipy.sparse import csc_matrix, eye, kron, vstack


def select(A, delta, force, mu, free_z):
    # Preserve both shear components at every free DOF. Symmetry reactions may change.
    if (
        not np.isfinite(mu)
        or mu <= 0
        or not all(np.isfinite(v).all() for v in (A, delta, force))
    ):
        raise ValueError("Invalid minimum norm input")
    t = np.asarray(force, dtype=float).reshape(-1, 3).copy()
    if np.any(np.linalg.norm(t[:, 1:], axis=1) > mu * t[:, 0] + 1e-9):
        raise ValueError("Input exceeds Coulomb limit")
    length = np.linalg.norm(delta[:, 1:], axis=1)
    mask = (length <= 1e-10) & (t[:, 0] > 1e-9)
    M = A[mask]
    old = t[mask, 1:]
    radius = mu * t[mask, 0]
    if not len(M):
        return t.ravel(), {"nullity": 0}
    size = 2 * len(M)
    transfer = np.zeros((size, A.shape[1] + sum(free_z)))
    transfer[::2, : A.shape[1]] = M
    transfer[1::2, A.shape[1] :] = M[:, free_z]
    U, s, _ = np.linalg.svd(transfer, full_matrices=False)
    rank = int((s > 1e-10).sum())
    if rank == size:
        return t.ravel(), {"nullity": 0}
    Q = U[:, :rank].T
    scale = radius.max()
    E = csc_matrix(Q)
    G = kron(eye(len(M)), np.array([[0.0, 0.0], [-1.0, 0.0], [0.0, -1.0]]))
    rhs = np.zeros((len(M), 3))
    rhs[:, 0] = radius / scale
    cfg = clarabel.DefaultSettings()
    cfg.verbose = False
    cfg.tol_feas = cfg.tol_gap_abs = cfg.tol_gap_rel = 1e-10
    cones = [clarabel.ZeroConeT(rank)] + [clarabel.SecondOrderConeT(3) for _ in M]
    result = clarabel.DefaultSolver(
        eye(size, format="csc"),
        np.zeros(size),
        vstack((E, G), format="csc"),
        np.r_[(Q @ old.ravel()) / scale, rhs.ravel()],
        cones,
        cfg,
    ).solve()
    if result.status != clarabel.SolverStatus.Solved:
        raise ValueError(f"Minimum norm failed: {result.status}")
    new = np.array(result.x).reshape(-1, 2) * scale
    error = abs(transfer.T @ (new - old).ravel()).max()
    change = np.linalg.norm(new) - np.linalg.norm(old)
    if (
        not np.isfinite(new).all()
        or error > 1e-9
        or change > 1e-9
        or np.any(np.linalg.norm(new, axis=1) > radius + 1e-9)
    ):
        raise ValueError("Minimum norm changed load or exceeded Coulomb limit")
    t[mask, 1:] = new
    return t.ravel(), {
        "nullity": size - rank,
        "transfer_kN": float(error),
        "normChange_kN": float(change),
        "status": str(result.status),
    }
