"""Incremental Signorini-Coulomb experiment on a full 3D square, SI units."""

import numpy as np

from general.mesh import Mesh
from general.system import Reduced, System

from .square_contact import square
from .square_reference import full_stiffness


def cycle(steps=4):
    """Absolute indentation and lateral translation (y inward, x positive)."""
    if type(steps) is not int or not 1 <= steps <= 64:
        raise ValueError("Invalid path resolution")
    yield "press", 0.003, 0.0
    for name, start, end in [("forward", 0, 0.002), ("reverse", 0.002, -0.002)]:
        for i, x in enumerate(np.linspace(start, end, steps + 1)[1:], 1):
            yield f"{name}-{i}", 0.003, float(x)
    yield "unload", 0.001, -0.002
    yield "touch", 0.0, -0.002
    yield "lift", -0.001, -0.002
    yield "open travel", -0.001, 0.002
    yield "return", 0.0, 0.002
    yield "repress", 0.003, 0.002


def full_model(n):
    if type(n) is not int or not 1 <= n <= 5:
        raise ValueError("Full mesh exceeds budget")
    model = square(n)
    x, y, _ = model["geometry"]["axes"]
    x = [-v for v in x[:0:-1]] + x
    model["geometry"]["axes"] = [x, y, x]
    model["contact"]["nodes"] = [
        i + len(x) * (n + len(y) * k)
        for k, z in enumerate(x)
        for i, a in enumerate(x)
        if abs(a) <= 0.5 and abs(z) <= 0.5
    ]
    return model


def increments(steps, vertical, tilt):
    """Subdivide vertical strokes separately from travel. Tilt is positive down at +x."""
    if type(vertical) is not int or not 1 <= vertical <= 64:
        raise ValueError("Invalid vertical resolution")
    if not np.isfinite(tilt) or abs(tilt) > 0.01:
        raise ValueError("Invalid small slope")
    if tilt:
        for i in range(1, vertical + 1):
            yield (
                "seat" if i == vertical else f"seat-{i}",
                0.0015 * i / vertical,
                0.0,
                0.0,
            )
        for label, start, end in [("tip", 0, tilt), ("level", tilt, 0)]:
            for i in range(1, vertical + 1):
                yield (
                    label if i == vertical else f"{label}-{i}",
                    0.0015,
                    0.0,
                    start + (end - start) * i / vertical,
                )
        return
    previous = 0.0
    for name, depth, x in cycle(steps):
        if previous != depth:
            for i in range(1, vertical):
                yield (
                    f"{name}-{i}",
                    previous + (depth - previous) * i / vertical,
                    x,
                    0.0,
                )
        yield name, depth, x, 0.0
        previous = depth


def history(n=2, steps=4, mu=0.1, limit=5000, *, vertical=1, tilt=0.0):
    """Fixed footprint, initially unloaded. Tangential state is displacement since last step."""
    if not np.isfinite(mu) or mu < 0:
        raise ValueError("Invalid friction coefficient")
    model = full_model(n)
    mesh = Mesh(model["geometry"], "3d", 1)
    system = System(mesh, model, [])
    solver = Reduced(system.K, system.supports(model["constraints"]))
    check = full_stiffness(*model["geometry"]["axes"][:2])
    nodes = np.array(model["contact"]["nodes"])
    # Positive normal coordinate points into the layer.
    dofs = 3 * nodes[:, None] + np.array([1, 0, 2])
    signs = np.array([-1, 1, 1])
    load = np.zeros(mesh.width)
    columns = []
    for idx in dofs.ravel():
        load[idx] = 1
        columns.append(solver.solve(load)[0][dofs].ravel())
        load[idx] = 0
    orient = np.tile(signs, len(nodes))
    compliance = np.column_stack(columns) * orient[:, None] * orient
    # One positive weight per node preserves the circular tangential projection.
    weights = 1 / compliance.diagonal().reshape(-1, 3).max(axis=1)
    root = np.sqrt(np.repeat(weights, 3))
    eig = np.linalg.eigvalsh(root[:, None] * compliance * root)
    if eig[0] <= 0 or not np.isfinite(eig).all():
        raise ValueError("Invalid surface compliance")
    scale = 0.9 * weights / eig[-1]
    forces = np.zeros(dofs.shape)
    previous = np.zeros((len(nodes), 2))
    last_x = 0.0
    rows = []
    patch_x = mesh.x[nodes, 0]
    for name, depth, x, slope in increments(steps, vertical, tilt):
        stroke = depth + slope * patch_x
        target = previous + [x - last_x, 0]
        for iteration in range(1, limit + 1):
            surface = (compliance @ forces.ravel()).reshape(dofs.shape)
            gap = surface[:, 0] - stroke
            slip = surface[:, 1:] - target
            p = np.maximum(0, forces[:, 0] - scale * gap)
            trial = forces[:, 1:] - scale[:, None] * slip
            norm = np.linalg.norm(trial, axis=1)
            shear = trial * np.minimum(1, mu * p / np.maximum(norm, 1e-30))[:, None]
            projected = np.column_stack((p, shear))
            if (abs(projected - forces) / scale[:, None]).max() < 1e-13:
                break
            forces = projected
        else:
            raise ValueError(f"{name} failed after {limit} contact iterations")
        load[dofs] = signs * forces
        u, r = solver.solve(load)
        independent = check @ u - load
        p = forces[:, 0]
        shear = forces[:, 1:]
        total = p.sum()
        tolerance = 1e-7 + 1e-10 * total
        if (
            not np.isfinite(independent).all()
            or np.max(abs(independent[solver.free])) > tolerance
            or np.max(abs((r + load).reshape(-1, 3).sum(axis=0))) > tolerance
            or np.max(abs(np.cross(mesh.x, (r + load).reshape(-1, 3)).sum(axis=0)))
            > 4 * tolerance
        ):
            raise ValueError(f"{name} force or moment imbalance")
        actual = u[dofs] * signs
        gap = actual[:, 0] - stroke
        slip = actual[:, 1:] - target
        distance = np.linalg.norm(slip, axis=1)
        work = np.sum(shear * slip, axis=1)
        if (
            gap.min() < -1e-11
            or p.min() < 0
            or np.max(abs(gap * p)) > 1e-8
            or np.any(np.linalg.norm(shear, axis=1) > mu * p + 1e-7)
            or np.any(abs(work + mu * p * distance) > 1e-8)
            or np.any((gap > 1e-10) & (p > 1e-6))
        ):
            raise ValueError(f"{name} violates contact or dissipation")
        rows.append(
            {
                "stage": name,
                "depth_m": depth,
                "slope": float(slope),
                "normalMoment_Nm": float(patch_x @ p),
                "maxGap_m": float(gap.max()),
                "open": int((gap > 1e-10).sum()),
                "openShearMax_N": float(
                    np.linalg.norm(shear[gap > 1e-10], axis=1).max(initial=0)
                ),
                "x_m": x,
                "normal_N": float(total),
                "shearX_N": float(shear[:, 0].sum()),
                "minGap_m": float(gap.min()),
                "active": int((p > 1e-6).sum()),
                "sliding": int(((distance > 1e-10) & (p > 1e-6)).sum()),
                "dissipation_J": float(-work.sum()),
                "iterations": iteration,
                "independentResidual_N": float(np.max(abs(independent[solver.free]))),
            }
        )
        if name == "tip":
            rows[-1]["patch"] = {
                "xz_m": mesh.x[nodes][:, [0, 2]].tolist(),
                "compression_N": p.tolist(),
                "gap_m": gap.tolist(),
                "shearXZ_N": shear.tolist(),
            }
        previous = actual[:, 1:]
        last_x = x
    return rows
