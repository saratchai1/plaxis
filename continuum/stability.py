"""Dry plane-strain c-phi reduction. Compression-positive stress, x right, y up."""

import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import splu
from datetime import datetime, timezone
import hashlib
import json
from general.mesh import keys, number, require, array
from . import assemble


def mesh(n, extension, height, run, crest):
    """Regular rectangular grid ending in triangular cells at the face, T6 elevation."""
    nodes = []
    triangles = []
    index = {}

    def node(i, j):
        key = i, j
        if key not in index:
            index[key] = len(nodes)
            nodes.append(
                [
                    run * i / n if i <= n else run + crest * (i - n) / extension,
                    height * j / n,
                ]
            )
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


def count(value, low, high):
    require(type(value) is int and low <= value <= high, "Count out of range")
    return value


def slope(m):
    keys(m, "units analysis geometry material search")
    geo = m["geometry"]
    mat = m["material"]
    settings = m["search"]
    keys(geo, "height run crest divisions crestDivisions")
    keys(mat, "unitWeight E nu c phi psi")
    keys(settings, "step resolution maximum iterations gravitySteps")
    height, run, crest = [number(geo[k], True) for k in ("height", "run", "crest")]
    n = count(geo["divisions"], 3, 30)
    extension = count(geo["crestDivisions"], 1, 80)
    require(n * n + 2 * n * extension <= 3000, "Slope mesh too large")
    E = number(mat["E"], True)
    nu = number(mat["nu"])
    c = number(mat["c"], True)
    phi = number(mat["phi"])
    require(
        0 <= phi < 90 and number(mat["psi"]) == 0 and -1 < nu < 0.5,
        "Check nu, phi and zero dilatancy",
    )
    step = number(settings["step"], True)
    resolution = number(settings["resolution"], True)
    maximum = number(settings["maximum"], True)
    require(
        0.0001 <= resolution < step <= 1
        and 1 < maximum <= 10
        and (maximum - 1) / step <= 100,
        "Search budget",
    )
    iterations = count(settings["iterations"], 5, 100)
    gravity = count(settings["gravitySteps"], 1, 20)
    nodes, cells = mesh(n, extension, height, run, crest)
    B, w, F, free = system(nodes, cells, number(mat["unitWeight"], True))
    C = stiffness(E, nu)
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
            c / factor,
            np.arctan(np.tan(np.radians(phi)) / factor),
            iterations,
        )
        history.append(dict(factor=factor, gravity=weight, **info))
        return state

    for g in np.arange(1, gravity + 1) / gravity:
        old = trial(1.0, g)
        if old is None:
            raise ArithmeticError("Gravity initialization failed: " + str(history[-1]))
    low = 1.0
    high = None
    while low < maximum:
        if high and high - low <= resolution:
            break
        factor = (low + high) / 2 if high else min(low + step, maximum)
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
    if rates[0] <= 0 or rates[-1] < 10 * rates[0] or not np.isfinite(rates).all():
        raise ArithmeticError("Insufficient displacement evidence of strength loss")
    u = np.zeros_like(F)
    u[free] = old[0]
    reaction = B.T @ (w[:, None] * old[1][:, :3]).ravel() - F
    err = np.linalg.norm(reaction[free]) / np.linalg.norm(F[free])
    balance = (reaction * (~free) + F).reshape(-1, 2).sum(axis=0)
    if not err < 1e-6 or not np.linalg.norm(balance) < 1e-6 * abs(F.sum()):
        raise ArithmeticError("Final slope equilibrium check failed")
    strain = (B @ u).reshape(-1, 3)
    # Principal shear measure does not require an assumed out-of-plane plastic strain.
    shear = np.hypot(
        strain[:, 0] - strain[:, 1] - (old[1][:, 0] - old[1][:, 1]) / (2 * C[2, 2]),
        strain[:, 2] - old[1][:, 2] / C[2, 2],
    )
    require(shear.max() > 1e-4, "Insufficient plastic deformation")
    return dict(
        mesh=dict(nodes=nodes.tolist(), elements=cells.tolist(), type="T6"),
        u=u.reshape(-1, 2).tolist(),
        stressAtGaussPoints=old[1].tolist(),
        plasticShear=shear.tolist(),
        relativeResidual=float(err),
        history=history,
        bracket=[low, high],
        lastEquilibratedFactor=low,
        verticalReaction=float(reaction[~free & (np.arange(len(F)) % 2 == 1)].sum()),
        weight=float(-F.sum()),
        forceImbalance=balance.tolist(),
        incrementalFlexibilityRatio=rates[-1] / rates[0],
        peakPlasticShear=float(shear.max()),
        maxAbsDisplacement=float(abs(u).max()),
    )


def solve(model):
    require(
        model["units"] == "SI" and model["analysis"] in ("slope", "rayleigh"),
        "Expected SI slope or Rayleigh",
    )
    raw = json.dumps(
        model, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()
    with np.errstate(invalid="raise", over="raise", divide="raise"):
        result = slope(model) if model["analysis"] == "slope" else rayleigh(model)
    result.update(
        model=json.loads(raw),
        sha256=hashlib.sha256(raw).hexdigest(),
        calculatedAt=datetime.now(timezone.utc).isoformat(),
        engine="GeoFlow SI 6.0.0-rc.1",
        converged=True,
    )
    json.dumps(result, allow_nan=False)
    return result


def operators(n, h):
    """One-dimensional matrices of N_i N_j, N'_i N'_j and N'_i N_j."""
    m = np.full(n, h / 6)
    k = np.full(n, 1 / h)
    b = np.full(n, 0.5)
    boundary = np.zeros(n + 1)
    boundary[0], boundary[-1] = -0.5, 0.5
    return (
        assemble(2 * m, m),
        assemble(k, -k),
        sp.diags([b, boundary, -b], [-1, 0, 1], format="csc"),
    )


def wave_matrix(nx, nz, dx, dz, rho, speed, nu):
    Mx, Kx, Dx = operators(nx, dx)
    Mz, Kz, Dz = operators(nz, dz)
    G = rho * speed**2
    lam = 2 * nu * G / (1 - 2 * nu)
    X = sp.kron(Kx, Mz, format="csr")
    Z = sp.kron(Mx, Kz, format="csr")
    A = sp.kron(Dx, Dz.T, format="csr")
    cross = lam * A + G * A.T
    K = sp.bmat(
        [[(lam + 2 * G) * X + G * Z, cross], [cross.T, (lam + 2 * G) * Z + G * X]],
        format="csr",
    )
    K.eliminate_zeros()
    mass = np.kron(Mx @ np.ones(nx + 1), Mz @ np.ones(nz + 1)) * rho
    return K, np.tile(mass, 2)


def rayleigh(m):
    keys(m, "analysis units geometry material pulse receivers duration steps")
    g = m["geometry"]
    mat = m["material"]
    pulse = m["pulse"]
    keys(g, "width depth nx nz")
    keys(mat, "rho Vs nu")
    keys(pulse, "frequency delay amplitude")
    width = number(g["width"], True)
    depth = number(g["depth"], True)
    nx = count(g["nx"], 4, 2000)
    nz = count(g["nz"], 4, 2000)
    steps = count(m["steps"], 20, 10000)
    require(nx * nz <= 80000 and nx * nz * steps <= 60000000, "Wave size budget")
    dx = width / nx
    dz = depth / nz
    speed = number(mat["Vs"], True)
    rho = number(mat["rho"], True)
    nu = number(mat["nu"])
    require(-1 < nu < 0.5, "Invalid Poisson ratio")
    cp = speed * np.sqrt(2 * (1 - nu) / (1 - 2 * nu))
    T = number(m["duration"], True)
    dt = T / steps
    require(
        cp * dt * np.hypot(1 / dx, 1 / dz) <= 0.95, "Explicit stability limit exceeded"
    )
    f = number(pulse["frequency"], True)
    delay = number(pulse["delay"], True)
    amplitude = number(pulse["amplitude"], True)
    require(
        delay < T and min(dx, dz) > 0 and speed / (f * max(dx, dz)) >= 10,
        "Pulse or wavelength under-resolved",
    )
    x = array(m["receivers"], (2,))
    require(0 < x[0] < x[1] < width, "Receiver locations")
    require(
        cp * T < min(2 * width - x[1], 2 * depth),
        "P reflection could arrive in analysis window",
    )
    ids = np.rint(x / dx).astype(int)
    require(
        np.allclose(ids * dx, x, rtol=1e-10, atol=1e-10),
        "Receivers must coincide with nodes",
    )
    K, mass = wave_matrix(nx, nz, dx, dz, rho, speed, nu)
    load = len(mass) // 2
    receivers = load + (nz + 1) * ids
    u = np.zeros_like(mass)
    previous = u.copy()
    time = dt * np.arange(steps + 1)
    phase = (np.pi * f * (time - delay)) ** 2
    signal = amplitude * (1 - 2 * phase) * np.exp(-phase)
    history = np.zeros((len(time), 2))
    peak = 0.0
    gain = dt**2 / mass
    for j, p in enumerate(signal[:-1]):
        force = -(K @ u)
        force[: nz + 1] = 0
        force[load] += p
        if j == 0:
            # Zero initial velocity in the central difference recurrence.
            previous = 0.5 * gain * force
        current = 2 * u - previous + force * gain
        if j % 25 == 0 or j == steps - 1:
            imbalance = (current - 2 * u + previous) / gain - force
            err = float(np.max(abs(imbalance)) / max(amplitude, np.max(abs(force))))
            require(err < 1e-6, "Dynamic imbalance")
            peak = max(peak, err)
        previous, u = u, current
        history[j + 1] = u[receivers]
    arrival = []
    for trace in history.T:
        j = int(np.argmax(trace))
        require(
            0 < j < steps and trace[j] > 0, "No resolved positive displacement pulse"
        )
        left, mid, right = trace[j - 1 : j + 2]
        fraction = 0.5 * (left - right) / (left - 2 * mid + right)
        arrival.append(float((j + fraction) * dt))
    require(delay < arrival[0] < arrival[1] < T, "Invalid arrival times")
    velocity = float((x[1] - x[0]) / (arrival[1] - arrival[0]))
    require(0.5 * speed < velocity < speed, "Lag inconsistent with Rayleigh mode")
    return dict(
        mesh=dict(type="Q4", elements=nx * nz, dofs=len(mass), dx=dx, dz=dz),
        dt=dt,
        surfaceDisplacement=history.tolist(),
        arrival=arrival,
        velocity=velocity,
        relativeResidual=peak,
    )
