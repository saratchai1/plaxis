"""Independent constrained Biot reference in SI. No GeoFlow assembly or solver imports."""

import math

import numpy as np
from scipy.linalg import cholesky_banded, cho_solve_banded
from skfem import Basis, ElementLineP2, MeshLine, asm
from skfem.models.poisson import laplace, mass, unit_load


def _fields(item, expected):
    if type(item) is not dict or set(item) != set(expected.split()):
        raise ValueError(f"Expected exactly {expected}")


def _range(x, lo, hi, *, integer=False):
    valid_type = type(x) is int if integer else type(x) in (int, float)
    if not valid_type or not lo <= x <= hi:
        raise ValueError(f"Expected a finite value in [{lo}, {hi}]")
    return x


def _check(m, space, time):
    if type(m) is not dict or m.get("mode") not in ("plane_strain", "3d"):
        raise ValueError("Confined plane strain or 3D only")
    three = m["mode"] == "3d"
    _fields(
        m, "units analysis mode width nx layers stages" + (" depth nz" if three else "")
    )
    if m["units"] != "SI" or m["analysis"] != "site":
        raise ValueError("Expected a site model in SI units")
    _range(m["width"], 0.01, 10000)
    _range(m["nx"], 1, 40, integer=True)
    if three:
        _range(m["depth"], 0.01, 10000)
        _range(m["nz"], 1, 12, integer=True)
    _range(space, 1, 16, integer=True)
    _range(time, 1, 32, integer=True)
    for name, limit in (("layers", 12), ("stages", 24)):
        if type(m[name]) is not list or not 1 <= len(m[name]) <= limit:
            raise ValueError(f"Invalid {name}")
    for layer in m["layers"]:
        _fields(layer, "thickness cells E nu k storage alpha")
        _range(layer["cells"], 1, 160, integer=True)
        _range(layer["thickness"], 0.001, 1000)
        _range(layer["E"], 1e3, 1e12)
        _range(layer["nu"], 0, 0.49)
        _range(layer["k"], 1e-14, 0.1)
        _range(layer["storage"], 0, 0.001)
        if _range(layer["alpha"], 0, 1) == 0:
            raise ValueError("Positive Biot coefficient required")
    for stage in m["stages"]:
        _fields(stage, "duration steps surcharge")
        _range(stage["steps"], 1, 1000, integer=True)
        _range(stage["duration"], 1, 1e11)
        _range(stage["surcharge"], 0, 1e9)
    nt = sum(s["steps"] for s in m["stages"])
    ndof = 2 * space * sum(layer["cells"] for layer in m["layers"]) + 1
    if nt > 1500 or ndof * nt * time > 8_000_000:
        raise ValueError("Reference work budget exceeded")


def _forms(layers, space):
    # A common interface node enforces pressure continuity. Each layer has
    # its own element interval, constant coefficients and integration weights.
    edges = [0.0]
    for layer in layers:
        # Cluster near each interface and the drain. Grading derivative lies in [0.5, 1.5].
        xi = np.linspace(0.0, 1.0, layer["cells"] * space + 1)[1:]
        grade = xi - np.sin(2 * np.pi * xi) / (4 * np.pi)
        edges.extend(edges[-1] + layer["thickness"] * grade)
    basis = Basis(MeshLine(np.array(edges)), ElementLineP2(), intorder=5)
    capacity = diffusion = 0
    loading = np.zeros(basis.N)
    compliance = 0.0
    start = 0
    for layer in layers:
        stop = start + layer["cells"] * space
        local = basis.with_elements(np.arange(start, stop))
        nu = layer["nu"]
        inv_m = (1 + nu) * (1 - 2 * nu) / (layer["E"] * (1 - nu))
        alpha = layer["alpha"]
        capacity += (layer["storage"] + alpha**2 * inv_m) * asm(mass, local)
        diffusion += (layer["k"] / 9810.0) * asm(laplace, local)
        loading += alpha * inv_m * asm(unit_load, local)
        compliance += inv_m * layer["thickness"]
        start = stop
    order = np.argsort(basis.doflocs[0])
    return (
        capacity[order, :][:, order],
        diffusion[order, :][:, order],
        loading[order],
        compliance,
    )


def reference(model, *, space=2, time=1):
    """One P2 solve per step. Return the last state of each nominal time interval."""
    _check(model, space, time)
    cap, flow, load, compliance = _forms(model["layers"], space)
    area = model["width"] * model.get("depth", 1.0)
    p = np.zeros(len(load))
    surcharge = elapsed = outflow = worst = mass_error = 0.0
    history = []
    for index, stage in enumerate(model["stages"], 1):
        q = stage["surcharge"]
        dt = stage["duration"] / (time * stage["steps"])
        matrix = cap + dt * flow
        free = matrix[:-1, :-1]  # The drained top pressure remains zero.
        # Quadratic line elements, with DOF in height order, give two subdiagonals.
        band = np.zeros((3, len(p) - 1))
        for k in range(min(3, band.shape[1])):
            band[k, : band.shape[1] - k] = free.diagonal(-k)
        factor = cholesky_banded(band, lower=True)
        scale = abs(matrix)
        for j in range(stage["steps"]):
            for _ in range(time):
                dq = q - surcharge
                rhs = cap @ p + load * dq
                old = p
                p = np.zeros_like(old)
                p[:-1] = cho_solve_banded((factor, True), rhs[:-1])
                r = matrix @ p - rhs
                residual = max(abs(r[:-1])) / max(max(scale @ abs(p) + abs(rhs)), 1e-30)
                # The negative reaction at the prescribed pressure is water leaving.
                volume = -area * r[-1]
                outflow += volume
                change = area * ((cap @ (p - old)).sum() - load.sum() * dq)
                defect = abs(change + volume)
                if not (
                    math.isfinite(outflow)
                    and math.isfinite(defect)
                    and residual < 1e-9
                    and defect < 1e-10 * max(1.0, area * compliance * max(q, surcharge))
                ):
                    raise ArithmeticError(
                        "P2 reference failed equilibrium or water balance"
                    )
                worst = max(worst, residual)
                mass_error = max(mass_error, defect)
                surcharge = q
            settlement = compliance * q - load @ p
            if not math.isfinite(settlement):
                raise ArithmeticError("Nonfinite reference settlement")
            history.append(
                dict(
                    time=elapsed + stage["duration"] * (j + 1) / stage["steps"],
                    stage=index,
                    surcharge=q,
                    pressure=float(p[0]),
                    settlement=float(settlement),
                    cumulativeOutflow=float(outflow),
                )
            )
        elapsed += stage["duration"]
    return dict(
        history=history,
        dof=len(p),
        maxResidual=float(worst),
        maxWaterDefect_m3=float(mass_error),
    )


def modal_reference(model, *, space=2):
    """Exact time propagation for a finite graded P2 mesh, with constant stage loads."""
    from scipy.linalg import eigh

    _check(model, space, 1)
    ndof = 2 * space * sum(layer["cells"] for layer in model["layers"])
    if ndof > 512:
        raise ValueError("Dense modal check exceeds 512 free DOF")
    cap, flow, load, compliance = _forms(model["layers"], space)
    M = cap[:-1, :-1].toarray()
    K = flow[:-1, :-1].toarray()
    rates, modes = eigh(K, M)
    rhs = (M @ modes) * rates
    residual = np.max(abs(K @ modes - rhs)) / max(np.max(abs(rhs)), 1e-30)
    orthogonality = np.max(abs(modes.T @ M @ modes - np.eye(ndof)))
    if not (np.min(rates) > 0 and residual < 1e-9 and orthogonality < 1e-9):
        raise ArithmeticError("Unresolved P2 diffusion modes")
    # Project the load jump, then propagate modes through every stage.
    increment = modes.T @ load[:-1]
    storage = np.asarray(cap[:, :-1].sum(axis=0)).ravel() @ modes
    area = model["width"] * model.get("depth", 1.0)
    z = np.zeros(ndof)
    previous = elapsed = 0.0
    history = []
    for stage, s in enumerate(model["stages"], 1):
        q = s["surcharge"]
        z += increment * (q - previous)
        decay = np.exp(-rates * (s["duration"] / s["steps"]))
        for j in range(1, s["steps"] + 1):
            z *= decay
            p_base = modes[0] @ z
            settlement = q * compliance - increment @ z
            volume = area * (q * load.sum() - storage @ z)
            if not np.all(np.isfinite([p_base, settlement, volume])):
                raise ArithmeticError("Invalid modal history")
            history.append(
                dict(
                    time=elapsed + s["duration"] * j / s["steps"],
                    stage=stage,
                    surcharge=q,
                    pressure=float(p_base),
                    settlement=float(settlement),
                    cumulativeOutflow=float(volume),
                )
            )
        previous = q
        elapsed += s["duration"]
    return dict(
        history=history,
        freeDOF=ndof,
        eigenResidual=float(residual),
        orthogonalityError=float(orthogonality),
    )
