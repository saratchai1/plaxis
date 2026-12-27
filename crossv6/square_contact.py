"""Research fixture only. One proportional indentation from zero, fixed closed patch."""

import json
from pathlib import Path

import numpy as np

from general import solve
from general.mesh import Mesh
from general.system import Reduced, System

from .square_reference import reference


def square(n, width=4):
    if type(n) is not int or not 1 <= n <= 9:
        raise ValueError("Expected 1 to 9 divisions per segment")
    t = (np.arange(n + 1) / n) ** 2
    x = np.r_[0.5 * (1 - t[::-1]), 0.5 + 1.5 * t[1:]]
    if width not in (4, 8, 16):
        raise ValueError("Unsupported layer width")
    # Append outer cells without moving any node in the original domain.
    for edge in (4, 8):
        if edge <= width / 2:
            x = np.r_[x, np.linspace(edge / 2, edge, 1 + max(2, n // 2))[1:]]
    if n * (len(x) - 1) ** 2 > 3000:
        raise ValueError("Quarter mesh exceeds the production cell limit")
    y = 2 * (1 - t[::-1])
    nodes = [i + len(x) * (n + len(y) * k) for k in range(n + 1) for i in range(n + 1)]
    return {
        "units": "SI",
        "mode": "3d",
        "analysis": "contact",
        "geometry": {"axes": [x.tolist(), y.tolist(), x.tolist()]},
        "materials": [{"E": 20e6, "nu": 0.25}],
        "constraints": [
            {"face": f, "axis": a}
            for f, a in zip(("left", "right", "bottom", "front", "back"), "xxyzz")
        ],
        "contact": {"face": "top", "nodes": nodes},
        "stages": [{"advance": 0.003}],
    }


def friction(model, mu, limit=1000):
    """Project tangential nodal forces onto the current Coulomb disks.

    None denotes a perfectly rough bilateral comparison. The two symmetry
    planes suppress only their own normal displacement, including on the patch.
    """
    if mu is not None and (not np.isfinite(mu) or mu < 0):
        raise ValueError("Invalid coefficient")
    mesh = Mesh(model["geometry"], "3d", 1)
    system = System(mesh, model, [])
    fixed = system.supports(model["constraints"])
    nodes = np.array(model["contact"]["nodes"])
    normal = nodes * 3 + 1
    tangent = nodes[:, None] * 3 + np.array([0, 2])
    movable = ~np.isin(tangent, list(fixed))
    fixed.update(dict.fromkeys(normal, -model["stages"][0]["advance"]))
    if mu is None:
        fixed.update(dict.fromkeys(tangent.ravel(), 0.0))
    solver = Reduced(system.K, fixed)
    load = np.zeros(mesh.width)
    # Local scalar scaling preserves the circular cone at each node.
    step = 0.2 * system.K.diagonal()[tangent].min(axis=1)
    for iteration in range(1, limit + 1):
        u, r = solver.solve(load)
        pressure = -r[normal]
        slip = u[tangent]
        if mu is None:
            shear = np.where(movable, r[tangent], 0.0)
            break
        shear = load[tangent]
        trial = shear - step[:, None] * slip
        radius = mu * np.maximum(pressure, 0)
        norm = np.linalg.norm(trial, axis=1)
        projected = trial * np.minimum(1, radius / np.maximum(norm, 1e-30))[:, None]
        if (abs(projected - shear) / step[:, None]).max() <= 1e-12:
            break
        load[tangent] = projected
    else:
        raise ValueError(f"Coulomb iteration failed after {limit} steps")
    total = pressure.sum()
    bottom = mesh.boundary("bottom") * 3 + 1
    residual = abs(r[solver.free]).max() / max(total, 1e-20)
    if (
        pressure.min() <= 0
        or residual > 1e-10
        or abs(r[bottom].sum() - total) > 1e-9 * total
    ):
        raise ValueError("Lost compression or equilibrium")
    distance = np.linalg.norm(slip, axis=1)
    sliding = distance > 1e-10
    ratio = np.linalg.norm(shear, axis=1) / pressure
    if mu is not None:
        error = (
            shear[sliding]
            + (mu * pressure[sliding] / distance[sliding])[:, None] * slip[sliding]
        )
        if (
            ratio.max() > mu + 1e-7
            or np.max(abs(error) / pressure[sliding, None], initial=0) > 1e-6
        ):
            raise ValueError("Coulomb cone or slip direction failed")
    return {
        "force_N": float(4 * total),
        "shear_N": shear.tolist(),
        "iterations": iteration,
        "residual": float(residual),
        "slidingQuarterNodes": int(sliding.sum()),
        "maxSlip_m": float(distance.max()),
        "maxShearRatio": float(ratio.max()),
        "minQuarterCompression_N": float(pressure.min()),
    }


def level(n, width=4):
    model = square(n, width)
    x, y, _ = model["geometry"]["axes"]
    state = solve(model)["states"][0]
    contact = state["contact"]
    if (
        not all(contact["active"])
        or min(contact["compression"]) <= 0
        or state["relativeResidual"] > 1e-10
    ):
        raise ValueError("Smooth contact not fully compressed or equilibrated")
    smooth = 4 * contact["resultant"]
    rough = friction(model, None)
    mixed = friction(model, 0.1)
    refs = [reference(np.array(x), np.array(y), stick) for stick in (False, True)]
    replay = reference(np.array(x), np.array(y), False, np.array(mixed["shear_N"]))
    if not np.isclose(mixed["force_N"], replay, rtol=1e-9, atol=0):
        raise ValueError("Independent shear replay mismatch")
    if not np.allclose([smooth, rough["force_N"]], refs, rtol=1e-9, atol=0):
        raise ValueError("Independent H8 endpoint mismatch")
    if not smooth < mixed["force_N"] < rough["force_N"]:
        raise ValueError("Expected intermediate reaction for this fixture")
    return {
        "n": n,
        "width_m": width,
        "elements": n * (len(x) - 1) ** 2,
        "smooth_N": smooth,
        "mu01": mixed,
        "rough": rough,
        "independentSmoothAndRough_N": refs,
        "shearReplay_N": replay,
    }


if __name__ == "__main__":
    rows = [level(n) for n in (2, 4, 8)]
    for key in ("smooth_N", "mu01", "rough"):
        values = [
            row[key] if key == "smooth_N" else row[key]["force_N"] for row in rows
        ]
        if not 0 < values[1] - values[2] < values[0] - values[1]:
            raise ValueError(f"Noncontracting mesh differences for {key}")
    out = Path("runs/v7-square-contact.json")
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(rows, indent=2, allow_nan=False) + "\n")
    print(out, "PASS")
