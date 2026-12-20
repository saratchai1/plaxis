"""Symmetry reductions for layered periodic slope and rigid-plate plane strain."""

from datetime import datetime, timezone
import json
import hashlib
import numpy as np
from scipy.sparse.linalg import splu
from . import assemble
from mechanics.checks import fields, number, integer


def _pair(w):
    return np.r_[w, 0.0] + np.r_[0.0, w]


def _mesh(model, mode):
    layers = model.get("layers")
    if not isinstance(layers, list) or not 1 <= len(layers) <= 100:
        raise ValueError("Expected a nonempty sequence of layers")
    lengths = []
    props = []
    for layer in layers:
        fields(
            layer,
            "length cells E nu "
            + (
                "unitWeight waterWeight cohesion friction"
                if mode == "slope"
                else "k storage alpha"
            ),
        )
        n = integer(layer, "cells", 40, 1, 5000)
        if len(lengths) + n > 5000:
            raise ValueError("Excessive layer mesh")
        lengths.extend([number(layer, "length", lo=1.0e-6) / n] * n)
        E = number(layer, "E", lo=1.0)
        nu = number(layer, "nu", lo=0, hi=0.4999)
        G = E / (2 * (1 + nu))
        if mode == "slope":
            unit = number(layer, "unitWeight", lo=1)
            other = [
                unit,
                number(layer, "waterWeight", 0, 0, unit),
                number(layer, "cohesion", lo=0),
                number(layer, "friction", lo=0, hi=1.56),
            ]
        else:
            other = [
                number(layer, "k", lo=1.0e-18),
                number(layer, "storage", 0, 0),
                number(layer, "alpha", 1, 0, 1),
            ]
        props.extend([[G, 2 * G * nu / (1 - 2 * nu), *other]] * n)
    return np.array(lengths), np.array(props).T


def _slope(m, h, props):
    beta = number(m, "inclination", lo=1e-5, hi=1.56)
    G, lam, unit, water, c, phi = props
    h = h * np.cos(beta)
    depth = np.r_[0.0, np.cumsum(h)]

    def gravity(modulus, body):
        stiffness = modulus / h
        K = assemble(stiffness, -stiffness)
        f = _pair(h * body / 2)
        u = np.r_[splu(K[:-1, :-1].tocsc()).solve(f[:-1]), 0.0]
        r = K @ u - f
        err = max(np.linalg.norm(r[:-1], 1), abs(r[-1] + f.sum())) / max(1.0, f.sum())
        if err > 1.0e-7:
            raise ValueError(f"Gravity force imbalance {err}")
        return u, -np.diff(u) * stiffness, float(-r[-1]), float(err)

    u, sigma, normal, er = gravity(lam + 2 * G, (unit - water) * np.cos(beta))
    v, tau, shear, es = gravity(G, unit * np.sin(beta))
    # Zero dilatancy steady shear in the slope frame requires equal in-plane
    # normal stresses. Check the principal Mohr-Coulomb envelope at each cell.
    tan = np.tan(phi)

    def margin(f):
        return (c + sigma * tan) / np.hypot(f, tan) - abs(tau)

    low = 0.0
    high = 1.0
    while margin(high).min() > 0:
        high *= 2.0
        if high > 1.0e12:
            raise ValueError("Strength reduction failed to bracket")
    for _ in range(60):
        mid = (low + high) / 2
        if margin(mid).min() > 0:
            low = mid
        else:
            high = mid
    critical = int(np.argmin(margin(high)))
    return dict(
        formulation="Periodic P1 normal and shear, zero-dilation steady flow",
        depth=depth.tolist(),
        normalDisplacement=u.tolist(),
        shearDisplacement=v.tolist(),
        effective=sigma.tolist(),
        shear=tau.tolist(),
        pressure=np.r_[0.0, np.cumsum(water * h * np.cos(beta))].tolist(),
        baseNormal=normal,
        baseShear=shear,
        factor=float(low),
        bracket=[low, high],
        criticalElement=critical,
        residual=max(er, es),
    )


def _plate(m, h, props):
    G, lam, k, storage, alpha = props
    height = number(m, "height", lo=1.0e-6)
    water = number(m, "waterWeight", 9810, lo=1.0)
    stages = m.get("stages")
    if not isinstance(stages, list) or not 1 <= len(stages) <= 100:
        raise ValueError("Expected 1..100 plate stages")
    # Eliminate P2 horizontal displacement via zero lateral total traction.
    D = lam + 2 * G
    half = h.sum()
    E = (D - lam**2 / D) @ h / half
    g = _pair(alpha * (1 - lam / D) * h / (2 * half))
    b = h * (storage + alpha**2 / D) / (6 * half)
    S = assemble(2 * b, b)
    k = k / (water * h * half)
    K = assemble(k, -k)
    p = np.zeros(len(h) + 1)
    states = []
    t = 0.0
    strain = 0.0
    count = 0
    for index, stage in enumerate(stages, 1):
        fields(stage, "load seconds steps")
        q = number(stage, "load", lo=0)
        n = integer(stage, "steps", 100, 1, 20000)
        count += n
        if count * len(p) > 3.0e6:
            raise ValueError("Plate calculation exceeds budget")
        dt = number(stage, "seconds", lo=1.0e-6) / n
        # Unit vertical strain response and horizontal pressure correction.
        solver = splu((S + dt * K)[:-1, :-1].tocsc())
        response = solver.solve(g[:-1])
        stiffness = E + g[:-1] @ response
        worst = 0.0
        water_out = 0.0
        imbalance = 0.0
        for _ in range(n):
            base = solver.solve((S @ p)[:-1])
            de = (q - E * strain - g[:-1] @ base) / stiffness
            current = np.r_[base + de * response, 0.0]
            stored = S @ (current - p)
            residual = g * de - stored - dt * (K @ current)
            p = current
            strain += de
            water_out += residual[-1] * height
            imbalance += residual[:-1].sum() * height
            scale = max(
                abs(de), np.linalg.norm(stored, 1), abs(strain), abs(q / E), 1.0e-9
            )
            err = max(
                abs(E * strain + g @ p - q) / max(E * scale, 1),
                np.linalg.norm(residual[:-1], 1) / scale,
            )
            if not np.isfinite(err) or err > 1.0e-7:
                raise ValueError(f"Stage {index} coupled imbalance {err}")
            worst = max(err, worst)
        horizontal = (-alpha * 0.5 * (p[:-1] + p[1:]) - lam * strain) / D
        t += n * dt
        states.append(
            dict(
                stage=index,
                time=t,
                pressure=p.tolist(),
                strain=float(strain),
                settlement=float(strain * height),
                lateralDisplacement=np.r_[0.0, -np.cumsum(h * horizontal)].tolist(),
                drainage=float(water_out),
                imbalance=float(imbalance),
                residual=float(worst),
            )
        )
    return dict(
        formulation="Rigid smooth plate plane strain, horizontal P2/P1 reduction",
        x=np.r_[0.0, np.cumsum(h)].tolist(),
        states=states,
    )


def solve(model):
    if (
        not isinstance(model, dict)
        or model.get("units") != "SI"
        or model.get("analysis") != "layer"
    ):
        raise ValueError("Expected SI layer model")
    mode = model.get("mode")
    if mode not in ("slope", "plate"):
        raise ValueError("Unsupported layer mode")
    fields(
        model,
        "units analysis mode layers "
        + ("inclination" if mode == "slope" else "height waterWeight stages"),
    )
    h, props = _mesh(model, mode)
    result = (_slope if mode == "slope" else _plate)(model, h, props)
    digest = hashlib.sha256(
        json.dumps(
            model, sort_keys=True, allow_nan=False, separators=(",", ":")
        ).encode()
    ).hexdigest()
    result.update(
        units="SI",
        analysis="layer",
        mode=mode,
        converged=True,
        provenance=dict(
            solver="GeoFlow continuum/layers/1",
            input_sha256=digest,
            calculatedUTC=datetime.now(timezone.utc).isoformat(),
        ),
    )
    json.dumps(result, allow_nan=False)
    return result
