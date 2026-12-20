"""SI staged strip placement over a horizontally layered, consolidating foundation.
Small-strain Q4/Q4 Biot + effective-stress circular moment screen. Depth down.
"""

import hashlib
import json
from datetime import datetime, timezone

import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu

from general.mesh import number, require, keys


def mesh(m):
    keys(
        m,
        "analysis units x layers fill stages waterDepth search observe stressProbeFloor",
    )
    require(m["units"] == "SI" and m["analysis"] == "fill", "SI fill model required")
    require(isinstance(m["x"], list) and 3 <= len(m["x"]) <= 501, "Grid")
    x = np.array([number(v) for v in m["x"]])
    require(x[0] == 0 and np.diff(x).min() > 0, "Horizontal nodes from centreline")
    y = [0.0]
    require(
        isinstance(m["layers"], list) and 1 <= len(m["layers"]) <= 80, "Layer count"
    )
    for layer in m["layers"]:
        keys(
            layer,
            "thickness cells dryWeight satWeight kx ky K0 lambda kappa POP nu cohesion phi",
        )
        count = layer["cells"]
        require(type(count) is int and 1 <= count <= 200, "Layer cells")
        h = number(layer["thickness"], True)
        y.extend(np.linspace(y[-1], y[-1] + h, count + 1)[1:])
        for k in ("kx", "ky", "K0", "dryWeight", "kappa"):
            number(layer[k], True)
        require(
            number(layer["satWeight"]) > 9810
            and layer["satWeight"] >= layer["dryWeight"],
            "Unit weights",
        )
        require(
            number(layer["lambda"]) >= layer["kappa"] and number(layer["POP"]) >= 0,
            "Compression data",
        )
        require(
            0 <= number(layer["nu"]) < 0.5
            and 0 <= number(layer["phi"]) < 60
            and number(layer["cohesion"]) >= 0,
            "Layer strength",
        )
    require((len(x) - 1) * (len(y) - 1) <= 8500 and np.diff(y).min() > 0, "Mesh budget")
    require(0 <= number(m["waterDepth"]) <= y[-1], "Initial water depth")
    fill = m["fill"]
    keys(fill, "weight cohesion phi")
    require(
        number(fill["weight"], True) > 0
        and number(fill["cohesion"]) >= 0
        and 0 <= number(fill["phi"]) < 60,
        "Fill material",
    )
    require(isinstance(m["stages"], list) and 0 < len(m["stages"]) <= 100, "Lift count")
    width = x[-1]
    steps = 0
    for stage in m["stages"]:
        keys(stage, "width thickness seconds steps")
        require(
            number(stage["width"], True) <= width,
            "Lifts must fit and narrow or retain width",
        )
        width = stage["width"]
        number(stage["thickness"], True)
        number(stage["seconds"], True)
        require(
            type(stage["steps"]) is int and stage["steps"] > 0,
            "Consolidation step count",
        )
        steps += stage["steps"]
    require(steps <= 1200, "Time step budget")
    obs = m.get("observe", [])
    require(
        isinstance(obs, list)
        and len(obs) <= 6
        and all(type(i) is int and 0 <= i < len(m["stages"]) for i in obs),
        "Observation stage",
    )
    return x, np.array(y)


def assemble(conn, local):
    rows, cols = np.broadcast_arrays(conn[:, :, None], conn[:, None, :])
    return coo_matrix((local.ravel(), (rows.ravel(), cols.ravel()))).tocsc()


def profile(layers, z, water):
    bottoms = np.cumsum([v["thickness"] for v in layers])
    stress = -9810 * np.maximum(z - water, 0)
    for top, base, m in zip(np.r_[0, bottoms], bottoms, layers):
        h = np.clip(z - top, 0, base - top)
        dry = np.minimum(h, max(0, water - top))
        stress += dry * m["dryWeight"] + (h - dry) * m["satWeight"]
    require(stress.min() > 0, "Effective overburden must be compressive")
    return [layers[i] for i in np.searchsorted(bottoms, z)], stress


def foundation(x, y, p):
    """Q4 equal order plane strain Biot. Local pressure projection for inf-sup stability."""
    nx, ny = len(x), len(y)
    nn = nx * ny
    cells = (np.arange(nx - 1) + nx * np.arange(ny - 1)[:, None]).ravel()
    ids = cells[:, None] + np.array([0, 1, nx + 1, nx])
    dx = np.tile(np.diff(x), ny - 1)
    dy = np.repeat(np.diff(y), nx - 1)
    z = np.repeat(y[:-1], nx - 1) + dy / 2
    layers, eff = profile(p["layers"], z, p["waterDepth"])
    k0 = np.array([v["K0"] for v in layers])
    # Drained secant stiffness to doubling of shallow effective stress.
    trial = np.maximum(eff, number(p.get("stressProbeFloor", 1e4), True))
    pop = np.array([v["POP"] for v in layers])
    kap = np.array([v["kappa"] for v in layers])
    lam = np.array([v["lambda"] for v in layers])
    strain = kap * np.log1p(np.minimum(pop, trial) / eff) + lam * np.maximum(
        0, np.log((eff + trial) / (eff + pop))
    )
    # Split compression secant from recoverable shear response. In the
    # critical state elastic law G scales with p'/kappa*, not p'/lambda*.
    mean = eff * (1 + 2 * k0) / 3
    bulk = (mean / eff) * trial / strain
    nu = np.array([v["nu"] for v in layers])
    G = 1.5 * (1 - 2 * nu) / (1 + nu) * mean / kap
    D = np.zeros((len(cells), 3, 3))
    D[:, 0, 0] = D[:, 1, 1] = bulk + 4 * G / 3
    D[:, 0, 1] = D[:, 1, 0] = bulk - 2 * G / 3
    D[:, 2, 2] = G
    mob = np.array([[v["kx"], v["ky"]] for v in layers]) / 9810.0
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


def arcs(x, y, layers, eff, k0, search):
    keys(search, "entry exit sag samples")
    arrays = []
    for key in ("entry", "exit", "sag"):
        values = search[key]
        require(
            isinstance(values, list) and 0 < len(values) <= 80, "Arc parameter list"
        )
        arrays.append(np.array([number(v) for v in values]))
    samples = search["samples"]
    require(
        type(samples) is int
        and 8 <= samples <= 400
        and np.prod([len(i) for i in arrays]) * samples <= 500000,
        "Arc budget",
    )
    require(
        arrays[0].min() >= 0
        and arrays[1].max() <= x[-1]
        and arrays[1].min() > arrays[0].max(),
        "Arc range",
    )
    require(arrays[2].min() > 0 and arrays[2].max() < y[-1], "Arc depth")
    a, b, d = np.meshgrid(*arrays)
    require((d < (b - a) / 2).any(), "No admissible arc")
    c = (a + b) / 2
    R = (b - a) ** 2 / (8 * d) + d / 2
    mask = d < (b - a) / 2
    a, c, d, R = [v[mask][:, None] for v in [a, c, d, R]]
    beta = np.arcsin((c - a) / R)
    theta = beta * np.linspace(-1 + 1 / samples, 1 - 1 / samples, samples)
    nx, ny = np.sin(theta), np.cos(theta)
    sx = c + R * nx
    sy = d + R * (ny - 1)
    i = np.searchsorted(x, sx) - 1
    j = np.searchsorted(y, sy) - 1
    ix = i + j * (len(x) - 1)
    if min(i.min(), j.min()) < 0:
        raise ValueError("Slip surface left FEM domain")
    cohesion = np.array([m["cohesion"] for m in layers])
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

    return a, c, d, resistance


def factor(matrix, mask):
    # Symmetric diagonal equilibration keeps m and Pa blocks numerically comparable.
    sub = matrix[mask, :][:, mask]
    scale = 1 / np.sqrt(abs(sub.diagonal()))
    L = diags(scale)
    lu = splu((L @ sub @ L).tocsc())
    return lambda rhs: scale * lu.solve(scale * rhs)


def solve(model):
    with np.errstate(divide="raise", invalid="raise", over="raise"):
        return integrate(model)


def integrate(model):
    x, y = mesh(model)
    raw = json.dumps(
        model, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()
    nx, ny = len(x), len(y)
    nn = nx * ny
    K, H, D, ids, layers, eff, k0 = foundation(x, y, model)
    screened = "search" in model
    if screened:
        a, c, sag, resistance = arcs(x, y, layers, eff, k0, model["search"])
    free = np.ones(3 * nn, bool)
    free[2 * np.arange(0, nn, nx)] = False
    free[2 * np.arange(nx - 1, nn, nx)] = False
    free[2 * (nn - nx) : 2 * nn] = False
    drained = free.copy()
    drained[2 * nn : 2 * nn + nx] = False
    instant = factor(K, free)
    dt = None
    u = np.zeros(3 * nn)
    load = np.zeros_like(u)
    if screened:
        driving = np.zeros_like(a)
        fill_depth = np.zeros_like(a)
    history = []
    frames = []
    force = fluid = balance = 0.0

    def step(matrix, mask, solve_free):
        nonlocal force, fluid, balance
        rhs = K @ u
        rhs[: 2 * nn] = load[: 2 * nn]
        u[~mask] = 0.0
        u[mask] = solve_free(rhs[mask])
        r = matrix @ u - rhs
        magnitude = abs(matrix) @ abs(u) + abs(rhs)

        def relative(s):
            nodes = mask[s]
            return np.max(abs(r[s][nodes])) / max(np.max(magnitude[s][nodes]), 1e-18)

        fr = relative(slice(0, 2 * nn))
        fl = relative(slice(2 * nn, None))
        support = r[: 2 * nn].copy()
        support[mask[: 2 * nn]] = 0
        net = (support + load[: 2 * nn]).reshape(-1, 2).sum(axis=0)
        fr = max(fr, max(abs(net)) / np.sum(load))
        source = r[2 * nn :][~mask[2 * nn :]].sum()
        volume = (K @ u - rhs)[2 * nn :].sum()
        defect = abs(volume - source)
        require(
            max(fr, fl) < 1e-7 and defect <= 1e-9 * max(1, abs(volume)),
            "Coupled balance failed",
        )
        force = max(force, fr)
        fluid = max(fluid, fl)
        balance = max(balance, defect)
        return -source

    fill = model["fill"]
    ka = np.tan(np.deg2rad(45 - fill["phi"] / 2)) ** 2
    crack = 2 * fill["cohesion"] / (fill["weight"] * np.sqrt(ka))
    stable = height = elapsed = 0.0
    bracket = None
    for index, lift in enumerate(model["stages"]):
        width = lift["width"]
        height += lift["thickness"]
        dq = lift["thickness"] * fill["weight"]
        length = np.clip(width - x[:-1], 0, np.diff(x))
        right = 0.5 * length**2 / np.diff(x)
        load[1 : 2 * nx : 2] += dq * (np.r_[length - right, 0] + np.r_[0, right])
        step(K, free, instant)
        if screened:
            cut = np.minimum(width, 2 * c - a)
            driving += dq * np.maximum(0, cut - a) * (c - (a + cut) / 2)
            fill_depth += lift["thickness"] * (a < width)
            vertical = fill["cohesion"] * np.maximum(0, fill_depth - crack) * (c - a)
            stress = (D @ u[ids][:, :, None])[:, :, 0]
            moments = resistance(stress) + vertical
            valid = driving > 1e-12 * max(1, load.sum() * x[-1])
            require(valid.any(), "No driven slip arcs")
            ratios = np.divide(
                moments, driving, out=np.full_like(moments, np.inf), where=valid
            )
            i = np.argmin(ratios)
            ratio = ratios.flat[i]
            row = dict(
                height=height,
                screen=ratio,
                arc=[a.flat[i], 2 * c.flat[i] - a.flat[i], sag.flat[i]],
                instantSettlement=u[1],
                loadPerLength=load.sum(),
                stableScreen=bool(ratio >= 1),
            )
            history.append(row)
            if ratio < 1:
                bracket = [stable, height]
                break
        else:
            row = dict(
                height=height,
                screen=None,
                arc=None,
                stableScreen=None,
                instantSettlement=u[1],
                loadPerLength=load.sum(),
            )
            history.append(row)
        stable = height
        duration = lift["seconds"] / lift["steps"]
        if duration != dt:
            dt = duration
            matrix = K + dt * H
            consolidation = factor(matrix, drained)
        outflow = sum(
            step(matrix, drained, consolidation) for _ in range(lift["steps"])
        )
        elapsed += lift["seconds"]
        row.update(
            settlement=u[1],
            elapsedSeconds=elapsed,
            outflowPerLength=outflow,
            peakExcess=np.max(u[2 * nn :]),
        )
        if index in model.get("observe", []):
            frames.append(
                dict(
                    stage=index,
                    displacement=u[: 2 * nn].reshape(ny, nx, 2).tolist(),
                    excessPressure=u[2 * nn :].reshape(ny, nx).tolist(),
                    stressIncrement=(D @ u[ids][:, :, None])[:, :, 0].tolist(),
                )
            )
    result = dict(
        model=json.loads(raw),
        sha256=hashlib.sha256(raw).hexdigest(),
        calculatedAt=datetime.now(timezone.utc).isoformat(),
        engine="GeoFlow SI 6.0.0-rc.1",
        mesh=dict(
            x=x.tolist(), depth=y.tolist(), elements=(nx - 1) * (ny - 1), dofs=3 * nn
        ),
        scope="Plane strain coupled secant FEM with circular moment screen. No constitutive collapse.",
        converged=True,
        scheduleComplete=bracket is None,
        history=history,
        frames=frames,
        forceResidual=force,
        fluidResidual=fluid,
        maxVolumeErrorPerLength=balance,
        screenBracket=bracket,
        certifiedFS=None,
    )
    return json.loads(json.dumps(result, allow_nan=False))
