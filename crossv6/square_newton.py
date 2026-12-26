"""Independent small-slope half-domain scikit-fem contact in SI units."""

import numpy as np
from scipy.sparse.linalg import splu
from skfem import Basis, ElementHex1, ElementHex2, ElementVector, MeshHex, asm
from skfem.models.elasticity import lame_parameters, linear_elasticity


def surface(
    n, quadratic=True, *, coordinates=False, side=1.0, depth=2.0, modulus=20e6, nu=0.25
):
    """Condense onto punch nodes. Symmetry at z=0, free x translation of the punch."""
    if type(n) is not int or not 1 <= n <= 6:
        raise ValueError("Expected 1 to 6 subdivisions")
    t = np.linspace(0.0, 1.0, n + 1) ** 2
    half = side / 2
    z = np.r_[half * (1 - t[::-1]), half + (2 - half) * t[1:]]
    x = np.r_[-z[:0:-1], z]
    mesh = MeshHex.init_tensor(x, depth * (1 - t[::-1]), z)
    element = ElementHex2() if quadratic else ElementHex1()
    basis = Basis(mesh, ElementVector(element), intorder=4 if quadratic else 2)
    K = asm(linear_elasticity(*lame_parameters(modulus, nu)), basis)
    dx, dy, dz = basis.split_indices()
    a, b, c = basis.doflocs[:, dx]
    fixed = np.r_[
        dx[abs(abs(a) - 2) < 1e-12], dy[b < 1e-12], dz[(c < 1e-12) | (c > 2 - 1e-12)]
    ]
    ids = np.flatnonzero(
        (b > depth - 1e-12) & (abs(a) <= half + 1e-12) & (c <= half + 1e-12)
    )
    free = np.setdiff1d(np.arange(basis.N), fixed)
    dofs = np.column_stack((dy[ids], dx[ids], dz[ids])).ravel()
    mobile = ~np.isin(dofs, fixed)
    idx = np.searchsorted(free, dofs[mobile])
    reduced = K[free][:, free].tocsc()
    lu = splu(reduced, permc_spec="MMD_AT_PLUS_A")
    C = np.zeros((len(idx), len(idx)))
    for start in range(0, len(idx), 24):
        cols = idx[start : start + 24]
        rhs = np.zeros((len(free), len(cols)), order="F")
        rhs[cols, np.arange(len(cols))] = 1
        u = lu.solve(rhs)
        if not np.isfinite(u).all() or abs(reduced @ u - rhs).max() > 1e-9:
            raise ValueError("Unit load equilibrium failed")
        C[:, start : start + len(cols)] = u[idx]
    if not np.allclose(C, C.T, rtol=1e-9, atol=1e-16):
        raise ValueError("Nonreciprocal compliance")
    np.linalg.cholesky(C)
    full = np.zeros((len(dofs), len(dofs)))
    sign = np.tile([-1, 1, 1], len(ids))[mobile]
    full[np.ix_(mobile, mobile)] = C * sign[:, None] * sign
    if coordinates:
        return a[ids], full, c[ids]
    return a[ids], full


def _operator(C):
    """Damped semismooth Newton solve of the coupled disk and normal equations."""
    weight = 1 / C.diagonal().reshape(-1, 3).max(axis=1)
    eye = np.eye(len(C))
    A = eye - np.repeat(weight, 3)[:, None] * C
    # The z component on the symmetry plane is a support, never a friction unknown.
    A[C.diagonal() == 0] = 0
    return weight, eye, A


def equilibrium(C, demand, initial, mu, limit=60, *, operator=None):
    weight, eye, A = operator if operator is not None else _operator(C)
    offset = (weight[:, None] * demand).ravel()

    def residual(f, tangent=False):
        v = (A @ f + offset).reshape(-1, 3)
        p = np.maximum(v[:, 0], 0)
        s = v[:, 1:]
        length = np.linalg.norm(s, axis=1)
        radius = mu * p
        slide = length > radius
        unit = s / np.maximum(length[:, None], 1e-30)
        projected = np.column_stack(
            (p, np.where(slide[:, None], unit * radius[:, None], s))
        )
        res = f - projected.ravel()
        if not tangent:
            return res
        D = np.zeros((len(p), 3, 3))
        D[:, 0, 0] = v[:, 0] > 0
        D[(~slide) & (p > 0), 1:, 1:] = np.eye(2)
        q = unit[slide]
        D[slide, 1:, 0] = mu * q * D[slide, 0, 0, None]
        D[slide, 1:, 1:] = (radius[slide] / length[slide])[:, None, None] * (
            np.eye(2) - q[:, :, None] * q[:, None, :]
        )
        return res, eye - (D @ A.reshape(len(p), 3, -1)).reshape(A.shape)

    f = initial.copy()
    for iteration in range(limit):
        r, J = residual(f, True)
        if abs(r).max() < 1e-8:
            return f, iteration
        delta = np.linalg.solve(J, -r)
        for k in range(16):
            trial = f + delta * (0.5**k)
            if np.linalg.norm(residual(trial)) < np.linalg.norm(r):
                f = trial
                break
        else:
            raise ValueError("Newton line search stalled")
    raise ValueError("Newton iteration budget exhausted")


def trace(
    system,
    path,
    mu=0.1,
    split=0,
    *,
    observe=None,
    split_open=False,
    subdivisions=1,
    split_reverse=False,
    finish=None,
):
    """Refine closing intervals and optionally opening intervals before committing."""
    if type(split) is not int or not 0 <= split <= 8 or not np.isfinite(mu) or mu < 0:
        raise ValueError("Invalid reclosure resolution or friction coefficient")
    if type(subdivisions) is not int or subdivisions not in (1, 2, 4, 8):
        raise ValueError("Invalid load subdivisions")
    a, C = system
    state = np.zeros(3)
    forces = np.zeros(len(C))
    position = np.zeros((len(a), 3))
    gap = np.zeros(len(a))
    rows = []
    operator = _operator(C)
    for name, depth, x, slope in path:
        work = 0.0
        accepted = 0
        events = 0
        max_span = 0.0
        iterations = 0
        goal = np.array([depth, x, slope])
        pending = [
            (
                goal
                if i == subdivisions
                else state + (goal - state) * i / subdivisions,
                0,
            )
            for i in range(subdivisions, 0, -1)
        ]
        while pending:
            end, k = pending.pop()
            demand = position.copy()
            demand[:, 0] = end[0] + a * end[2]
            demand[:, 1] += end[1] - state[1]
            trial, it = equilibrium(C, demand, forces, mu, operator=operator)
            iterations += it
            traction = trial.reshape(-1, 3)
            p = traction[:, 0]
            shear = traction[:, 1:]
            closes = (gap > 1e-10) & (p > 1e-6)
            refine = closes.any()
            if split_open and k < split:
                trial_gap = C[::3] @ trial - demand[:, 0]
                refine |= np.any((forces[::3] > 1e-6) & (trial_gap > 1e-10))
            if split_reverse and k < split:
                old = forces.reshape(-1, 3)
                # Bracket unloading from the friction limit and a shear sign change.
                active = (old[:, 0] > 1e-6) & (p > 1e-6)
                unloading = (
                    np.linalg.norm(old[:, 1:], axis=1) >= mu * old[:, 0] - 1e-7
                ) & (np.linalg.norm(shear, axis=1) < mu * p - 1e-7)
                reverse = old[:, 1] * shear[:, 0] < -1e-10
                refine |= np.any(active & (unloading | reverse))
            if refine and k < split:
                # No state or dissipation is committed for a discarded trial.
                pending.extend([(end, k + 1), ((end + state) / 2, k + 1)])
                continue
            if closes.any():
                events += int(closes.sum())
                max_span = max(
                    max_span, abs(end[0] - state[0]) + 0.5 * abs(end[2] - state[2])
                )
            position = (C @ trial).reshape(-1, 3)
            gap = position[:, 0] - demand[:, 0]
            slip = position[:, 1:] - demand[:, 1:]
            loss = -np.sum(shear * slip, axis=1)
            if (
                not np.isfinite(position).all()
                or p.min() < -1e-7
                or gap.min() < -1e-11
                or abs(p * gap).max() > 1e-8
                or np.any(np.linalg.norm(shear, axis=1) > mu * p + 1e-7)
                or abs(loss - mu * p * np.linalg.norm(slip, axis=1)).max() > 1e-8
                or np.any((gap > 1e-10) & (p > 1e-6))
            ):
                raise ValueError(f"{name} failed Newton contact checks")
            if observe is not None:
                observe(name, gap, trial, position, end)
            work += 2 * float(loss.sum())
            state, forces = end, trial
            accepted += 1
        if finish is not None:
            finish(name, end, gap, traction, accepted)
        rows.append(
            {
                "stage": name,
                "normal_N": float(2 * p.sum()),
                "normalMoment_Nm": float(2 * a @ p),
                "shearX_N": float(2 * shear[:, 0].sum()),
                "dissipation_J": work,
                "maxGap_m": float(gap.max()),
                "openHalfNodes": int((gap > 1e-10).sum()),
                "substeps": accepted,
                "reclosures": events,
                "maxReclosureStroke_m": float(max_span),
                "iterations": iterations,
            }
        )
    return rows
