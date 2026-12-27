"""Staged confined saturated strata, a bounded front end to the coupled Q4/H8 solver."""

import hashlib
import json
import math

import numpy as np

from .mesh import require


def _fields(item, names, label):
    require(
        type(item) is dict and set(item) == set(names.split()),
        f"{label} requires exactly {names}",
    )


def _real(item, name, low, high):
    x = item[name]
    require(
        type(x) in (int, float) and low <= x <= high,
        f"{name} must be a finite SI number in [{low}, {high}]",
    )
    return x


def _count(item, name, high):
    n = item[name]
    require(
        type(n) is int and 1 <= n <= high, f"{name} must be an integer in [1, {high}]"
    )
    return n


def build(model):
    """Validate before allocating a mesh and produce a replayable general.solve deck."""
    require(type(model) is dict, "Site model must be an object")
    mode = model.get("mode")
    require(mode in ("3d", "plane_strain"), "Expected 3d or plane_strain")
    spatial = mode == "3d"
    _fields(
        model,
        "units analysis mode width nx layers stages" + (" depth nz" if spatial else ""),
        "Site",
    )
    require(model["analysis"] == "site" and model["units"] == "SI", "Expected SI site")
    width = _real(model, "width", 0.01, 10000)
    nx = _count(model, "nx", 40)
    depth = _real(model, "depth", 0.01, 10000) if spatial else 1
    nz = _count(model, "nz", 12) if spatial else 0
    layers, stages = model["layers"], model["stages"]
    require(type(layers) is list and 1 <= len(layers) <= 12, "Expected 1 to 12 layers")
    require(type(stages) is list and 1 <= len(stages) <= 24, "Expected 1 to 24 stages")
    materials = []
    ny = 0
    for layer in layers:
        _fields(layer, "thickness cells E nu k storage alpha", "Layer")
        ny += _count(layer, "cells", 160)
        _real(layer, "thickness", 0.001, 1000)
        _real(layer, "E", 1e3, 1e12)
        _real(layer, "nu", 0, 0.49)
        _real(layer, "k", 1e-14, 0.1)
        _real(layer, "storage", 0, 0.001)
        require(_real(layer, "alpha", 0, 1) > 0, "Positive Biot alpha required")
        materials.append(
            {name: layer[name] for name in ("E", "nu", "k", "storage", "alpha")}
        )
    phases = []
    total = 0
    for stage in stages:
        _fields(stage, "duration steps surcharge", "Stage")
        steps = _count(stage, "steps", 1000)
        total += steps
        duration = _real(stage, "duration", 1, 1e11)
        q = _real(stage, "surcharge", 0, 1e9)
        traction = [0, -q, 0] if spatial else [0, -q]
        phases.append(
            dict(
                duration=duration,
                steps=steps,
                loads=[dict(face="top", traction=traction)],
            )
        )

    nodes = (nx + 1) * (ny + 1) * (nz + 1)
    require(nodes <= (1500 if spatial else 3000), "Site mesh node limit exceeded")
    require(total <= 1500 and nodes * total <= 240000, "Site history budget exceeded")

    y, rows = [0.0], []
    for i, layer in enumerate(layers):
        n = layer["cells"]
        y.extend(np.linspace(y[-1], y[-1] + layer["thickness"], n + 1)[1:].tolist())
        rows.extend([i] * n)
    axes = [np.linspace(0, width, nx + 1).tolist(), y]
    centre = [width / 2, y[-1]]
    base = [width / 2, 0]
    supports = [("bottom", "y"), ("left", "x"), ("right", "x"), ("top", "p")]
    if spatial:
        axes.append(np.linspace(0, depth, nz + 1).tolist())
        centre.append(depth / 2)
        base.append(depth / 2)
        supports.extend([("front", "z"), ("back", "z")])
    return dict(
        units="SI",
        analysis="consolidation",
        mode=mode,
        geometry=dict(axes=axes, layerIds=rows),
        materials=materials,
        constraints=[dict(face=face, axis=axis) for face, axis in supports],
        initial=dict(pressure=0),
        stages=phases,
        observations=[centre, base],
    )


def _weights(size):
    """Trapezoid weights for exact section means of linear or bilinear shape functions."""
    if size == 1:
        return np.ones(1)
    w = np.ones(size)
    w[[0, -1]] = 0.5
    return w / (size - 1)


def _extract(model, deck, run):
    """Recover volume change independently from nodal fields and prescribed geometry."""
    axes = deck["geometry"]["axes"]
    nx, ny = map(len, axes[:2])
    nz = len(axes[2]) if len(axes) == 3 else 1
    shape = (nz, ny, nx)
    n = math.prod(shape)
    area = model["width"] * model.get("depth", 1)
    layers = model["layers"]
    breaks = np.cumsum([0] + [layer["cells"] for layer in layers])
    ids = deck["geometry"]["layerIds"]
    alpha = np.array([layers[i]["alpha"] for i in ids])
    capacity = np.array([layers[i]["storage"] for i in ids]) * np.diff(axes[1])
    weights = np.outer(_weights(nz), _weights(nx))

    def means(values):
        return np.einsum("zyx,zx->y", values.reshape(shape), weights)

    stages = model["stages"]
    peak = max(stage["surcharge"] for stage in stages)
    max_force = area * peak
    require(run["converged"] is True, "Site solve did not converge")
    require(
        len(run["states"]) == sum(s["steps"] for s in stages), "Incomplete site history"
    )
    require(len(run["mesh"]["nodes"]) == n, "Site mesh mismatch")
    history = []
    warnings = set()
    previous_volume = 0.0
    scale = 0.0
    time = 0.0
    last_q = 0.0
    unloading = False
    for stage_id, stage in enumerate(stages, 1):
        dt = stage["duration"] / stage["steps"]
        q = stage["surcharge"]
        unloading |= q < last_q
        last_q = q
        for _ in range(stage["steps"]):
            state = run["states"][len(history)]
            time += dt
            require(
                state["stage"] == stage_id - 1 and state["time"] == time,
                "Site phase mismatch",
            )
            require(
                0 <= state["relativeResidual"] <= 1e-7,
                "Site equilibrium residual exceeded",
            )
            uy = means(np.asarray(state["u"])[:, 1])
            p = means(np.asarray(state["pressure"]))
            # The side normal displacements vanish. Only the vertical term survives
            # in the volume integral of divergence within each horizontal layer.
            compression = alpha * np.diff(uy)
            storage = capacity * (p[1:] + p[:-1]) / 2
            volume = area * (compression.sum() + storage.sum())
            drainage = (
                -dt * np.asarray(state["fluidReaction"]).reshape(shape)[:, -1, :].sum()
            )
            scale = max(
                scale,
                area * (abs(compression).sum() + abs(storage).sum()),
                abs(drainage),
            )
            water_terms = (
                volume - previous_volume + drainage,
                state["waterBalanceError"],
            )
            require(all(map(math.isfinite, water_terms)), "Nonfinite water balance")
            water_err = max(map(abs, water_terms))
            previous_volume = volume
            base_ry = np.asarray(state["reactions"])[:, 1].reshape(shape)[:, 0, :].sum()
            force_terms = (base_ry - q * area, *state["forceBalanceError"])
            require(
                all(map(math.isfinite, force_terms)), "Nonfinite mechanical balance"
            )
            force_err = max(abs(force_terms[0]), math.hypot(*force_terms[1:]))
            require(force_err <= 1e-7 * max(1, max_force), "Site force balance failed")
            require(water_err <= 1e-12 + 1e-7 * scale, "Site fluid balance failed")
            surface, base = state["observations"]
            if np.max(abs(np.diff(uy) / np.diff(axes[1]))) > 0.05:
                warnings.add(
                    "Vertical strain above 5%. Review the small-strain assumption."
                )
            if not unloading and np.min(p) < -1e-6 * max(1, peak):
                warnings.add(
                    "Negative excess pressure while loading. Check mesh and time steps."
                )
            history.append(
                dict(
                    time=time,
                    stage=stage_id,
                    settlement=-surface["u"][1],
                    pressure=base["pressure"],
                    surcharge=q,
                    relativeResidual=state["relativeResidual"],
                    waterBalanceError=float(water_err),
                    forceBalanceError=float(force_err),
                    outflow=float(drainage),
                )
            )
    return dict(
        history=history,
        warnings=sorted(warnings),
        mesh=dict(
            nodes=n,
            elements=len(run["mesh"]["elements"]),
            dof=n * (len(axes) + 1),
            type=run["mesh"]["type"],
        ),
        finalLayerSettlement=(-np.diff(uy[breaks])).tolist(),
        cumulativeOutflow=math.fsum(row["outflow"] for row in history),
        observations=deck["observations"],
    )


def solve(model):
    from . import solve as coupled_solve

    deck = build(model)
    run = coupled_solve(deck)
    output = _extract(model, deck, run)
    raw = json.dumps(
        model, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()
    output.update(
        analysis="site",
        units="SI",
        model=json.loads(raw),
        sha256=hashlib.sha256(raw).hexdigest(),
        deckSha256=run["sha256"],
        engine=run["engine"],
        calculatedAt=run["calculatedAt"],
        converged=True,
        designApproved=False,
        quantities=dict(
            time="s",
            stage="1-based",
            settlement="m, down positive at top centre",
            pressure="Pa, excess at base centre",
            surcharge="Pa, compression positive",
            relativeResidual="1",
            forceBalanceError="N",
            waterBalanceError="m³",
            outflow="m³ leaving during increment",
            cumulativeOutflow="m³",
            finalLayerSettlement="m, down positive, base layer first",
        ),
        assumptions=[
            "Linear saturated Biot, small strain, zero initial excess pressure and displacement.",
            "Fixed lateral normals and base vertical, drained top only, y up.",
            "Absolute uniform surcharge at stage start, backward Euler, centre interpolation.",
        ],
    )
    json.dumps(output, allow_nan=False)
    return output
