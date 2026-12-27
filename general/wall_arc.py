"""Secant pseudo-arclength corrector for a frozen pressure wall."""

from copy import deepcopy

import numpy as np
from scipy.sparse import block_diag, bmat, csr_matrix
from scipy.sparse.linalg import splu

from .flood import weaken
from .mesh import require
from .system import sparse
from .wall_search import work_mode


def plane(a, b, ds):
    v = b - a
    length = np.linalg.norm(v)
    require(
        np.isfinite(length) and length > 0 and np.isfinite(ds) and ds > 0,
        "Invalid secant",
    )
    v = v / length
    return v, b + ds * v


def bordered(K, column, row, scalar, residual, gap, *, refine=False):
    A = bmat(
        [
            [K, csr_matrix(column[:, None])],
            [csr_matrix(row[None, :]), csr_matrix([[scalar]])],
        ],
        format="csc",
    )
    rhs = -np.r_[residual, gap]
    lu = splu(A)
    step = lu.solve(rhs)
    tol = 1.0e-7 * max(1.0, np.linalg.norm(rhs, np.inf))
    error = A @ step - rhs
    if refine and np.linalg.norm(error, np.inf) >= tol:
        # Reuse the same factorization. Evaluate cancellation in stiff beam rows
        # in extended precision. The solution still has to pass after rounding.
        wide = A.astype(np.longdouble)
        for i in range(4):
            error = wide @ step - rhs
            if np.linalg.norm(error, np.inf) < tol or i == 3:
                break
            step -= lu.solve(np.asarray(error, dtype=float))
    require(
        np.isfinite(step).all() and np.linalg.norm(error, np.inf) < tol,
        "Arc linear residual",
    )
    return step


def advance(
    reference,
    committed,
    previous,
    factor,
    h,
    ds,
    *,
    lag_first=False,
    relative=False,
    refine=False,
):
    require(committed.crack is None, "Crack supports load control only")
    require(
        (committed.beam_state is not None) == relative,
        "Arc beam coordinate mismatch, use load control or explicit relative arc",
    )
    require(
        relative or committed.jump is None, "Stabilized arc needs relative coordinates"
    )
    trial = deepcopy(committed)
    m, b, soil = trial.m, trial.base, trial.soil
    free = np.ones(trial.n, dtype=bool)
    free[list(trial.fixed)] = False
    # Mean vertical beam displacement in units of 10 mm, and reduction factor.
    measure = np.zeros(trial.n)
    measure[m.width + 1 :: 3] = -100 / (b.b + 1)
    u0 = committed.u
    old, fo = previous
    v, target = plane(
        np.array([measure @ old, fo]), np.array([measure @ u0, factor]), ds
    )
    scale = ds / np.hypot(measure @ (u0 - old), factor - fo)
    u = u0 + scale * (u0 - old)
    if relative:
        q = committed.beam_state + b.relative((u - u0)[m.width :])
        u[m.width :] = b.physical(q)
    else:
        q = None
    f = float(target[1])
    load = b.load(h, 1.0) + trial.Q.T @ trial.p
    unit = max(1.0, np.max(abs(load)))

    def evaluate(x, t, tangent, beam):
        require(1.0 <= t <= 8.0, "Reduction out of range")
        weaken(trial, reference, t)
        force, stress, _, K = soil.evaluate(x[: m.width], tangent)
        c, C, slip, N, T = b.contact(x, tangent, t)
        elastic = x[m.width :]
        if relative:
            elastic = beam.copy()
            elastic[:3] = 0.0
        if trial.jump is not None:
            force += trial.jump @ x[: m.width]
        r = (np.r_[force, b.K @ elastic] + c - load)[free]
        gap = v @ (np.array([measure @ x, t]) - target)
        err = max(abs(gap), np.max(abs(r)) / unit)
        require(np.isfinite(err), "Invalid arc residual")
        if not tangent:
            return r, err
        mat = sparse(K, m.dofs, m.dofs, m.width, m.width)
        if trial.jump is not None:
            mat = mat + trial.jump
        D = block_diag((mat, b.K), format="csr")
        return r, err, gap, D + C, D, stress, slip, N, T

    history = []
    retries = 0
    for _ in range(20):
        r, err, gap, A, D, stress, slip, N, T = evaluate(u, f, True, q)
        history.append(float(err))
        if err < 1e-8:
            require(
                np.linalg.norm([measure @ (u - u0), f - factor]) < 2 * ds,
                "Arc branch jump",
            )
            lag = b.contact(u, True, f, lag_capacity=True)[1]
            if relative:
                du = u - u0
                work = {
                    "directionWork": float(du @ (A @ du)),
                    "laggedDirectionWork": float(du @ ((D + lag) @ du)),
                }
                trial.beam_state = q
            else:
                work = {
                    "exactWork": work_mode(A[free][:, free])["minWork"],
                    "laggedWork": work_mode((D + lag)[free][:, free])["minWork"],
                }
            soil.accept(stress, u[: m.width])
            b.slip = slip
            trial.u = u
            k = getattr(b, "count", b.b + 1)
            capacity = (N[:k] @ b.wt[:k]) * b.w["friction"] / f
            require(
                capacity > 0 and np.all(abs(T) <= N * b.w["friction"] / f + 1e-7),
                "Contact bounds",
            )
            return trial, {
                "factor": float(f),
                "settlement": float(measure @ u / 100),
                "crestUx": b.outputs(u, h, 1.0)["crestUx"],
                "residuals": history,
                "laggedRetries": retries,
                **work,
                "frictionUse": float(abs(T[:k] @ b.wt[:k]) / capacity),
            }
        eps = 1e-6
        column = (evaluate(u, f + eps, False, q)[0] - r) / eps
        for lagged in (lag_first, not lag_first):
            retries += int(lagged)
            K = D + b.contact(u, True, f, lag_capacity=True)[1] if lagged else A
            delta = bordered(
                K[free][:, free],
                column,
                v[0] * measure[free],
                v[1],
                r,
                gap,
                refine=refine,
            )
            for j in range(8):
                x = u.copy()
                x[free] += delta[:-1] * 0.5**j
                t = f + delta[-1] * 0.5**j
                try:
                    candidate = None
                    if relative:
                        candidate = q + b.relative(delta[:-1][-b.size :] * (0.5**j))
                        x[m.width :] = b.physical(candidate)
                    new = evaluate(x, t, False, candidate)[1]
                except (FloatingPointError, ValueError):
                    continue
                if new < err:
                    u, f, q = x, t, candidate
                    break
            else:
                continue
            break
        else:
            raise ValueError(f"Arc line search failed at {err:g}")
    raise ValueError(f"Arc iteration limit at {history[-1]:g}")
