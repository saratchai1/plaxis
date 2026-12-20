"""Small-strain associated-flow finite element limit analysis.

Inputs and outputs SI. Coordinates x (or radial r), depth positive downward.
Adapted from the GeoFlow v5 mixed crossed triangle implementation.
"""

from datetime import datetime, timezone
import hashlib
import json
import math

import clarabel as cb
import numpy as np
import scipy.sparse as sp

from .checks import fields, integer, number


def axes(g, mesh, horizontal):
    kind = g.get("kind")
    if kind not in ("wall", "strip", "disk"):
        raise ValueError("Expected wall, strip or disk geometry")
    wall = kind == "wall"
    fields(g, "kind depth width" if wall else "kind depth width span")
    fields(mesh, "lateral vertical" if wall else "lateral vertical contact")
    width = number(g, "width", lo=1e-6)
    depth = number(g, "depth", lo=1e-6)
    nx = integer(mesh, "lateral", None, 2, 512)
    ny = integer(mesh, "vertical", None, 2, 512)
    if wall:
        length = depth
        x = np.linspace(0, width / length, nx + 1)
        y = np.linspace(0, 1, ny + 1)
    else:
        length = width / 2
        span = number(g, "span", lo=length)
        if span <= length:
            raise ValueError(
                "Lateral extent must exceed the contact radius or half width"
            )
        n = integer(mesh, "contact", None, 2, 512)

        def graded(distance, count):
            return np.expm1(np.linspace(0, np.log1p(3 * distance), count + 1)) / 3

        edge = graded(span / length - 1, nx)
        x = np.r_[1 - np.linspace(1, 0, n + 1) ** 1.3, 1 + edge[1:]]
        if horizontal:
            x = np.r_[-x[:0:-1], x]
        y = graded(depth / length, ny)
    return x, y, length


def grid(x, y):
    # Four linear triangles per rectangle, common centre allows isochoric modes.
    nx = len(x)
    corner = np.stack(np.meshgrid(x, y), axis=-1).reshape(-1, 2)
    left = np.arange(len(corner)).reshape(-1, nx)[:-1, :-1].ravel()
    box = left[:, None] + [0, 1, nx + 1, nx]
    centre = len(corner) + np.arange(len(box))
    tri = np.vstack(
        [np.stack((box[:, i], box[:, (i + 1) % 4], centre), axis=1) for i in range(4)]
    )
    return np.vstack((corner, corner[box].mean(1))), tri


def compute(model, case):
    geometry = model["geometry"]
    material = model["material"]
    fields(material, "cohesion frictionDeg unitWeight")
    c = number(material, "cohesion", lo=0)
    phi = number(material, "frictionDeg", lo=0, hi=65)
    gamma = number(material, "unitWeight", lo=0)
    axis = geometry.get("kind") == "disk"
    wall = geometry.get("kind") == "wall"
    if not (c or phi) or (axis and phi):
        raise ValueError("Require strength and Tresca for disks")
    if wall:
        fields(case, "state surcharge")
        if case.get("state") not in ("active", "passive"):
            raise ValueError("Unknown wall state")
        sign = -1 if case["state"] == "active" else 1
        H = 0.0
        rough = False
    else:
        fields(case, "contact horizontal surcharge")
        if case.get("contact") not in ("rough", "smooth"):
            raise ValueError("Contact must be rough or smooth")
        sign = 1
        H = number(case, "horizontal")
        rough = case["contact"] == "rough"
        if H and (axis or not rough):
            raise ValueError("Horizontal loads require a rough plane strain strip")
    q = number(case, "surcharge", lo=0)
    x, y, length = axes(geometry, model["mesh"], H)
    # Normalize stresses and lengths before assembling the equilibrium rows.
    strength = max(c, gamma * length, q, abs(H) / length)
    if strength <= 0:
        raise ValueError("No driving stress scale")
    c, gamma, q, H = (
        c / strength,
        gamma * length / strength,
        q / strength,
        H / (strength * length),
    )
    points, conn = grid(x, y)
    coords = points[conn]
    basis = np.concatenate([np.ones((*conn.shape, 1)), coords], axis=2)
    area = np.linalg.det(basis) / 2
    if not np.isfinite(area).all() or not np.all(area > 0):
        raise ArithmeticError("Degenerate mesh")
    grad = np.linalg.inv(basis)[:, 1:, :]
    ne = len(conn)
    nd = 4 if axis else 3
    r = coords[:, :, 0].mean(axis=1)
    volume = area * r if axis else area
    # Each cell carries mean stress, half difference, shear, optional hoop.
    b = np.zeros((ne, 6, nd))
    dx, dy = grad[:, 0], grad[:, 1]
    b[:, 0::2, 0] = dx
    b[:, 0::2, 1] = dx
    b[:, 0::2, 2] = dy
    b[:, 1::2, 0] = dy
    b[:, 1::2, 1] = -dy
    b[:, 1::2, 2] = dx
    if axis:
        b[:, 0::2, 3] = 1 / (3 * r[:, None])
    nodes = (conn[:, :, None] * 2 + [0, 1]).reshape(-1, 6)
    eq = sp.coo_matrix(
        (
            (b * volume[:, None, None]).ravel(),
            (
                np.repeat(nodes.ravel(), nd),
                np.broadcast_to(np.arange(ne * nd).reshape(ne, 1, nd), b.shape).ravel(),
            ),
        ),
        shape=(2 * len(points), ne * nd),
    ).tocsr()
    rhs = np.zeros(eq.shape[0])
    # Integrate body force against each nodal shape function, including radial weight.
    body = (
        area[:, None] * (coords[:, :, 0] + 3 * r[:, None]) / 12
        if axis
        else np.repeat((area / 3)[:, None], 3, axis=1)
    )
    np.add.at(rhs, 2 * conn.ravel() + 1, -gamma * body.ravel())
    loaded = (
        np.arange(len(x) - 1) if wall else np.flatnonzero(abs((x[1:] + x[:-1]) / 2) > 1)
    )
    for off in (0, 1):
        weights = (2 * x[loaded + off] + x[loaded + 1 - off]) / 6 if axis else 0.5
        rhs[2 * (loaded + off) + 1] -= q * np.diff(x)[loaded] * weights
    X, Y = points.T
    free = np.ones(rhs.size, bool)
    free[::2] = (X != x[0]) & (X != x[-1])
    free[1::2] = Y != y[-1]
    if wall:
        contact = 2 * np.flatnonzero(X == 0)
    else:
        contact = 2 * np.flatnonzero((Y == 0) & (abs(X) <= 1)) + 1
        free[contact] = False
        if rough:
            free[contact - 1] = False
    A = eq[free]
    target = rhs[free]
    if axis:
        # Shared mean pressure mode across the four triangles.
        selector = sp.eye(ne * nd, format="csr")[::nd]
        nc = ne // 4
        A = sp.vstack(
            (A, *(selector[:nc] - selector[i * nc : (i + 1) * nc] for i in [1, 2, 3]))
        )
        target = np.r_[target, np.zeros(3 * nc)]
    if H:  # rigid translation, resultant prescribed
        A = sp.vstack((A, sp.csr_matrix(eq[contact - 1].sum(axis=0))))
        target = np.r_[target, -H]
    # Compression reactions on contact, allow separation.
    objective = np.asarray(eq[contact].sum(axis=0)).ravel()
    blocks = [A, eq[contact]]
    bounds = [target, rhs[contact]]
    cones = [cb.ZeroConeT(len(target)), cb.NonnegativeConeT(len(contact))]
    angle = np.radians(phi)
    cone = np.zeros((3, nd))
    cone[0, 0] = np.sin(angle)
    cone[1, 1] = cone[2, 2] = 1

    def yield_constraint(mat, strength):
        blocks.append(sp.kron(sp.eye(ne), -mat))
        bounds.append(np.tile([strength, 0, 0], ne))
        cones.extend(cb.SecondOrderConeT(3) for _ in range(ne))

    yield_constraint(cone, c * np.cos(angle))
    if axis:
        for s in [1, -1]:
            cone[0] = [s, 0, 0, -s]
            yield_constraint(cone, 2 * c)
    settings = cb.DefaultSettings()
    settings.verbose = False
    settings.max_threads = 1
    mat = sp.vstack(blocks, format="csc")
    sol = cb.DefaultSolver(
        sp.csc_matrix((ne * nd, ne * nd)),
        sign * objective,
        mat,
        np.concatenate(bounds),
        cones,
        settings,
    ).solve()
    if sol.status != cb.SolverStatus.Solved:
        raise ArithmeticError(f"Limit solver rejected {sol.status}")
    stress = np.asarray(sol.x)
    if not np.isfinite(stress).all():
        raise ArithmeticError("Nonfinite stress")
    components = stress.reshape(ne, nd)
    radius = np.hypot(components[:, 1], components[:, 2])
    violation = radius - components[:, 0] * np.sin(angle) - c * np.cos(angle)
    if axis:
        violation = np.maximum(
            violation, radius + abs(components[:, 0] - components[:, 3]) - 2 * c
        )

    contact_forces = rhs[contact] - eq[contact] @ stress
    checks = dict(
        normalizedYieldExcess=max(0.0, float(violation.max())),
        relativeDualGap=float(
            abs(sol.obj_val - sol.obj_val_dual) / max(1, abs(sol.obj_val))
        ),
        normalizedContactExcess=max(
            0.0, float(-contact_forces.min() / max(1, abs(sol.obj_val)))
        ),
        primalResidual=float(sol.r_prim),
        dualResidual=float(sol.r_dual),
        equilibrium=float(
            np.max(abs(A @ stress - target)) / max(1, np.max(abs(target)))
        ),
    )
    residual = max(checks.values())
    if not all(math.isfinite(v) and v < 1e-5 for v in checks.values()):
        raise ArithmeticError(f"Limit analysis residual rejected {checks}")
    load = float(contact_forces.sum())
    if load < 0 or (load == 0 and not wall):
        raise ArithmeticError("No compressive resultant")
    if wall:
        result = dict(thrust=float(load * strength * length))
    elif axis:
        result = dict(
            force=float(load * strength * 2 * math.pi * length**2),
            pressure=float(2 * strength * load),
        )
    else:
        result = dict(
            forcePerLength=float(load * strength * length * (1 if H else 2)),
            pressure=float(strength * load / (2 if H else 1)),
        )
    # Mechanism velocities are dual variables for free equilibrium rows, not physical displacements.
    dual = np.asarray(sol.z)[: free.sum()]
    result.update(
        elements=ne,
        dofs=ne * nd,
        relativeResidual=float(residual),
        iterations=sol.iterations,
        checks=checks,
        contactNodes=(contact // 2).tolist(),
        contactReaction=(
            contact_forces * strength * length * (2 * math.pi * length if axis else 1.0)
        ).tolist(),
        dualGap=float(abs(sol.obj_val - sol.obj_val_dual)),
        maxYieldExcessPa=float(max(0.0, violation.max()) * strength),
        stressScalePa=strength,
        geometryScaleM=length,
        meshAxes=[(x * length).tolist(), (y * length).tolist()],
        stressPa=(components * strength).tolist(),
        freeDual=dual.tolist(),
    )
    return result


def solve(model):
    fields(model, "units analysis geometry material mesh cases")
    if model.get("units") != "SI" or model.get("analysis") != "limit":
        raise ValueError("Use SI and limit analysis")
    for key in ("geometry", "mesh", "material"):
        if not isinstance(model.get(key), dict):
            raise ValueError(f"Missing {key}")
    cases = model.get("cases")
    if not isinstance(cases, list) or not 1 <= len(cases) <= 8:
        raise ValueError("Supply 1–8 independent limit states")
    total = 0
    for case in cases:
        if not isinstance(case, dict):
            raise ValueError("Expected a limit state")
        x, y, _ = axes(model["geometry"], model["mesh"], case.get("horizontal"))
        size = 4 * (len(x) - 1) * (len(y) - 1)
        if size > 65000 or (model["geometry"]["kind"] == "disk" and size > 18000):
            raise ValueError("Limit analysis mesh budget exceeded")
        total += size
    if total > 90000:
        raise ValueError("Limit state budget exceeded")
    raw = json.dumps(model, sort_keys=True, separators=(",", ":"), allow_nan=False)
    with np.errstate(invalid="raise", over="raise", divide="raise"):
        values = [compute(model, case) for case in cases]
    result = dict(
        units="SI",
        analysis="limit",
        converged=True,
        model=model,
        cases=values,
        relativeResidual=max(v["relativeResidual"] for v in values),
        provenance=dict(
            solver="GeoFlow mixed limit FE/1",
            clarabel=cb.__version__,
            input_sha256=hashlib.sha256(raw.encode()).hexdigest(),
            calculatedUTC=datetime.now(timezone.utc).isoformat(),
        ),
    )
    json.dumps(result, allow_nan=False)
    return result
