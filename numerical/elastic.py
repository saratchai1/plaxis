"""Tensor-product and Fourier-mode finite element models."""

from functools import reduce
from itertools import product

import numpy as np
import scipy.sparse as sp
from core import assemble, capture, check, model, solve
from scipy.sparse.linalg import cg


def tensor_grid(axes, axisymmetric=False):
    # B[axis, flag left derivative, flag right derivative]
    basis = {}
    for i, x in enumerate(axes):
        h = np.diff(x)
        elem = np.arange(len(h))[:, None] + np.arange(2)
        local = {p: np.zeros((len(h), 2, 2)) for p in product([0, 1], repeat=2)}
        if i == 0 and axisymmetric:
            local.update(
                {p: np.zeros((len(h), 2, 2)) for p in product([0, 1, 2], repeat=2)}
            )
        for t in [0.5 - 0.5 / np.sqrt(3), 0.5 + 0.5 / np.sqrt(3)]:
            w = h * 0.5
            a = [np.tile([1 - t, t], (len(h), 1)), np.array([[-1, 1]]) / h[:, None]]
            if i == 0 and axisymmetric:
                r = x[:-1] + t * h
                w = w * r
                a.append(a[0] / r[:, None])
            for p, q in local:
                local[p, q] += w[:, None, None] * a[p][:, :, None] * a[q][:, None, :]
        for p, m in local.items():
            basis[i, *p] = assemble(elem, m)
    d = len(axes)

    def B(j=None, k=None):
        def flag(l, i):
            if l == d:
                return 2 * (i == 0)
            return int(l == i)

        return reduce(
            lambda x, y: sp.kron(x, y, format="csr"),
            [basis[i, flag(j, i), flag(k, i)] for i in range(d)],
        )

    return B


def stiffness(axes, E, nu, axisym=False):
    B = tensor_grid(axes, axisym)
    d = len(axes)
    G = E / (2 * (1 + nu))
    lam = G * 2 * nu / (1 - 2 * nu)
    L = sum(B(i, i) for i in range(d))
    blocks = [
        [lam * B(i, j) + G * B(j, i) + (G * L if i == j else 0) for j in range(d)]
        for i in range(d)
    ]
    if axisym:
        blocks[0][0] += (lam + 2 * G) * B(d, d)
        for j in range(d):
            blocks[0][j] += lam * B(d, j)
            blocks[j][0] += lam * B(j, d)
    return sp.bmat(blocks, format="csr"), B()


def surface(task, level, trace, *, extent=None):
    rect = task == "rectangular-load-stress"
    axis = "circular" in task
    n = (4 if rect else 12) * level
    far = extent or (12 if rect else 150) * level
    x = np.r_[np.linspace(0, 1, n + 1), np.geomspace(1, far, 3 * n + 1)[1:]]
    z = x
    if task.startswith("rigid"):
        # Grade both sides of the mixed displacement/traction edge.
        x = np.r_[
            1 - np.linspace(1, 0, n + 1) ** 2,
            1 + np.geomspace(1 / n**2, far - 1, n * 3),
        ]
        z = np.r_[0, np.geomspace(1 / n**2, far, n * 4)]
    axes = [x, x, z] if rect else [x, z]
    d = len(axes)
    K, _ = stiffness(axes, 20000, 0.3, axis)
    ids = np.arange(K.shape[0]).reshape((d, *map(len, axes)))
    fixed = np.zeros(ids.shape, dtype=bool)
    for i in range(d):
        for side in [0, -1] if i != d - 1 else [-1]:
            fixed[i].swapaxes(i, 0)[side] = True
    load = ids[-1, ..., 0][(slice(0, n + 1),) * (d - 1)].ravel()
    model(
        trace,
        np.prod([len(y) - 1 for y in axes]),
        "Q1 tensor product elasticity, roller box with base fixed vertically. Symmetry. Nodal settlement and stress recovered from depth derivatives on axis and adjacent lateral differences.",
        extent=far,
        grid=x.tolist(),
        dimension=d,
        axisymmetric=axis,
        depth=z.tolist(),
    )
    f = np.zeros(K.shape[0])
    if task.startswith("rigid"):
        fixed.ravel()[load] = True
        f[load] = 1
        u = solve(K, f * 0, trace, np.flatnonzero(fixed), f[fixed.ravel()])
        reaction = (K @ u)[load].sum()
        trace.update(relativeForceError=check((K @ u)[ids[-1].ravel()].sum(), reaction))
        return [1000 * 50 / reaction]
    w = np.ones(n + 1) / n
    w[[0, -1]] *= 0.5
    if axis:
        w = w * x[: n + 1]
        w[0] += 1 / (6 * n * n)
        w[-1] -= 1 / (6 * n * n)
    f[load] = 100 * np.outer(w, w).ravel() if rect else 100 * w
    if rect:
        free = np.flatnonzero(~fixed.ravel())
        A = K[free, :][:, free]
        u, info = cg(A, f[free], M=sp.diags(1 / A.diagonal()), rtol=1e-8, maxiter=2500)
        if info:
            raise ArithmeticError("3D CG did not converge")
        trace.update(dofs=len(f), relativeResidual=check(A @ u - f[free], f[free]))
        v = np.zeros_like(f)
        v[free] = u
    else:
        v = solve(K, f, trace, np.flatnonzero(fixed))
    vertical = ids[-1].ravel()
    reaction = (K @ v - f)[vertical][fixed[-1].ravel()].sum()
    trace.update(relativeForceError=check(f.sum() + reaction, f.sum()))
    if task.endswith("settlement"):
        return v[load[[0, -1]]] * 1000
    U = v[ids]
    ux = U[0, 1, 0, :] if rect else U[0, 1, :]
    uz = U[-1, 0, 0, :] if rect else U[-1, 0, :]
    mu = 20000 / 2.6
    lam = 1.5 * mu
    stress = -(lam + 2 * mu) * np.gradient(uz, z) - lam * ux / x[1] * (
        2 if axis or rect else 1
    )
    capture("vertical_stress", stress)
    capture("displacement", U)
    return np.interp([1, 2] if axis or rect else [1, 2, 4], z, stress)


def rayleigh(level, trace):
    h = 0.8 / level
    x = np.arange(0, 110, h)
    z = np.arange(0, 100, h)
    K, M = stiffness([x, z], 200000, 0.25)
    inv = 1 / np.tile(2 * (M @ np.ones(M.shape[0])), 2)
    u = np.zeros(len(inv))
    last = u.copy()
    dt = h / 720
    t = np.arange(0, 0.4, dt)
    impulse = (1 - 2 * (np.pi * 10 * (t - 0.12)) ** 2) * np.exp(
        -((np.pi * 10 * (t - 0.12)) ** 2)
    )
    source = M.shape[0]
    points = source + np.rint(np.array([20, 40]) / h).astype(int) * len(z)
    history = []
    error = 0
    for step, p in enumerate(impulse):
        f = -K @ u
        f[: len(z)] = 0
        f[source] += p
        next_u = 2 * u - last + f * inv * dt**2
        if step % 25 == 0:
            error = max(error, check((next_u - 2 * u + last) / (dt**2 * inv) - f, f))
        last, u = u, next_u
        history.append(u[points])
    capture("receiver_vertical_displacement", history)
    peak = t[np.argmax(history, axis=0)] + dt
    if not np.all(np.isfinite(history)) or peak[0] >= peak[1]:
        raise ArithmeticError("No wave arrival")
    model(
        trace,
        (len(x) - 1) * (len(z) - 1),
        "Plane strain Q4, lumped mass, symmetry boundary and distant free edges. Central differences. Peak vertical displacement lag between surface receivers.",
        dofs=len(u),
        dt=dt,
        arrival=peak.tolist(),
        relativeResidual=error,
        steps=len(t),
    )
    return [20 / np.diff(peak)[0]]


def radial(task, level, trace):
    kir = task.startswith("kirsch")
    sphere = task.startswith("spherical")
    n = 400 * level
    r = np.geomspace(
        3 if kir else 1, (150 if kir else 50) * level if kir or sphere else 3, n + 1
    )
    R = (r[:-1] + r[1:]) / 2
    h = np.diff(r)
    grad = np.array([[-1, 1]]) / h[:, None]
    shape = np.array([[0.5, 0.5]]) / R[:, None]
    d = int(sphere) + 1
    nu, E = (0.25, 500000) if kir else (0.3, 20000)
    G = E / (2 + 2 * nu)
    lam = 2 * nu * G / (1 - 2 * nu)
    C = np.eye(3) * 2 * G + lam
    C[2, :] = C[:, 2] = 0
    C[2, 2] = G
    if sphere:
        C[1, 1] = d * (2 * G + lam * d)
        C[0, 1] = C[1, 0] = d * lam
    model(
        trace,
        n,
        "Radial P1 annuli with midpoint integration. Kirsch uses Fourier modes 0 and 2 with side and crown stress extrapolation. Outer traction natural.",
        outer=r[-1],
    )

    def mode(m):
        B = np.zeros((n, 3, 2 if not m else 4))
        B[:, 0, :2] = grad
        B[:, 1, :2] = shape
        if m:
            B[:, 1, 2:] = m * shape
            B[:, 2, :2] = -m * shape
            B[:, 2, 2:] = grad - shape
        conn = np.arange(n)[:, None] + [0, 1]
        if m:
            conn = np.hstack((conn, conn + n + 1))
        K = assemble(conn, (B.swapaxes(1, 2) @ C @ B) * (R**d * h)[:, None, None])
        f = np.zeros(K.shape[0])
        if kir:
            f[n] = r[-1] * (500 if m else -1500)
            if m:
                f[-1] = r[-1] * -500
        else:
            f[0] = 100
        u = solve(K, f, trace)
        s = (C @ B @ u[conn][..., None])[:, 1, 0]
        capture(f"hoop_resultant_mode_{m}", s)
        return u[0] * 1000, (s[0] + (s[0] - s[1]) * (R[0] - r[0]) / (R[1] - R[0])) / d

    u, s = mode(0)
    if kir:
        error = trace["relativeResidual"]
        _, t = mode(2)
        trace["relativeResidual"] = max(error, trace["relativeResidual"])
        trace["dofs"] = 3 * (n + 1)
        return -s - t, -s + t
    return [u] if sphere else [u, s]


def analyse(task, level, trace):
    if task in (
        "spherical-cavity-elastic",
        "lame-thick-cylinder",
        "kirsch-tunnel-elastic",
    ):
        return radial(task, level, trace)
    if task in (
        "rectangular-load-stress",
        "strip-load-stress",
        "rigid-circular-footing-settlement",
        "circular-load-stress",
        "circular-load-settlement",
    ):
        return surface(task, level, trace)
