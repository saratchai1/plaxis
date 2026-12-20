"""Symmetry-reduced small-strain and finite-strain geotechnical FE tests.
Compression positive for stresses and strains. kN, m, kPa.
"""

import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import spsolve
from scipy.optimize import root

from core import check, model, capture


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
    main = y[:, 0] > 0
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


def radial(task, level, trace):
    """Radial weak form integrated per radian or steradian."""
    sphere = task == "thick-sphere-tresca"
    tunnel = task.startswith("tunnel-")
    dim = 3 if sphere else 2
    a = 3.0 if tunnel else 1.0
    b = a * (60 * level if tunnel else 2.0)
    n = (600 if tunnel else 240) * level
    if task == "tunnel-mohr-coulomb":
        E, nu, c, phi, p0 = 200000.0, 0.3, 150.0, 25.0, 2000.0
    elif tunnel:
        E, nu, c, phi, p0 = 2 * 6000 * 1.49, 0.49, 60.0, 0.0, 250.0
    else:
        E, nu, c, phi, p0 = 15000.0, 0.49, 50.0, 0.0, 0.0
    G = E / (2 + 2 * nu)
    C = 2 * G * (np.eye(3) + nu / (1 - 2 * nu))
    x = np.geomspace(a, b, n + 1)
    B, w = radial_mesh(x, dim)
    W = B.T @ sp.diags(np.tile(w, 3))
    fixed = 0 if tunnel else 1
    u = np.zeros(n + 1)
    history = []
    initial = None

    def fields(u):
        trial = (B @ u).reshape(3, n).T @ C + p0
        return radial_return(trial, C, -1 if tunnel else 1, phi, c, sphere)

    def residual(u, load):
        stress, D, zone, dg = fields(u)
        R = W @ (stress - p0).T.ravel()
        R[0] -= load * a ** (dim - 1)
        return R, D, zone

    for step in range(1, 33):
        # Positive u is contraction. Pressure unloading for tunnels,
        # inward reaction recovered from prescribed outward wall motion for shells.
        if tunnel:
            load = (p0 - 100) * step / 32
        else:
            load = 0.0
            u[0] = -1e-5 * 1.6 ** (step - 1)
        scale = a ** (dim - 1) * max(c, load)
        for it in range(60):
            R, D, zone = residual(u, load)
            err = np.linalg.norm(R[fixed:], np.inf) / scale
            if err < 2e-8:
                break
            tangent = sp.bmat(
                [[sp.diags(D[:, i, j]) for j in range(3)] for i in range(3)],
                format="csr",
            )
            K = (W @ tangent @ B).tocsc()
            du = spsolve(K[fixed:, fixed:], -R[fixed:])
            trial = u.copy()
            for damping in 0.5 ** np.arange(12):
                trial[fixed:] = u[fixed:] + damping * du
                trial_err = (
                    np.linalg.norm(residual(trial, load)[0][fixed:], np.inf) / scale
                )
                if trial_err < err:
                    u = trial
                    break
            else:
                raise ArithmeticError("Radial line search stalled")
        else:
            raise ArithmeticError("Radial iteration limit")
        stress, _, zone, dg = fields(u)
        if dg.min() < -1e-9:
            raise ArithmeticError("Inadmissible negative plastic multiplier")
        # Check all principal pairs, including faces inactive in this load path.
        k = np.sin(np.radians(phi))
        excess = (
            (1 - k) * stress.max(axis=1)
            - (1 + k) * stress.min(axis=1)
            - 2 * c * np.cos(np.radians(phi))
        )
        if excess.max() > 1e-5:
            raise ArithmeticError("Unresolved principal stress face")
        p = p0 - load - R[0] / a ** (dim - 1)
        history.append(
            dict(
                pressure=p,
                contraction=u[0],
                active=int(sum(zone > 0)),
                iterations=it,
                residual=err,
            )
        )
        if not tunnel:
            if step == 1:
                if zone.any():
                    raise ArithmeticError("First probe already plastic")
                # Scale the computed elastic stress to first activation at a Gauss point.
                initial = p * 2 * c / np.max(np.ptp(stress, axis=1))
            if zone.all():
                break
    capture("radial_coordinates_m", x)
    capture("radial_contraction_m", u)
    capture("radial_stresses_kPa", stress)
    capture("radial_multipliers", dg)
    model(
        trace,
        n,
        "Linear radial displacement, centroid quadrature, zero dilatancy, "
        "monotonic principal-face return with corner correction. Outer traction fixed. "
        "Plastic front taken at the outer edge of the last yielded cell. "
        "Collapse requires all stations plastic.",
        dofs=n + 1,
        dimension=dim,
        radii=[a, b],
        E=E,
        nu=nu,
        cohesion=c,
        phi=phi,
        initialPressure=p0,
        history=history,
        relativeResidual=max(row["residual"] for row in history),
    )
    if tunnel:
        if not zone.any() or np.any(np.diff((zone > 0).astype(int)) > 0):
            raise ArithmeticError("No connected plastic front")
        return [x[np.flatnonzero(zone)[-1] + 1], u[0] * 1000]
    if not zone.all():
        raise ArithmeticError("Shell did not reach collapse")
    return [p] if sphere else [initial, p]


def expansion(dim, level, trace):
    """Incompressible radial P1/P0 finite-strain mesh in a volume coordinate."""
    n = 1200 * level
    a = 0.05
    r0 = np.geomspace(a, a * 3000 * level, n + 1)
    X = r0**dim / dim
    volume = np.diff(X)
    # Linear displacement of r^dim/dim. Volume conservation is elementwise,
    # pressure is an independent Lagrange multiplier on each reference shell.
    grad = sp.diags([-np.ones(n), np.ones(n)], [0, 1], shape=(n, n + 1), format="csc")
    # Newton increments of the volume constraint are exact in this coordinate.
    lift = spsolve(grad[:, 1:], -grad[:, 0].toarray().ravel())
    pressure0, G, cu = 200.0, 5000.0, 50.0
    history = []
    for scale in np.geomspace(1.0, 32.0, 41):
        change = ((a * scale) ** dim - a**dim) / dim
        v = change * np.r_[1.0, lift]
        volume_err = check(grad @ v, volume)
        current = X + v
        # Reference-cell centroid, logarithmic hoop stretch and isochoric radial strain.
        strain = np.log((current[:-1] + current[1:]) / (X[:-1] + X[1:])) / dim
        difference = np.minimum(2 * cu, 2 * G * dim * strain)
        # Virtual work of the hoop stress difference, conjugate to v.
        weights = (dim - 1) * difference * volume / (dim * (current[:-1] + current[1:]))
        force = np.r_[weights, 0.0] + np.r_[0.0, weights]
        force[-1] += pressure0
        p = spsolve(grad[:, 1:].T, force[1:])
        R = force - grad.T @ p
        error = check(R[1:], force)
        history.append(
            dict(
                radius=a * scale,
                pressure=R[0],
                relativeResidual=error,
                volumeResidual=volume_err,
                plastic=int(sum(difference >= 2 * cu)),
            )
        )
    if (
        abs(history[-1]["pressure"] - history[-2]["pressure"])
        > 0.001 * history[-1]["pressure"]
    ):
        raise ArithmeticError("Cavity pressure still evolving")
    capture("initial_radius_m", r0)
    capture("current_radius_m", (dim * current) ** (1 / dim))
    capture("radial_pressure_kPa", p)
    capture("deviator_kPa", difference)
    model(
        trace,
        n,
        "Mixed linear radial volume coordinate, constant element pressure. "
        "Finite deformation incompressible Tresca, monotone Hencky stretch return. "
        "Limit is final converged wall reaction after plateau check.",
        dimension=dim,
        dofs=2 * n + 1,
        initialRadii=[a, r0[-1]],
        G=G,
        cu=cu,
        initialPressure=pressure0,
        relativeResidual=max(s["relativeResidual"] for s in history),
        history=history,
    )
    return [history[-1]["pressure"]]


def analyse(task, level, trace):
    if task in (
        "thick-cylinder-tresca",
        "thick-sphere-tresca",
        "tunnel-mohr-coulomb",
        "tunnel-undrained-tresca",
    ):
        return radial(task, level, trace)
    if task in ("cylindrical-cavity-expansion", "spherical-cavity-expansion"):
        return expansion(2 if task.startswith("cyl") else 3, level, trace)
    if task in (
        "triaxial-mcc-drained",
        "triaxial-mcc-undrained",
        "triaxial-mohr-coulomb",
        "oedometer-soft-soil",
    ):
        return element_test(task, level, trace)
    return None


def sample_element(H, radius):
    """Linear axisymmetric Q4, DOFs top shortening and radial contraction.

    Symmetry, smooth platens and homogeneous strain tie nodal displacements.
    Order of compression components z, r, theta. Integrate all virtual work.
    """
    gp = np.array([-1, 1]) / np.sqrt(3)
    nodal = np.array([[0, 0], [radius, 0], [radius, H], [0, H]])
    z, rad = nodal[:, 1] / H, nodal[:, 0] / radius
    residual = np.zeros((2, 3))
    strains = []
    for x in gp:
        for y in gp:
            X, Y = 2 * rad - 1, 2 * z - 1
            N = (1 + x * X) * (1 + y * Y) / 4
            D = np.stack([X * (1 + y * Y), Y * (1 + x * X)]) / 4
            J = D @ nodal
            dN = np.linalg.solve(J, D)
            r = N @ nodal[:, 0]
            B = np.array([[dN[1] @ z, 0], [0, dN[0] @ rad], [0, (N @ rad) / r]])
            residual += 2 * np.pi * r * np.linalg.det(J) * B.T
            strains.append(B)
    if not np.allclose(strains, strains[0], rtol=1e-12):
        raise ArithmeticError("Homogeneous strain constraint violated")
    return strains[0], residual, np.array([np.pi * radius**2, 2 * np.pi * radius * H])


def mc_sample(level, trace):
    H, R = 0.1, 0.025
    B, A, area = sample_element(H, R)
    E, nu, c, phi, cell = 20000.0, 0.3, 10.0, 30.0, 100.0
    C = E / (1 + nu) * (np.eye(3) + nu / (1 - 2 * nu))
    k = np.sin(np.radians(phi))
    n = np.array([1 - k, -1 - k, 0.0])
    flow = np.array([1.0, -0.5, -0.5])
    stress = np.ones(3) * cell
    history = []
    shear = 0.0
    for i in range(1, 41 * level):
        da = 0.001 * H / level
        trial = stress + C @ B[:, 0] * da
        dr = (cell * area[1] - A[1] @ trial) / (A[1] @ C @ B[:, 1])
        pred = trial + C @ B[:, 1] * dr
        yield_error = n @ pred - 2 * c * np.cos(np.radians(phi))
        if yield_error > 0:
            tangent = C @ np.stack([B[:, 1], -flow], axis=1)
            rhs = [
                cell * area[1] - A[1] @ trial,
                2 * c * np.cos(np.radians(phi)) - n @ trial,
            ]
            dr, dg = np.linalg.solve(np.stack([A[1], n]) @ tangent, rhs)
            if dg < 0:
                raise ArithmeticError("Negative plastic flow")
            shear += dg
            stress = trial + tangent @ [dr, dg]
        else:
            stress = pred
        Rf = A @ stress / area
        err = check(Rf[1] - cell, cell, 1e-9)
        history.append(
            dict(axialStrain=i * da / H, q=Rf[0] - Rf[1], plastic=shear, residual=err)
        )
        if shear > 0.001:
            if abs(n @ stress - 2 * c * np.cos(np.radians(phi))) > 1e-7:
                raise ArithmeticError("MC consistency failure")
            break
    else:
        raise ArithmeticError("MC failure not reached")
    capture("principal_stress_kPa", stress)
    model(
        trace,
        1,
        "Homogeneous axisymmetric Q4, smooth ends. Axial displacement "
        "increments and radial traction equilibrium. Active-set triaxial return, "
        "zero dilatancy. Failure from plateau of computed boundary reactions.",
        dofs=8,
        independentDOFs=2,
        history=history,
        E=E,
        nu=nu,
        c=c,
        phi=phi,
        cellPressure=cell,
        height=H,
        radius=R,
        relativeResidual=max(s["residual"] for s in history),
    )
    return [history[-1]["q"]]


def element_test(task, level, trace):
    if task == "triaxial-mohr-coulomb":
        return mc_sample(level, trace)
    oed = task == "oedometer-soft-soil"
    sealed = task == "triaxial-mcc-undrained"
    H, R = (0.02, 0.025) if oed else (0.1, 0.025)
    B, A, area = sample_element(H, R)
    lam, kap, M, nu = 0.1, 0.02, 1.2 if oed else 1.0, 0.15 if oed else 0.2
    cell = 200.0
    p = pc = 1.0 if oed else cell
    q = ev = ea = 0.0
    history = []
    err = 0.0
    compression = 0.0
    for i in range(1, 1001 * level):
        # Prepare a normally consolidated K0 specimen before zeroing the gauge.
        # Logarithmic load steps start on an isotropic yield surface at 1 kPa.
        if oed:
            start = 100 * level
            vertical = (
                (100 ** (i / start))
                if i <= start
                else 100 * 2 ** ((i - start) / (20 * level))
            )
        else:
            vertical = None

        def evaluate(y):
            # Scale by previous mean pressure. Positive p and pc by log parameterization.
            P, Q, Pc = np.exp(y[0]) * p, y[1] * p, np.exp(y[2]) * p
            dg = y[3] / p
            u = y[5] * p if sealed else 0.0
            du = [H * y[4], 0.0] if oed else [H * 0.002 / level, R * y[4]]
            eps = B @ du
            vol = sum(eps)
            dev = 2 * (eps[0] - eps[1]) / 3
            plastic = dg * M * M * (2 * P - Pc)
            G = 3 * P * (1 - 2 * nu) / (2 * (1 + nu) * kap)
            stress = np.array([P + 2 * Q / 3, P - Q / 3, P - Q / 3])
            force = A @ (stress + u)
            residual = [
                (vol - kap * np.log(P / p) - plastic) / kap,
                (dev - (Q - q) / (3 * G) - 2 * Q * dg) / kap,
                np.log(Pc / pc) - plastic / (lam - kap),
                (Q**2 + M**2 * P * (P - Pc)) / p**2,
                (
                    (force[0] / area[0] - vertical)
                    if oed
                    else (force[1] / area[1] - cell)
                )
                / p,
            ]
            if sealed:
                residual.append(vol / kap)
            return residual, (P, Q, Pc, dg, u, vol, eps[0], force / area)

        y0 = [0, q / p, np.log(pc / p), 0.0, 0.0]
        if sealed:
            y0.append((cell - p + q / 3) / p)
        result = root(lambda trial: evaluate(trial)[0], y0, tol=1e-10)
        residual, state = evaluate(result.x)
        err = max(err, check(np.array(residual), 1.0, 1e-8))
        p, q, pc, dg, u, dvol, daxial, traction = state
        if dg < -1e-12 or p <= 0 or pc <= 0:
            raise ArithmeticError("Invalid Cam-Clay update")
        ea += daxial
        ev += dvol
        if oed and i > start:
            compression += daxial * H
        if i % 5 == 0 or i == 1:
            history.append(
                dict(
                    step=i,
                    p=p,
                    q=q,
                    pc=pc,
                    u=u,
                    volumetricStrain=ev,
                    axialStrain=ea,
                    vertical=traction[0],
                    radial=traction[1],
                )
            )
        if oed:
            if i == start:
                k0 = traction[1] / traction[0]
            if i == start + 20 * level:
                break
        elif abs(q / p - M) < 1e-5:
            break
    else:
        raise ArithmeticError("Cam-Clay target not reached")
    capture("axial_radial_traction_kPa", traction)
    capture("ev_ea_p_q_pc_pw", [ev, ea, p, q, pc, u])
    model(
        trace,
        1,
        "Axisymmetric Q4 tied homogeneous specimen, smooth platens. "
        "Associated modified Cam-Clay, implicit return solved with traction "
        "equilibrium. Small-strain compression positive. Undrained uses a constant "
        "pressure multiplier. Oedometer preconditioned under zero lateral strain.",
        dofs=8 + int(sealed),
        independentDOFs=2 + int(sealed),
        relativeResidual=err,
        history=history,
        steps=i,
        height=H,
        radius=R,
        lambdaStar=lam,
        kappaStar=kap,
        criticalSlope=M,
        nu=nu,
        final=dict(
            p=p,
            q=q,
            pc=pc,
            u=u,
            volumetricStrain=ev,
            axialStrain=ea,
            vertical=traction[0],
            radial=traction[1],
        ),
    )
    if oed:
        trace.update(initialK0=k0)
        return [compression * 1000]
    return [traction[0] - traction[1], u if sealed else ev]
