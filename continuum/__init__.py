"""Linear finite elements in depth or radius. No embedded problem data."""

import hashlib
import json
from datetime import datetime, timezone
import numpy as np
from scipy.sparse import diags
from scipy.sparse.linalg import eigsh, splu
from general.mesh import number, keys, require


def assemble(d, off):
    return diags([off, np.r_[d, 0] + np.r_[0, d], off], [-1, 0, 1], format="csc")


def solve(model):
    keys(
        model,
        "units analysis physics layers constraints observations stages radius thickness modes",
    )
    require(
        model["analysis"] == "line" and model["units"] == "SI", "SI line model required"
    )
    a = model["physics"]
    fields = {"shear_modes": "rho Vs", "flow": "k storage", "consolidation": "M k"}
    require(a in fields, "Unsupported line function")
    require(a == "shear_modes" or "modes" not in model, "Unexpected modes")
    layers = model["layers"]
    radial = "radius" in model
    require(
        (not radial and "thickness" not in model) or (a == "flow" and radial),
        "Radial flow only",
    )
    edges = [number(model["radius"], True) if radial else 0.0]
    stiffness = []
    capacity = []
    require(isinstance(layers, list) and 0 < len(layers) <= 100, "Layer count")
    for layer in layers:
        keys(layer, "length cells " + fields[a])
        n = layer["cells"]
        require(
            type(n) == int and 0 < n and n + len(edges) <= 10001, "Invalid mesh density"
        )
        start = edges[-1]
        end = start + number(layer["length"], True)
        edges.extend((np.geomspace if radial else np.linspace)(start, end, n + 1)[1:])
        if a == "shear_modes":
            m = number(layer["rho"], True)
            k = m * number(layer["Vs"], True) ** 2
        elif a == "flow":
            m = number(layer.get("storage", 0))
            require(m >= 0, "Specific storage")
            k = number(layer["k"], True)
        else:
            m = 1 / number(layer["M"], True)
            k = number(layer["k"], True) / 9810
        stiffness.extend([k] * n)
        capacity.extend([m] * n)
    x = np.array(edges)
    h = np.diff(x)
    require(h.min() > 0, "Zero length element")
    area = (
        2 * np.pi * (x[1:] + x[:-1]) / 2 * number(model["thickness"], True)
        if radial
        else 1.0
    )
    c = np.array(capacity)
    b = np.array(stiffness) * area / h
    K = assemble(b, -b)
    d = area * h * c / 6
    M = assemble(2 * d, d)
    if radial:
        # Integrate 2πr b N_i N_j exactly. Relative to using the midpoint
        # radius the left/right diagonal shifts are opposite, off-diagonals unchanged.
        shift = (2 * np.pi * model["thickness"] / 12) * c * h**2
        M += diags(np.r_[0, shift] - np.r_[shift, 0], format="csc")
    obs = model.get("observations", [])
    require(
        isinstance(obs, list)
        and len(obs) <= 200
        and all(x[0] <= number(o) <= x[-1] for o in obs),
        "Observation outside line",
    )
    bc = model["constraints"]
    keys(bc, "start end")
    require(bc, "Missing boundary")
    fixed = {0 if k == "start" else len(x) - 1: number(v) for k, v in bc.items()}
    ids = list(fixed)
    free = np.delete(np.arange(len(x)), ids)
    require(len(free) > 0, "No free nodes")
    canonical = json.dumps(
        model, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()
    states = []
    out = dict(
        model=json.loads(canonical),
        sha256=hashlib.sha256(canonical).hexdigest(),
        calculatedAt=datetime.now(timezone.utc).isoformat(),
        engine="GeoFlow SI 7.0.0-rc.1",
        mesh=dict(nodes=x.tolist(), elements=[[i, i + 1] for i in range(len(h))]),
        converged=True,
        states=states,
    )
    if a == "shear_modes":
        count = model["modes"]
        require(
            "stages" not in model
            and not obs
            and all(v == 0 for v in fixed.values())
            and type(count) == int
            and 1 <= count <= min(20, len(free) - 1),
            "Modal conditions",
        )
        A = K[free][:, free]
        B = M[free][:, free]
        w, v = eigsh(A, k=count, M=B, sigma=0, v0=np.ones(len(free)))
        force = (B @ v) * w
        err = np.linalg.norm(A @ v - force, axis=0) / np.linalg.norm(force, axis=0)
        require(w.min() > 0 and err.max() < 1e-6, "Eigenpair residual")
        out.update(
            frequencyHz=(np.sqrt(w) / (2 * np.pi)).tolist(),
            relativeResidual=err.tolist(),
        )
        return out
    stages = model["stages"]
    require(type(stages) == list and 0 < len(stages) <= 100, "Provide stages")
    p = np.zeros_like(x)
    time = 0
    load = 0
    total = 0
    for stage in stages:
        keys(
            stage,
            "duration steps "
            + ("surcharge ramp" if a == "consolidation" else "inflow"),
        )
        steps = stage.get("steps", 1)
        require(type(steps) == int and steps >= 1, "Step count")
        total += steps
        require(total * len(x) <= 10000000, "Step budget")
        dt = number(stage.get("duration", 0)) / steps
        require(
            (dt > 0 and c.min() > 0) or (dt == 0 and a == "flow" and steps == 1),
            "Storage and time",
        )
        T = M / dt if dt else M * 0
        A = T + K
        lu = splu(A[free][:, free].tocsc())
        lift = A[free][:, ids] @ list(fixed.values())
        magnitude = abs(A)
        q = np.zeros_like(x)
        if a == "flow":
            q[0] = number(stage.get("inflow", 0))
            require(q[0] == 0 or 0 not in fixed, "Flux and head overlap")
        else:
            ramp = stage.get("ramp", False)
            require(
                type(ramp) == bool and all(v == 0 for v in fixed.values()),
                "Require boolean ramp and zero drainage pressure",
            )
            target = number(stage["surcharge"])
            inc = (target - load) / steps
        peak = 0
        balance = 0
        scale = 0
        for j in range(steps):
            if a == "consolidation":
                change = inc if ramp else target - load
                load += change
                q = T @ np.full_like(p, change)
            rhs = T @ p + q
            p[ids] = list(fixed.values())
            p[free] = lu.solve(rhs[free] - lift)
            r = A @ p - rhs
            denom = max(np.max(abs(rhs)), np.max(magnitude @ abs(p)), 1e-30)
            err = np.max(abs(r[free])) / denom
            require(np.isfinite(err) and err <= 1e-8, "Line residual exceeded")
            peak = max(peak, err)
            balance += r[free].sum() * (dt or 1)
            scale += abs(r[ids]).sum() * (dt or 1)
        time += steps * dt
        state = dict(
            time=time,
            relativeResidual=peak,
            imbalance=balance,
            absoluteExchange=scale,
            values=p.tolist(),
            observations=np.interp(obs, x, p).tolist(),
            boundaryReaction=r[ids].tolist(),
        )
        if a == "consolidation":
            state.update(
                settlement=float(np.dot(h * c, load - (p[1:] + p[:-1]) / 2)),
                surcharge=load,
            )
        else:
            state.update(discharge=(-b * np.diff(p)).tolist())
        states.append(state)
    return out
