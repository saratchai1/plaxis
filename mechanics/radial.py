"""Axisymmetric equal-strain rigid plate coupled to radial P1 pressure elements."""

from datetime import datetime, timezone
import json
import hashlib
import numpy as np
from scipy.sparse import diags
from scipy.sparse.linalg import splu
from .checks import fields, number, integer


def _mesh(m):
    radius = number(m, "drainRadius", lo=1.0e-6)
    rings = m.get("rings")
    if not isinstance(rings, list) or not 1 <= len(rings) <= 50:
        raise ValueError("Expected 1..50 concentric material rings")
    nodes = [radius]
    properties = []
    for ring in rings:
        fields(ring, "radius segments modulus k alpha storage")
        outer = number(ring, "radius", lo=radius * (1 + 1.0e-6))
        count = integer(ring, "segments", 32, 1, 5000)
        if len(nodes) + count > 5001:
            raise ValueError("Limit is 5000 radial elements")
        nodes.extend(np.geomspace(radius, outer, count + 1)[1:])
        properties.extend(
            [
                [
                    number(ring, "modulus", lo=1),
                    number(ring, "k", lo=1.0e-18),
                    number(ring, "alpha", 1, 0, 1),
                    number(ring, "storage", 0, 0),
                ]
            ]
            * count
        )
        radius = outer
    return np.asarray(nodes), np.asarray(properties).T


def _matrix(left, off, right):
    main = np.r_[left, 0.0]
    main[1:] += right
    return diags([off, main, off], [-1, 0, 1], format="csc")


def solve(model):
    fields(model, "analysis units length drainRadius rings waterWeight stages")
    if model.get("units") != "SI" or model.get("analysis") != "radial_consolidation":
        raise ValueError("Require SI radial_consolidation")
    layers = model.get("stages")
    if not isinstance(layers, list) or not 1 <= len(layers) <= 100:
        raise ValueError("Expected 1..100 stages")
    L = number(model, "length", lo=1.0e-6)
    gamma = number(model, "waterWeight", 9810, lo=1)
    r, (modulus, k, alpha, storage) = _mesh(model)
    x = r[:-1]
    h = np.diff(r)
    if min(h) <= 0:
        raise ValueError("Invalid radial spacing")
    # Exact 2πr-weighted P1 integrals normalized by the loaded annulus area.
    b = 2 * h / ((r[-1] - r[0]) * (r[-1] + r[0]))
    area = b * (x + h / 2)
    E = float(area @ modulus)
    g = np.r_[alpha * b * (x / 2 + h / 6), 0.0]
    g[1:] += alpha * b * (x / 2 + h / 3)
    store = b * storage
    S = _matrix(
        store * (x / 3 + h / 12), store * (x / 6 + h / 12), store * (x / 3 + h / 4)
    )
    conduct = area * k / (gamma * h * h)
    K = _matrix(conduct, -conduct, conduct)
    p = np.zeros_like(r)
    strain = 0.0
    t = 0.0
    results = []
    snapshots = []
    for stage, s in enumerate(layers, 1):
        fields(s, "load drainPressure seconds steps")
        load = number(s, "load", lo=0)
        drain = number(s, "drainPressure", 0)
        steps = integer(s, "steps", 10, 1, 10000)
        if (len(results) + steps) * len(r) > 2.0e6 or len(results) + steps > 20000:
            raise ValueError("Exceeded radial step budget")
        dt = number(s, "seconds", lo=1.0e-6) / steps
        matrix = S + dt * K
        # Eliminate pressure in the scalar plate equation. The tridiagonal
        # factorization and unit strain response are reused throughout a stage.
        solver = splu(matrix[1:, 1:].tocsc())
        coupling = solver.solve(g[1:])
        stiffness = E + g[1:] @ coupling
        drain_load = matrix[1:, 0].toarray().ravel() * drain
        for step in range(steps):
            # Solve for increment to retain precision under long constant holds.
            base = solver.solve((S @ p)[1:] - drain_load)
            delta = (load - E * strain - g[0] * drain - g[1:] @ base) / stiffness
            current = np.r_[drain, base + coupling * delta]
            elastic = S @ (current - p)
            released = g * delta
            water = released - elastic - dt * (K @ current)
            strain += delta
            t += dt
            pressure_force = float(g @ current)
            stress_error = float(load - E * strain - pressure_force)
            mass_error = float(water[1:].sum() * L)
            scale = max(
                abs(delta),
                np.linalg.norm(elastic, 1),
                abs(load) / E,
                abs(drain) / E,
                abs(strain),
                1.0e-9,
            )
            residual = max(
                abs(stress_error) / max(1.0, E * scale),
                np.linalg.norm(water[1:], 1) / scale,
            )
            if not np.isfinite(residual) or residual > 1.0e-7:
                raise ValueError(
                    f"Radial balance failure stage {stage}, step {step + 1}, residual {residual}"
                )
            target = (load - g.sum() * drain) / E
            results.append(
                dict(
                    stage=stage,
                    time=t,
                    settlement=float(strain * L),
                    degree=float(strain / target) if target else None,
                    meanEffective=float(E * strain),
                    pressureForce=pressure_force,
                    drainage=float(water[0] * L),
                    imbalance=mass_error,
                    equilibrium=stress_error,
                    residual=float(residual),
                )
            )
            p = current
        snapshots.append(dict(stage=stage, time=t, pressure=p.tolist()))
    digest = hashlib.sha256(
        json.dumps(
            model, sort_keys=True, allow_nan=False, separators=(",", ":")
        ).encode()
    ).hexdigest()
    result = dict(
        units="SI",
        analysis="radial_consolidation",
        formulation="Axisymmetric equal-strain P1",
        history=results,
        radius=r.tolist(),
        profiles=snapshots,
        converged=True,
        provenance=dict(
            solver="GeoFlow mechanics/radial/1",
            input_sha256=digest,
            calculatedUTC=datetime.now(timezone.utc).isoformat(),
        ),
    )
    json.dumps(result, allow_nan=False)
    return result
