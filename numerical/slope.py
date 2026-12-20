"""Dry plane-strain c-phi reduction. Compression-positive stress, x right, y up."""

import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import splu
from core import capture, model


def mesh(n, extension):
    """Regular rectangular grid ending in triangular cells at the face, T6 elevation."""
    nodes = []
    triangles = []
    index = {}

    def node(i, j):
        key = i, j
        if key not in index:
            index[key] = len(nodes)
            nodes.append([20 * i / n, 10 * j / n])
        return index[key]

    for i in range(n + extension):
        for j in range(min(i + 1, n)):
            a, b, c = node(i, j), node(i + 1, j), node(i + 1, j + 1)
            triangles.append([a, b, c])
            if j < i:
                triangles.append([a, c, node(i, j + 1)])
    edges = {}
    cells = []
    for corners in triangles:
        cell = corners.copy()
        for k in range(3):
            i, j = sorted([corners[k], corners[(k + 1) % 3]])
            if (i, j) not in edges:
                edges[i, j] = len(nodes)
                nodes.append([(u + v) / 2 for u, v in zip(nodes[i], nodes[j])])
            cell.append(edges[i, j])
        cells.append(cell)
    return np.asarray(nodes), np.asarray(cells)


def system(nodes, cells, gamma):
    """Quadratic triangles, three-point degree-two rule."""
    x = nodes[cells[:, :3]]
    J = x[:, 1:] - x[:, :1]
    area = np.linalg.det(J) / 2
    if np.any(area <= 0):
        raise ValueError("Invalid orientation")
    G = np.array([[-1, -1], [1, 0], [0, 1]]) @ np.linalg.inv(J).transpose(0, 2, 1)
    B = np.zeros((len(cells), 3, 3, 12))
    for k, L in enumerate((np.eye(3) * 3 + 1) / 6):
        d = (4 * L[:, None] - 1) * G
        edge = 4 * (L[:, None] * np.roll(G, -1, axis=1) + np.roll(L, -1)[:, None] * G)
        D = np.concatenate((d, edge), axis=1)
        B[:, k, 0, 0::2] = B[:, k, 2, 1::2] = -D[:, :, 0]
        B[:, k, 1, 1::2] = B[:, k, 2, 0::2] = -D[:, :, 1]
    ndof = 2 * len(nodes)
    conn = (cells[:, :, None] * 2 + [0, 1]).reshape(-1, 12)
    rows = np.repeat(np.arange(len(cells) * 9), 12)
    cols = np.repeat(conn, 9, axis=0).ravel()
    B = sp.csr_matrix((B.ravel(), (rows, cols)), shape=(len(cells) * 9, ndof))
    force = np.zeros(ndof)
    for j in range(3, 6):
        np.add.at(force, 2 * cells[:, j] + 1, -gamma * area / 3)
    free = np.ones((len(nodes), 2), bool)
    free[nodes[:, 1] == 0] = False
    free[nodes[:, 0] == nodes[:, 0].max(), 0] = False
    return B, np.repeat(area / 3, 3), force, free.ravel()


def mc(sigma, c, phi):
    """Principal active-set correction for zero dilation. Order xx, yy, xy, zz."""
    x, y, tau, z = sigma.T
    mid = 0.5 * (x + y)
    diff = 0.5 * (x - y)
    r = np.hypot(diff, tau)
    order = np.column_stack([mid + r, mid - r, z])
    hi = order.max(axis=1)
    lo = order.min(axis=1)
    s = np.sin(phi)
    a, b, k = 1 - s, 1 + s, 2 * c * np.cos(phi)
    f = a * hi - b * lo - k
    active = f > 0.0
    if not np.any(active):
        return sigma, active, np.zeros_like(active)
    i = np.flatnonzero(active)
    stress = order[i]
    trace = stress.sum(axis=1)
    upper, lower = hi[i] - 0.5 * f[i], lo[i] + 0.5 * f[i]
    middle = trace - hi[i] - lo[i]
    # At a double principal stress enforce equal returned values and fixed trace.
    top = upper < middle
    bottom = lower > middle
    upper[top] = (k + b * trace[top]) / (a + 2 * b)
    lower[top] = trace[top] - 2 * upper[top]
    lower[bottom] = (a * trace[bottom] - k) / (2 * a + b)
    upper[bottom] = trace[bottom] - 2 * lower[bottom]
    # A zero-dilatancy shear return cannot increase mean pressure beyond the apex.
    # Explicit tensile cap at the vertex, with activity recorded in the trace.
    apex = np.zeros_like(active)
    if s > 0:
        cutoff = -k / (2 * s)
        mask = trace < 3 * cutoff
        apex[i[mask]] = True
        lower[mask] = upper[mask] = cutoff
    result = np.clip(stress, lower[:, None], upper[:, None])
    mean = (result[:, 0] + result[:, 1]) / 2
    fac = (result[:, 0] - result[:, 1]) / (2 * np.maximum(r[i], 1e-14))
    out = sigma.copy()
    out[i] = np.column_stack(
        [mean + fac * diff[i], mean - fac * diff[i], fac * tau[i], result[:, 2]]
    )
    return out, active, apex


def stiffness(E, nu):
    g = E / (2 + 2 * nu)
    lam = 2 * nu * g / (1 - 2 * nu)
    return np.array(
        [[lam + 2 * g, lam, 0], [lam, lam + 2 * g, 0], [0, 0, g], [lam, lam, 0]]
    )


def equilibrate(B, w, F, C, old, c, phi, maxit=60):
    u0, s0 = old
    u = u0.copy()
    norm = np.linalg.norm(F)
    W = B.T @ sp.diags(np.repeat(w, 3))

    def evaluate(v):
        trial = s0 + (B @ (v - u0)).reshape(-1, 3) @ C.T
        stress, active, apex = mc(trial, c, phi)
        R = F - W @ stress[:, :3].ravel()
        return np.linalg.norm(R) / norm, R, trial, stress, active, apex

    now = evaluate(u)
    reason = "iteration limit"
    log = []
    for it in range(maxit):
        error, R, trial, stress, active, apex = now
        log.append(float(error))
        report = dict(
            iterations=it,
            residual=error,
            active=int(sum(active)),
            apex=int(sum(apex)),
            maxMotion=float(abs(u - u0).max()),
        )
        if error < 1e-6:
            return (u, stress), dict(report, accepted=True, residuals=log)
        D = np.broadcast_to(C[:3], (len(w), 3, 3)).copy()
        # Directional derivative only where plastic, perturbation in strain.
        if active.any():
            h = 1e-9
            sel = trial[active]
            for j in range(3):
                pert = mc(sel + h * C[:, j], c, phi)[0]
                D[active, :, j] = (pert[:, :3] - stress[active, :3]) / h
        tangent = sp.bsr_matrix(
            (D, np.arange(len(w)), np.arange(len(w) + 1)), shape=(len(w) * 3,) * 2
        )
        K = (W @ tangent @ B).tocsc()
        try:
            du = splu(K).solve(R)
        except RuntimeError:
            reason = "singular tangent"
            break
        for alpha in 0.5 ** np.arange(10):
            cand = evaluate(u + alpha * du)
            if cand[0] < error:
                u += alpha * du
                now = cand
                break
        else:
            reason = "line search stalled"
            break
    return None, dict(report, accepted=False, reason=reason, residuals=log)


def solve(n, extension, trace):
    nodes, cells = mesh(n, extension)
    B, w, F, free = system(nodes, cells, 20.0)
    C = stiffness(1e5, 0.3)
    Bf = B[:, free]
    old = np.zeros(sum(free)), np.zeros((len(w), 4))
    history = []

    def trial(factor, weight=1.0):
        state, info = equilibrate(
            Bf,
            w,
            F[free] * weight,
            C,
            old,
            10 / factor,
            np.arctan(np.tan(np.radians(20)) / factor),
        )
        history.append(dict(factor=factor, gravity=weight, **info))
        return state

    for g in (0.5, 1.0):
        old = trial(1.0, g)
        if old is None:
            raise ArithmeticError("Gravity initialization failed: " + str(history[-1]))
    low = 1.0
    high = None
    while low < 3:
        if high and high - low < 0.0063:
            break
        factor = (low + high) / 2 if high else low + 0.1
        state = trial(factor)
        if state is None:
            high = factor
        else:
            old = state
            low = factor
    if not high or low <= 1.0:
        raise ArithmeticError("No resolved numerical strength bracket")
    # A failed solve alone is insufficient. Require an increase in incremental
    # flexibility of the equilibrated branch and significant local plasticity.
    rates = []
    last = 1.0
    for step in history:
        if step["accepted"] and step["factor"] > 1:
            rates.append(step["maxMotion"] / (step["factor"] - last))
            last = step["factor"]
    if rates[-1] < 10 * rates[0] or not np.isfinite(rates).all():
        raise ArithmeticError("Insufficient displacement evidence of strength loss")
    u = np.zeros_like(F)
    u[free] = old[0]
    reaction = B.T @ (w[:, None] * old[1][:, :3]).ravel() - F
    err = np.linalg.norm(reaction[free]) / np.linalg.norm(F[free])
    balance = (reaction * (~free) + F).reshape(-1, 2).sum(axis=0)
    if not err < 1e-6 or not np.linalg.norm(balance) < 1e-6 * abs(F.sum()):
        raise ArithmeticError("Final slope equilibrium check failed")
    strain = (B @ u).reshape(-1, 3)
    plastic = strain - np.linalg.solve(C[:3], old[1][:, :3].T).T
    shear = np.hypot(plastic[:, 0] - plastic[:, 1], plastic[:, 2])
    if not shear.max() > 1e-4:
        raise ArithmeticError("Insufficient plastic deformation")
    capture("slope_plastic_shear", shear)
    capture("slope_xy_m", nodes)
    capture("slope_cells", cells)
    capture("slope_ux_uy_m", u.reshape(-1, 2))
    capture("slope_xx_yy_xy_zz_kPa", old[1])
    model(
        trace,
        len(cells),
        "Plane strain T6, gravity first, fixed toe-level base, "
        "roller at right. Zero-dilation MC with apex cap. Reduce c and tan(phi) "
        "together. Report the last equilibrated strength factor below numerical "
        "loss of convergence, not a proven physical failure load.",
        dofs=len(F),
        relativeResidual=err,
        history=history,
        bracket=[low, high],
        crestExtension=nodes[:, 0].max() - 20.0,
        verticalReaction=reaction[~free & (np.arange(len(F)) % 2 == 1)].sum(),
        weight=-F.sum(),
        forceImbalance=balance.tolist(),
        incrementalFlexibilityRatio=rates[-1] / rates[0],
        peakPlasticShear=shear.max(),
        maxAbsDisplacement=float(abs(u).max()),
    )
    return [low]


def analyse(task, level, trace):
    if task != "slope-griffiths-lane":
        return None
    return solve(8 * level, 8 * level + 4 * level**2, trace)
