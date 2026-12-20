"""Exploratory Tier C finite element reductions. Local axes depth positive down.
Lengths m, stresses kPa, time days, permeability m/day throughout.
"""

import json
import re

import numpy as np
from scipy.sparse import diags
from scipy.sparse.linalg import splu
from core import assemble, check, line, model, solve, fields, capture


def profile(p, z):
    bottoms = np.cumsum(p["boreholes"][0]["thicknesses"])
    materials = [p["materials"][i] for i in p["layer_materials_top_down"]]
    layers = [materials[i] for i in np.searchsorted(bottoms, z)]
    h = -p["initial_state"]["head"]
    stress = np.zeros_like(z)
    for top, base, m in zip(np.r_[0, bottoms], bottoms, materials):
        total = np.clip(z - top, 0, base - top)
        dry = np.minimum(total, max(h - top, 0))
        stress += dry * m["gamma_unsat"] + (total - dry) * m["gamma_sat"]
    if "pore_pressure_profile_z_kPa" in p:
        elevations, water = np.array(p["pore_pressure_profile_z_kPa"]).T
        pressure = np.interp(z, -elevations, water)
    else:
        pressure = 9.81 * np.maximum(z - h, 0)
    return layers, stress - pressure, pressure


def excavation(p, level, trace):
    wall = next(v for v in p["plates"] if v["name"] == "Wall long side")
    slabs = {v["name"]: v for v in p["plates"] if v["axis"] == "z"}
    digs = {v["name"]: -v["min"][2] for v in p["volumes"]}
    points = [0, -wall["lo"][1], *(-v["at"] for v in slabs.values())]
    x = np.unique(np.r_[points, np.arange(0, -wall["lo"][1], 0.25 / level)])
    h = np.diff(x)
    n = len(h)
    # Hermite Euler-Bernoulli wall. Lump the soil spring and pressure
    # contributions to its transverse DOFs, with tributary half spans.
    EI = wall["e"] * wall["d"] ** 3 / (12 * (1 - wall["nu"] ** 2))
    local = np.array(
        [
            EI
            / L**3
            * np.array(
                [
                    [12, 6 * L, -12, 6 * L],
                    [6 * L, 4 * L * L, -6 * L, 2 * L * L],
                    [-12, -6 * L, 12, -6 * L],
                    [6 * L, 2 * L * L, -6 * L, 4 * L * L],
                ]
            )
            for L in h
        ]
    )
    K = assemble(2 * np.arange(n)[:, None] + np.arange(4), local)
    layers, eff, water = profile(p, x)
    laws = [v["hardening_soil"] for v in layers]
    k0 = np.array([law["k0_nc"] for law in laws])
    eur = np.array(
        [
            law["eur_ref"] * (max(10, s) / law["p_ref"]) ** law["m"]
            for s, law in zip(eff * k0, laws)
        ]
    )
    # Elastic transfer length from k=E/L and L=(4EI/k)^(1/4).
    soil = eur / (4 * EI / eur) ** (1 / 3)
    weights = (np.r_[0, h] + np.r_[h, 0]) / 2
    # Two-sided spring reactions cannot pass the drained active/passive
    # envelopes. Water is applied separately, with no tension in the soil.
    phi = np.array([v["phi"] for v in layers])
    c = np.array([v["c"] for v in layers])
    ka = np.tan(np.deg2rad(45 - phi / 2)) ** 2

    def bounds(s):
        return np.maximum(0, ka * s - 2 * c * np.sqrt(ka)), s / ka + 2 * c / np.sqrt(ka)

    outside_min, outside_max = bounds(eff)
    nu = np.array([v["nu_ur"] for v in laws])
    e50 = np.array(
        [
            law["e50_ref"] * (max(10, s) / law["p_ref"]) ** law["m"]
            for s, law in zip(eff * k0, laws)
        ]
    )
    inside_spring = e50 / (4 * EI / e50) ** (1 / 3)
    displacement = np.zeros(2 * (n + 1))
    springs, preload = np.zeros_like(displacement), np.zeros_like(displacement)
    history = []
    for stage in p["stages"]:
        cuts = []
        for change in stage["changes"]:
            name = change.split("'")[1]
            if name in digs:
                cuts.append(digs[name])
            if name in slabs:
                slab = slabs[name]
                j = 2 * int(np.argmin(abs(x + slab["at"])))
                springs[j] = slab["e"] * slab["d"] / wall["at"]
                preload[j] = springs[j] * displacement[j]
        if cuts:
            cut = max(cuts)
            exposed = np.clip((cut - x) / weights + 0.5, 0, 1)
            # At the pit face, cap the outside pore pressure profile by the
            # hydrostatic pressure under the current drained formation level.
            pit_water = np.minimum(water, np.maximum(0, x - cut) * 9.81)
            pit_vertical = np.maximum(
                0, eff + water - np.interp(cut, x, eff + water) - pit_water
            )
            pit_min, pit_max = bounds(pit_vertical)
            pit_initial = np.clip(
                k0 * eff - nu / (1 - nu) * (eff - pit_vertical), pit_min, pit_max
            )

            def tangent(u):
                outside = k0 * eff - soil * u[::2]
                inside = pit_initial + inside_spring * u[::2]
                pressure = (
                    water
                    + np.clip(outside, outside_min, outside_max)
                    - (1 - exposed) * (pit_water + np.clip(inside, pit_min, pit_max))
                )
                derivative = soil * (
                    (outside > outside_min) & (outside < outside_max)
                ) + (1 - exposed) * inside_spring * (
                    (inside > pit_min) & (inside < pit_max)
                )
                force = preload.copy()
                k = springs.copy()
                force[::2] += weights * pressure
                k[::2] += weights * derivative
                return force - springs * u - K @ u, k, force

            for iteration in range(40):
                r, k, force = tangent(displacement)
                if np.linalg.norm(r, np.inf) <= 1e-7 * max(1, np.max(np.abs(force))):
                    break
                correction = solve(K + diags(k), r, trace)
                for reduction in range(14):
                    trial = displacement + correction * 2 ** (-reduction)
                    if np.linalg.norm(tangent(trial)[0]) < np.linalg.norm(r):
                        displacement = trial
                        break
                else:
                    raise ArithmeticError("Wall active set stalled")
            else:
                raise ArithmeticError("Wall did not equilibrate")
            trace["relativeResidual"] = check(r, force)
            capture("wall_m", x)
            capture("last_primary", displacement)
            capture("last_reaction", r)
            history.append(
                [cut, float(displacement[::2].max()), trace["relativeResidual"]]
            )
    model(
        trace,
        n,
        "IN4 long wall, free ends. Staged Hermite beam with bilateral Winkler soil "
        "Eur and E50 springs, Rankine caps, drained pit and unloading below toe. Apply K0 effective "
        "pressure plus supplied water. Activate slab axial springs stress-free at cast position. "
        "Excludes HS plasticity, columns, corner and slip effects.",
        historyCut_m_maxDeflection_m_residual=history,
        relativeResidual=max(v[2] for v in history),
    )
    i = int(np.argmax(displacement[::2]))
    return displacement[2 * i] * 1000, x[i]


def vacuum(p, level, trace):
    drain = p["drains"][0]
    base = sum(p["boreholes"][0]["thicknesses"])
    x = np.linspace(0, base, round(base * 4 * level) + 1)
    h = np.diff(x)
    z = x[:-1] + h / 2
    layers, initial, _ = profile(p, z)

    def prop(key):
        return np.array([m["soft_soil"][key] for m in layers])

    precon = initial * prop("ocr") + prop("pop")
    lam, kap = prop("lambda_s"), prop("kappa_s")
    kh, kv = (np.array([m[key] for m in layers]) for key in ("k_h", "k_v"))
    # Hansbo equivalent radial leakage to each drain. Flow resistance
    # includes smear and depth-dependent well resistance (one-end outlet).
    D = np.sqrt(2 * np.sqrt(3) / np.pi) * drain["spacing"]
    L, s = -drain["bottom"], drain["smear_ratio"]
    F = np.log(D / drain["dw"]) - 0.75 + (drain["kh_ks"] - 1) * np.log(s)
    F += np.pi * z * (2 * L - z) * kh / drain["qw"]
    leakage = np.where(z < L, 8 * kh / (9.81 * D * D * F), 0)
    K, R = line(x, kv / 9.81, leakage)
    shape = np.arange(len(z))[:, None] + np.arange(2)
    excess = np.zeros_like(x)
    q = day = residual = suction = 0.0
    history = []
    volumes = {v["name"]: v for v in p["volumes"]}
    count = 0
    for stage in p["stages"]:
        for change in stage["changes"]:
            if "soil volume" in change:
                v = volumes[change.split("'")[1]]
                dq = (v["max"][2] - v["min"][2]) * p["materials"][v["material"]][
                    "gamma_unsat"
                ]
                q += dq
                excess += dq
            match = re.search(r"vacuum ([.0-9]+) kPa", change)
            if match:
                suction = float(match[1])
        if not stage["time_days"]:
            continue
        steps = int(np.ceil(stage["time_days"] * level))
        dt = stage["time_days"] / steps
        for _ in range(steps):
            # Backward Euler with compressibility evaluated at start of step.
            sigma = initial + q - (excess[1:] + excess[:-1]) / 2
            if sigma.min() <= 0:
                raise ArithmeticError("Noncompressive column")
            mv = np.where(sigma < precon, kap, lam) / sigma
            M = assemble(
                shape, (h * mv / 6)[:, None, None] * np.array([[2, 1], [1, 2]])
            )
            rhs = M @ excess - dt * suction * (R @ np.ones_like(x))
            excess = solve(M + dt * (K + R), rhs, trace, [0], -suction)
            residual = max(residual, trace["relativeResidual"])
            day += dt
            count += 1
        sigma = initial + q - (excess[1:] + excess[:-1]) / 2
        strain = kap * np.log(np.minimum(sigma, precon) / initial) + lam * np.maximum(
            0, np.log(sigma / precon)
        )
        settlement = [np.dot(strain[z >= d], h[z >= d]) for d in (0, 3, 6)]
        history.append([day, q, suction, *settlement])
    if not np.isclose(day, 145):
        raise ValueError("Missing SBIA stages")
    model(
        trace,
        len(z),
        "Centreline linear pressure FEM, small strain vertical consolidation "
        "with constrained logarithmic compression (kappa*, lambda*, POP), Hansbo equivalent "
        "PVD leakage including smear and well resistance, dw taken as diameter. Stage fill "
        "as undrained uniform pressure, stage vacuum at top/drains, sealed base. Backward "
        "Euler, lagged tangent. No creep, unloading memory or lateral strain.",
        steps=count,
        relativeResidual=residual,
        historyDayLoadVacuumSettlement_m=history,
    )
    return settlement


def analyse(task, level, trace, data):
    cases = {
        "excavation-sukhumvit": excavation,
        "vacuum-pvd-sbia": vacuum,
        "embankment-muar": muar,
    }
    if task not in cases:
        return None
    p = json.loads((data / "problem.json").read_text())
    result = cases[task](p, level, trace)
    if task == "vacuum-pvd-sbia":
        # Ambiguous drain size convention. Retain the stated data key dw in the
        # submission and independently run the radius interpretation.
        p["drains"][0]["dw"] *= 2
        alternative = {}
        token = fields.set(None)
        try:
            trace["ifDwWereRadiusSettlement_m"] = vacuum(p, level, alternative)
        finally:
            fields.reset(token)
        trace["alternativeResidual"] = alternative["relativeResidual"]
    return result


def foundation(x, y, p):
    """Q4 equal order plane strain Biot. Local pressure projection for inf-sup stability."""
    nx, ny = len(x), len(y)
    nn = nx * ny
    cells = (np.arange(nx - 1) + nx * np.arange(ny - 1)[:, None]).ravel()
    ids = cells[:, None] + np.array([0, 1, nx + 1, nx])
    dx = np.tile(np.diff(x), ny - 1)
    dy = np.repeat(np.diff(y), nx - 1)
    z = np.repeat(y[:-1], nx - 1) + dy / 2
    layers, eff, _ = profile(p, z)
    soft = [m["soft_soil"] for m in layers]
    k0 = np.array([v["k0_nc"] for v in soft])
    # Drained secant stiffness to doubling of shallow effective stress.
    trial = np.maximum(eff, 10.0)
    pop = np.array([v["pop"] for v in soft])
    kap = np.array([v["kappa_s"] for v in soft])
    lam = np.array([v["lambda_s"] for v in soft])
    strain = kap * np.log1p(np.minimum(pop, trial) / eff) + lam * np.maximum(
        0, np.log((eff + trial) / (eff + pop))
    )
    # Split compression secant from recoverable shear response. In the
    # critical state elastic law G scales with p'/kappa*, not p'/lambda*.
    mean = eff * (1 + 2 * k0) / 3
    bulk = (mean / eff) * trial / strain
    nu = np.array([v["nu_ur"] for v in soft])
    G = 1.5 * (1 - 2 * nu) / (1 + nu) * mean / kap
    D = np.zeros((len(cells), 3, 3))
    D[:, 0, 0] = D[:, 1, 1] = bulk + 4 * G / 3
    D[:, 0, 1] = D[:, 1, 0] = bulk - 2 * G / 3
    D[:, 2, 2] = G
    mob = np.array([[v["k_h"], v["k_v"]] for v in layers]) / 9.81
    K = np.zeros((len(cells), 12, 12))
    H = np.zeros((len(cells), 4, 4))
    stress = np.zeros((len(cells), 3, 8))
    ex = np.array([-1, 1, 1, -1])
    ey = np.array([-1, -1, 1, 1])
    for a in [-1 / np.sqrt(3), 1 / np.sqrt(3)]:
        for b in [-1 / np.sqrt(3), 1 / np.sqrt(3)]:
            N = (1 + ex * a) * (1 + ey * b) / 4
            gx = ex * (1 + ey * b) / (2 * dx[:, None])
            gy = ey * (1 + ex * a) / (2 * dy[:, None])
            B = np.zeros((len(cells), 3, 8))
            B[:, 0, ::2] = B[:, 2, 1::2] = gx
            B[:, 1, 1::2] = B[:, 2, ::2] = gy
            stress += D @ B / 4
            w = dx * dy / 4
            K[:, :8, :8] += (B.swapaxes(1, 2) @ D @ B) * w[:, None, None]
            Q = (B[:, 0] + B[:, 1])[:, :, None] * N * w[:, None, None]
            K[:, :8, 8:] -= Q
            K[:, 8:, :8] += Q.swapaxes(1, 2)
            K[:, 8:, 8:] += np.outer(N - 0.25, N - 0.25) * (w / (2 * G))[:, None, None]
            for i, g in enumerate([gx, gy]):
                H += g[:, :, None] * g[:, None, :] * (mob[:, i] * w)[:, None, None]
    udof = (2 * ids[:, :, None] + np.arange(2)).reshape(-1, 8)
    conn = np.column_stack([udof, 2 * nn + ids])
    S = assemble(conn, K)
    # Extend Darcy block to the dimension of the monolithic matrix.
    flow = assemble(2 * nn + ids, H)
    return S, flow, stress, udof, layers, eff, k0


def arcs(x, y, layers, eff, k0):
    """Discretize potential foundation slip arcs and return the effective strengths."""
    a, b, d = np.meshgrid(
        np.arange(0.0, 15.0, 2.0), np.arange(20.0, 35.0, 2.0), np.arange(2.0, 14.0, 1.0)
    )
    c = (a + b) / 2
    R = (b - a) ** 2 / (8 * d) + d / 2
    mask = d < (b - a) / 2
    a, c, d, R = [v[mask][:, None] for v in [a, c, d, R]]
    beta = np.arcsin((c - a) / R)
    theta = beta * np.linspace(-0.995, 0.995, 200)
    nx, ny = np.sin(theta), np.cos(theta)
    sx = c + R * nx
    sy = d + R * (ny - 1)
    i = np.searchsorted(x, sx) - 1
    j = np.searchsorted(y, sy) - 1
    ix = i + j * (len(x) - 1)
    if min(i.min(), j.min()) < 0:
        raise ValueError("Slip surface left FEM domain")
    cohesion = np.array([m["c"] for m in layers])
    friction = np.tan(np.deg2rad([m["phi"] for m in layers]))

    def resistance(sigma):
        # FEM effective stress is tension-positive. K0 compression adds confinement.
        normal = (
            (eff * k0 - sigma[:, 0])[ix] * nx**2
            + (eff - sigma[:, 1])[ix] * ny**2
            - 2 * sigma[:, 2][ix] * nx * ny
        )
        tau = cohesion[ix] + np.maximum(0, normal) * friction[ix]
        return 2 * beta * R**2 * tau.mean(axis=1, keepdims=True)

    return a, c, resistance


def muar(p, level, trace):
    x = np.r_[np.arange(0, 36, 1 / level), np.linspace(36, 80, 15 * level)]
    y = np.array([0.0])
    for h in p["boreholes"][0]["thicknesses"]:
        y = np.r_[y, y[-1] + np.linspace(0, h, 1 + round(h * level))[1:]]
    nx, ny = len(x), len(y)
    nn = nx * ny
    K, H, D, ids, layers, eff, k0 = foundation(x, y, p)
    a, c, resistance = arcs(x, y, layers, eff, k0)
    free = np.ones(3 * nn, bool)
    free[2 * np.arange(0, nn, nx)] = False
    free[2 * np.arange(nx - 1, nn, nx)] = False
    free[2 * (nn - nx) : 2 * nn] = False
    drained = free.copy()
    drained[2 * nn : 2 * nn + nx] = False
    undrained_solver = splu(K[free, :][:, free].tocsc())
    durations = [s["time_days"] for s in p["stages"] if s["type"] == "consolidation"]
    if len(set(durations)) != 1 or len(durations) != len(p["volumes"]):
        raise ValueError("Unsupported Muar load schedule")
    dt = durations[0] / (4 * level)
    A = K + dt * H
    drainage_solver = splu(A[drained, :][:, drained].tocsc())
    u = np.zeros(3 * nn)
    load = np.zeros_like(u)
    driving = np.zeros_like(a)
    fill_depth = np.zeros_like(a)
    history = []
    equilibrium = balance = 0.0
    # Audit force and fluid equations separately. Fluid RHS may vanish on
    # instantaneous loading, so scale by the absolute assembled block terms.
    absK, absA = abs(K), abs(A)

    def errors(matrix, magnitude, mask):
        r = matrix @ u - rhs
        denom = magnitude @ abs(u) + abs(rhs)
        return (
            check(r[: 2 * nn][mask[: 2 * nn]], denom[: 2 * nn][mask[: 2 * nn]]),
            check(r[2 * nn :][mask[2 * nn :]], denom[2 * nn :][mask[2 * nn :]]),
        )

    last_stable = 0.0
    at_four = None
    failed = False
    for v in p["volumes"]:
        width, height = v["max"][0], v["max"][2]
        dq = (height - v["min"][2]) * p["materials"][v["material"]]["gamma_unsat"]
        # Integrate each uniform strip exactly, including the partial last span.
        length = np.clip(width - x[:-1], 0, np.diff(x))
        right = 0.5 * length**2 / np.diff(x)
        load[1 : 2 * nx : 2] += dq * (np.r_[length - right, 0] + np.r_[0, right])
        driving += dq * np.maximum(0, width - a) * (c - (a + width) / 2)
        # Cohesive shear along a vertical cut through the placed fill. No credit
        # for normal stress or friction across this idealized trailing face.
        fill = p["materials"][v["material"]]
        fill_depth += (height - v["min"][2]) * (a < width)
        # Rankine tension crack to the depth of zero active pressure.
        ka = np.tan(np.deg2rad(45 - fill["phi"] / 2)) ** 2
        crack = 2 * fill["c"] / (fill["gamma_unsat"] * np.sqrt(ka))
        vertical_cut = fill["c"] * np.maximum(0, fill_depth - crack) * (c - a)
        rhs = K @ u
        rhs[: 2 * nn] = load[: 2 * nn]
        u[free] = undrained_solver.solve(rhs[free])
        force_err, fluid_err = errors(K, absK, free)
        equilibrium = max(equilibrium, force_err)
        balance = max(balance, fluid_err)
        stress = (D @ u[ids][:, :, None])[:, :, 0]
        ratio = float(
            np.min((resistance(stress) + vertical_cut) / np.maximum(1e-10, driving))
        )
        if ratio < 1:
            failed = True
        elif not failed:
            last_stable = height
        for _ in range(4 * level):
            rhs = K @ u
            rhs[: 2 * nn] = load[: 2 * nn]
            u[~drained] = 0.0
            u[drained] = drainage_solver.solve(rhs[drained])
            force_err, fluid_err = errors(A, absA, drained)
            equilibrium = max(equilibrium, force_err)
            balance = max(balance, fluid_err)
        history.append([height, ratio, u[1]])
        if np.isclose(height, 4.0):
            at_four = u[1]
            capture("x_m", x)
            capture("depth_m", y)
            capture("H4_displacement_m", u[: 2 * nn].reshape(ny, nx, 2))
            capture("H4_excess_kPa", u[2 * nn :].reshape(ny, nx))
        if failed and at_four is not None:
            break
    model(
        trace,
        (nx - 1) * (ny - 1),
        "Centre section plane strain Q4 Biot, local pressure "
        "projection. Symmetry, fixed base, outer roller, top drainage only after each undrained "
        "lift. Secant bulk from POP/kappa*/lambda*, shear from elastic kappa*, K0 stress, fill strips as loads. "
        "Failure estimate = last lift before trial arc moment deficit using FE effective "
        "stress and c/phi. Include fill cohesion below Rankine tension crack on vertical cut. No constitutive collapse or post-failure solution. "
        "Settlement estimate at end of 4 m consolidation interval.",
        dofs=len(u),
        relativeResidual=max(equilibrium, balance),
        forceError=equilibrium,
        fluidError=balance,
        dt_days=dt,
        historyHeightRatioSettlement=history,
    )
    if not failed or last_stable < 4 or at_four is None:
        raise ArithmeticError("No resolved failure bracket with stable 4 m stage")
    return last_stable, at_four
