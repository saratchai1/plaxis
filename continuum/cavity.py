"""SI radial continuum finite elements. Public geometry, material and loading data only."""

import hashlib
import json
from datetime import datetime, timezone

import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import spsolve

from general.mesh import keys, number, require


def solve(model):
    keys(
        model,
        "units analysis symmetry inner outer elements kind E G nu cohesion phi initial control",
    )
    require(
        model["analysis"] == "cavity" and model["units"] == "SI", "Use SI cavity model"
    )
    require(model["symmetry"] in ("cylinder", "sphere"), "Unsupported symmetry")
    d = 3 if model["symmetry"] == "sphere" else 2
    a, b = number(model["inner"], True), number(model["outer"], True)
    n = model["elements"]
    require(type(n) is int and 4 <= n <= 5000 and 1.00001 < b / a <= 1e6, "Radial mesh")
    x = np.geomspace(a, b, n + 1)
    kind = model["kind"]
    require(
        kind in ("elastic", "tresca", "mohr_coulomb", "incompressible_tresca"),
        "Unsupported radial material",
    )
    keys(
        model,
        "units analysis symmetry inner outer elements kind control "
        + {
            "elastic": "E nu",
            "tresca": "E nu initial cohesion",
            "mohr_coulomb": "E nu initial cohesion phi",
            "incompressible_tresca": "G initial cohesion",
        }[kind],
    )
    bc = model["control"]
    raw = json.dumps(
        model, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()
    with np.errstate(divide="raise", invalid="raise", over="raise"):
        if kind == "incompressible_tresca":
            fields = expansion(
                x,
                d,
                number(model["G"], True),
                number(model["cohesion"], True),
                number(model["initial"]),
                bc,
            )
        else:
            E, nu = number(model["E"], True), number(model["nu"])
            require(0 <= nu < 0.5, "Poisson ratio")
            if kind == "elastic":
                fields = elastic(x, d, E, nu, bc)
            else:
                phi = number(model["phi"]) if kind == "mohr_coulomb" else 0
                require(0 <= phi < 60, "Friction angle")
                fields = plastic(
                    x,
                    d,
                    E,
                    nu,
                    number(model["cohesion"], True),
                    phi,
                    number(model["initial"]),
                    bc,
                )
    result = dict(
        model=json.loads(raw),
        sha256=hashlib.sha256(raw).hexdigest(),
        calculatedAt=datetime.now(timezone.utc).isoformat(),
        engine="GeoFlow SI 6.0.0-rc.1",
        mesh=dict(nodes=x.tolist(), elements=[[i, i + 1] for i in range(n)]),
        converged=True,
        **fields,
    )
    return json.loads(json.dumps(result, allow_nan=False))


def elastic(x, dim, E, nu, bc):
    """Outer Cartesian compression split into mean and second harmonic tractions.
    Displacement positive outward, hoop stress positive compression in outputs.
    """
    keys(bc, "pressure outsideX outsideY" if dim == 2 else "pressure outside")
    wall = number(bc["pressure"])
    sx = number(bc.get("outsideX", bc.get("outside", 0)))
    sy = number(bc.get("outsideY", bc.get("outside", 0)))
    n = len(x) - 1
    mid = (x[:-1] + x[1:]) / 2
    h = np.diff(x)
    grad = np.array([[-1.0, 1.0]]) / h[:, None]
    hoop = 0.5 / mid[:, None]
    G = E / (2 + 2 * nu)
    lam = 2 * nu * G / (1 - 2 * nu)
    sides = dim - 1
    C = np.array(
        [
            [2 * G + lam, lam * sides, 0],
            [lam * sides, (2 * G + lam * sides) * sides, 0],
            [0, 0, G],
        ]
    )
    modes = []
    for m in [0, 2] if sx != sy else [0]:
        B = np.zeros((n, 3, 4 if m else 2))
        B[:, 0, :2] = grad
        B[:, 1, :2] = hoop
        conn = np.arange(n)[:, None] + [0, 1]
        if m:
            B[:, 1, 2:] = m * hoop
            B[:, 2, :2] = -m * hoop
            B[:, 2, 2:] = grad - hoop
            conn = np.hstack((conn, conn + n + 1))
        blocks = (B.swapaxes(1, 2) @ C @ B) * (mid**sides * h)[:, None, None]
        rows, cols = np.broadcast_arrays(conn[:, :, None], conn[:, None, :])
        K = sp.coo_matrix((blocks.ravel(), (rows.ravel(), cols.ravel()))).tocsc()
        f = np.zeros(K.shape[0])
        if m:
            f[n] = (sy - sx) * x[-1] / 2
            f[-1] = -f[n]
        else:
            f[0] = wall * x[0] ** sides
            f[n] = -(sx + sy) * x[-1] ** sides / 2
        u = spsolve(K, f)
        res = np.linalg.norm(K @ u - f, np.inf) / max(np.linalg.norm(f, np.inf), 1e-20)
        require(res <= 1e-7, "Elastic radial force imbalance")
        stress = -(C @ B @ u[conn][..., None])[:, 1, 0] / sides
        inner = stress[0] + (stress[0] - stress[1]) * (mid[0] - x[0]) / (
            mid[1] - mid[0]
        )
        modes.append(
            dict(
                order=m,
                coefficients=u.tolist(),
                hoopStress=stress.tolist(),
                wallHoop=inner,
                residual=res,
            )
        )
    g = modes[0]["wallHoop"]
    t = modes[1]["wallHoop"] if len(modes) > 1 else 0
    return dict(
        modes=modes,
        meanWallDisplacement=modes[0]["coefficients"][0],
        hoopX=g + t,
        hoopY=g - t,
    )


def radial_mesh(radius, dimension):
    """One pressure/strain station per cell. Conjugate radial stresses at both ends."""
    n = len(radius) - 1
    h = np.diff(radius)
    mid = (radius[:-1] + radius[1:]) / 2
    if radius[0] <= 0 or not np.all(h > 0):
        raise ValueError("Non-positive radial volume")
    d = sp.diags([-1 / h, 1 / h], [0, 1], shape=(n, n + 1))
    t = sp.diags([0.5 / mid, 0.5 / mid], [0, 1], shape=(n, n + 1))
    B = sp.vstack([d, t, t if dimension == 3 else t * 0]).tocsr()
    weight = np.diff(radius**dimension) / dimension
    return B, weight


def radial_return(trial, C, direction, phi, cohesion, sphere=False):
    """Principal radial and tangential faces, zero dilatancy.
    Monotone radial loading. Compression axis r on expansion, theta on unloading.
    """
    k = np.sin(np.radians(phi))
    intercept = 2 * cohesion * np.cos(np.radians(phi))
    g = direction * np.array([[1.0, -1, 0], [1.0, 0, -1]])
    normals = g - k * abs(g)
    y = trial @ normals.T - intercept
    # The secondary face is z in plane strain and the second hoop on a sphere.
    A = normals @ C @ g.T
    dg = np.zeros_like(y)
    main = y[:, 0] > 1e-12 * max(cohesion, np.max(np.abs(trial)))
    dg[main, 0] = y[main, 0] / A[0, 0]
    corner = main & (y[:, 1] - dg[:, 0] * A[1, 0] > 0)
    if sphere:
        corner = main
    invA = np.linalg.inv(A)
    dg[corner] = y[corner] @ invA.T
    stress = trial - dg @ g @ C
    tangents = [
        C,
        C - np.outer(C @ g[0], normals[0] @ C) / A[0, 0],
        C - C @ g.T @ invA @ normals @ C,
    ]
    zone = main.astype(int) + corner.astype(int)
    return stress, np.array(tangents)[zone], zone, dg


def plastic(x, dim, E, nu, c, phi, p0, bc):
    """Incremental principal-face return with a nonsymmetric algorithmic tangent."""
    n = len(x) - 1
    a = x[0]
    pressure = "pressure" in bc
    keys(bc, "steps pressure" if pressure else "steps expansion stopAtFullYield")
    count = bc["steps"]
    require(
        type(count) is int and 1 <= count <= 200 and n * count <= 500000, "Step budget"
    )
    require(p0 >= 0, "Initial confinement")
    change = p0 - number(bc["pressure"]) if pressure else number(bc["expansion"], True)
    stop = bc.get("stopAtFullYield", False)
    require(
        type(stop) is bool and (0 < change <= p0 if pressure else change / a <= 0.1),
        "Monotonic loading required",
    )
    require(not stop or phi == 0, "Full plasticity criterion restricted to Tresca")
    B, w = radial_mesh(x, dim)
    W = B.T @ sp.diags(np.tile(w, 3))
    C = E / (1 + nu) * (np.eye(3) + nu / (1 - 2 * nu))
    u = np.zeros(n + 1)
    stress = np.full((n, 3), p0)
    area = a ** (dim - 1)
    history = []
    first = None
    free = slice(0 if pressure else 1, None)
    yielded = np.zeros(n, dtype=bool)
    k = np.sin(np.radians(phi))
    strength = 2 * c * np.cos(np.radians(phi))
    previous_tangent = None
    for j in range(1, count + 1):
        old = u.copy()
        step = change * j / count
        if not pressure:
            u[0] = -step
        scale = max(step if pressure else 0, c, p0) * area

        def residual(v):
            trial = stress + (B @ (v - old)).reshape(3, n).T @ C
            s, D, zone, dg = radial_return(
                trial, C, -1 if pressure else 1, phi, c, dim == 3
            )
            R = W @ (s - p0).T.ravel()
            if pressure:
                R[0] -= step * area
            error = np.linalg.norm(R[free], np.inf) / scale
            return error, R, s, D, zone, dg

        for it in range(60):
            error, R, s, D, zone, dg = residual(u)
            if error < 2e-9:
                break
            if it == 0 and previous_tangent is not None:
                D = previous_tangent
            tangent = sp.bmat(
                [[sp.diags(D[:, i, column]) for column in range(3)] for i in range(3)],
                format="csr",
            )
            K = (W @ tangent @ B).tocsc()
            du = spsolve(K[free, free], -R[free])
            for damping in 0.5 ** np.arange(12):
                trial = u.copy()
                trial[free] += damping * du
                if residual(trial)[0] < error:
                    u = trial
                    break
            else:
                raise ArithmeticError(f"Radial line search stalled {j} {it} {error}")
        else:
            raise ArithmeticError("Radial iteration limit")
        excess = (1 - k) * s.max(axis=1) - (1 + k) * s.min(axis=1) - strength
        require(
            dg.min() >= -1e-10 and excess.max() <= max(c, p0) * 1e-8,
            "Unresolved yield surface",
        )
        # At zero increment the elastic predictor lies on the yield surface.
        # Seed the next predictor with the accepted loading-side tangent.
        previous_tangent = D
        stress = s
        yielded |= zone > 0
        p = p0 - (step if pressure else R[0] / area)
        if j == 1 and not yielded.any():
            # Scale the computed initial elastic stress increment to the first
            # principal yield inequality, including initial confinement.
            delta = stress - p0
            drive = np.max((1 - k) * delta.max(axis=1) - (1 + k) * delta.min(axis=1))
            if drive > 0:
                first = p0 + (p - p0) * (strength + 2 * k * p0) / drive
        history.append(
            dict(
                pressure=p,
                contraction=u[0],
                residual=error,
                iterations=it,
                active=int(np.sum(zone > 0)),
                yielded=int(yielded.sum()),
            )
        )
        if stop and (zone > 0).all():
            break
    full = bool((zone > 0).all())
    require(not stop or full, "Full plastic state not reached")
    require(not np.any(np.diff(yielded.astype(int)) > 0), "Disconnected plastic zone")
    return dict(
        history=history,
        contraction=u.tolist(),
        stress=stress.tolist(),
        fullYield=full,
        plasticRadius=float(x[yielded.sum()]) if yielded.any() else None,
        firstYieldPressure=first,
    )


def expansion(x, dim, G, cu, p0, bc):
    """Incompressible Hencky stretch in mixed P1/P0 radial volume coordinates."""
    keys(bc, "stretch steps requirePlateau")
    n = len(x) - 1
    steps = bc["steps"]
    factor = number(bc["stretch"], True)
    plateau = bc.get("requirePlateau", False)
    require(
        type(plateau) is bool
        and type(steps) is int
        and 2 <= steps <= 200
        and n * steps <= 500000,
        "Expansion step budget",
    )
    require(p0 >= 0 and 1 < factor < min(100, x[-1] / x[0]), "Expansion domain")
    X = x**dim / dim
    volume = np.diff(X)
    grad = sp.diags([-np.ones(n), np.ones(n)], [0, 1], shape=(n, n + 1), format="csc")
    lift = spsolve(grad[:, 1:], -grad[:, 0].toarray().ravel())
    history = []
    for stretch in np.geomspace(1, factor, steps + 1):
        change = X[0] * (stretch**dim - 1)
        v = change * np.r_[1.0, lift]
        volume_error = np.max(abs(grad @ v) / volume)
        current = X + v
        strain = np.log((current[:-1] + current[1:]) / (X[:-1] + X[1:])) / dim
        difference = np.minimum(2 * cu, 2 * G * dim * strain)
        weights = (dim - 1) * difference * volume / (dim * (current[:-1] + current[1:]))
        force = np.r_[weights, 0.0] + np.r_[0.0, weights]
        force[-1] += p0
        p = spsolve(grad[:, 1:].T, force[1:])
        R = force - grad.T @ p
        err = np.max(abs(R[1:])) / max(np.max(abs(force)), cu)
        require(
            volume_error <= 1e-10 and err <= 1e-9, "Mixed equilibrium or volume error"
        )
        history.append(
            dict(
                radius=x[0] * stretch,
                pressure=R[0],
                residual=err,
                volumeResidual=volume_error,
                plastic=int(np.sum(difference >= 2 * cu)),
            )
        )
    if plateau:
        require(
            factor >= 2
            and abs(history[-1]["pressure"] - history[-2]["pressure"])
            <= 0.001 * history[-1]["pressure"],
            "Cavity reaction still changing",
        )
    return dict(
        history=history,
        currentRadius=((dim * current) ** (1 / dim)).tolist(),
        pressure=p.tolist(),
        deviator=difference.tolist(),
    )
