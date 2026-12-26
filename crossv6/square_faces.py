"""Tensor quadratic punch faces. All lengths in metres, forces in newtons."""

import numpy as np


def face_map(x, z):
    """Return global Lagrange-to-Bernstein map and local control indices."""
    a, i = np.unique(np.round(x, 13), return_inverse=True)
    b, j = np.unique(np.round(z, 13), return_inverse=True)
    order = j * len(a) + i
    if not np.array_equal(np.sort(order), np.arange(len(a) * len(b))):
        raise ValueError("Incomplete tensor footprint")

    def transform(axis):
        if (
            len(axis) < 3
            or len(axis) % 2 == 0
            or not np.allclose(
                axis[1::2], (axis[:-1:2] + axis[2::2]) / 2, atol=1e-12, rtol=0
            )
        ):
            raise ValueError("Expected quadratic midpoint nodes")
        T = np.eye(len(axis))
        for mid in range(1, len(axis), 2):
            T[mid, mid - 1 : mid + 2] = [-0.5, 2.0, -0.5]
        return T

    T = np.kron(transform(b), transform(a))[np.ix_(order, order)]
    grid = np.argsort(order).reshape(len(b), len(a))
    faces = np.array(
        [
            grid[j : j + 3, i : i + 3]
            for j in range(0, len(b) - 1, 2)
            for i in range(0, len(a) - 1, 2)
        ]
    )
    return T, faces


def control_system(x, C, T):
    """Map displacements by B, and dual forces by B transpose to preserve work."""
    B = np.kron(T, np.eye(3))
    return T @ x, B @ C @ B.T


def minimum(coeff, tol=1e-9):
    """Enclose the global minimum of biquadratic patches by midpoint subdivision."""
    tiles = np.asarray(coeff, dtype=float)
    if (
        tiles.ndim != 3
        or tiles.shape[1:] != (3, 3)
        or not len(tiles)
        or not np.isfinite(tiles).all()
        or not np.isfinite(tol)
        or tol <= 0
    ):
        raise ValueError("Invalid biquadratic faces or tolerance")
    left = np.array([[1.0, 0, 0], [0.5, 0.5, 0], [0.25, 0.5, 0.25]])
    halves = (left, left[::-1, ::-1])
    upper = np.inf
    for _ in range(24):
        lower = min(upper, float(tiles.min()))
        upper = min(upper, float(tiles[:, ::2, ::2].min()))
        if upper - lower <= tol:
            return lower, upper
        tiles = tiles[tiles.min(axis=(1, 2)) < upper]
        if len(tiles) > 50000:
            raise ValueError("Subdivision budget exceeded")
        tiles = np.concatenate([A @ tiles @ B.T for A in halves for B in halves])
    raise ValueError("Unresolved minimum gap")


def audit(
    mesh,
    steps=8,
    *,
    controls=True,
    split=0,
    tilt=0.006,
    capture=None,
    mu=0.1,
    subdivisions=1,
    split_reverse=False,
    finish=None,
):
    """Check each accepted state in the original physical nodal basis."""
    from .square_newton import trace
    from .square_path import increments

    x, C, z = mesh
    T, faces = face_map(x, z)
    system = control_system(x, C, T) if controls else (x, C)
    previous = np.zeros((len(x), 3))
    previous_control = np.zeros(len(x))
    imposed = np.zeros_like(previous)
    last_gap = np.zeros(len(x))
    last_slope = 0.0
    ext = energy = 0.0
    changes = []
    checks = []

    def check(name, gap, trial, position, end):
        nonlocal previous, previous_control, imposed, last_gap, last_slope, ext, energy
        f = trial.reshape(-1, 3)
        nodal = T.T @ f if controls else f
        u = (C @ nodal.ravel()).reshape(-1, 3)
        target = np.column_stack(
            (end[0] + x * end[2], np.full(len(x), end[1]), np.zeros(len(x)))
        )
        physical_gap = u[:, 0] - target[:, 0]
        coefficients = T @ physical_gap
        if not np.allclose(
            coefficients if controls else physical_gap, gap, atol=1e-12, rtol=0
        ):
            raise ValueError("Inconsistent contact kinematics")
        if not np.allclose(nodal.sum(axis=0), f.sum(axis=0), atol=1e-7, rtol=0):
            raise ValueError("Force transfer failed")
        if abs(x @ nodal[:, 0] - system[0] @ f[:, 0]) > 1e-7:
            raise ValueError("Moment transfer failed")
        # Half-model factor 2 cancels trapezoidal quadrature factor 1/2.
        ext += float(np.sum((previous + nodal) * (target - imposed)))
        energy = float(np.sum(nodal * u))
        if abs(energy - np.sum(f * position)) > 1e-8:
            raise ValueError("Virtual work transfer failed")
        low, high = minimum(coefficients[faces])
        if controls and low < -1e-11:
            raise ValueError(f"Face penetration at {name}")
        opening = (last_gap <= 1e-10) & (gap > 1e-10) & (previous_control > 1e-6)
        closing = (last_gap > 1e-10) & (f[:, 0] > 1e-6)
        if opening.any() or closing.any():
            changes.append(
                {
                    "stage": name,
                    "fromSlope": float(last_slope),
                    "toSlope": float(end[2]),
                    "open": int(opening.sum()),
                    "close": int(closing.sum()),
                }
            )
        checks.append(
            {
                "stage": name,
                "slope": float(end[2]),
                "lower_m": low,
                "upper_m": high,
                "nodalMin_m": float(physical_gap.min()),
            }
        )
        if capture is not None:
            capture(name, end, gap, f, position)
        previous, imposed, last_gap, last_slope = nodal, target, gap, end[2]
        previous_control = f[:, 0]

    rows = trace(
        system,
        increments(32, steps, tilt),
        mu=mu,
        split=split,
        observe=check,
        split_open=True,
        split_reverse=split_reverse,
        finish=finish,
        subdivisions=subdivisions,
    )
    work = sum(row["dissipation_J"] for row in rows)
    if (
        not np.isfinite([ext, energy, work]).all()
        or (work <= 0 and mu > 0)
        or work < -1e-9
        or energy < -1e-9
    ):
        raise ValueError("Invalid energy ledger")
    peak = next(
        row for row in rows if row["stage"] == ("tip" if tilt else "forward-32")
    )
    return {
        "steps": steps,
        "split": split,
        "controls": controls,
        "states": len(checks),
        "worst": min(checks, key=lambda row: row["lower_m"]),
        "peakNormal_N": peak["normal_N"],
        "peakMoment_Nm": peak["normalMoment_Nm"],
        "peakShear_N": peak["shearX_N"],
        "residualMoment_Nm": rows[-1]["normalMoment_Nm"],
        "externalTrapezoid_J": ext,
        "finalElastic_J": energy,
        "dissipation_J": work,
        "workDifference_J": ext - energy - work,
        "events": changes,
        "checks": checks,
    }


def study():
    from .square_newton import surface

    results = []
    for n in (2, 3, 4, 5):
        mesh = surface(n, coordinates=True)
        original = audit(mesh, controls=False)
        corrected = [audit(mesh, v) for v in (8, 16, 32)]
        cycle = audit(mesh, tilt=0.0)
        local = [audit(mesh, split=k) for k in (4, 8)] if n == 3 else []
        print(n, original["worst"], corrected[-1]["peakMoment_Nm"], flush=True)
        results.append(
            {
                "n": n,
                "original": original,
                "rocking": corrected,
                "cycle": cycle,
                "local": local,
            }
        )
    return results


if __name__ == "__main__":
    import json
    from pathlib import Path

    result = study()
    out = Path("runs/v7-square-faces.json")
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    print(out, "PASS")
