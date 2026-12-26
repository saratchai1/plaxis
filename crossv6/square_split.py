"""Independent projected contact iteration on the same elastic surface (SI)."""

import numpy as np

from .square_faces import control_system, face_map
from .square_newton import trace
from .square_path import increments


def solve(mesh, path, mu=0.1, limit=5000):
    x, C, z = mesh
    T, _ = face_map(x, z)
    B = np.kron(T, np.eye(3))
    H = B @ C @ B.T
    # Scale each triplet together, preserving the Coulomb disk.
    scale = np.repeat(1 / np.sqrt(H.diagonal().reshape(-1, 3).max(axis=1)), 3)
    fixed = H.diagonal() == 0
    G = scale[:, None] * H * scale
    R = np.linalg.inv(np.eye(len(G)) + G)
    q = np.zeros(len(G))
    u = np.zeros((len(x), 3))
    last = 0.0
    for name, depth, travel, slope in path:
        demand = u.copy()
        demand[:, 0] = T @ (depth + x * slope)
        demand[:, 1] += travel - last
        b = demand.ravel() * scale
        for i in range(limit):
            linear = G @ q
            v = q + b - linear
            v[fixed] = 0.0
            v = v.reshape(-1, 3)
            p = np.maximum(v[:, 0], 0.0)
            t = v[:, 1:]
            t *= np.minimum(1.0, mu * p / np.maximum(np.linalg.norm(t, axis=1), 1e-30))[
                :, None
            ]
            v[:, 0] = p
            if abs((v.ravel() - q) * scale).max() < 1e-8:
                break
            q += 1.4 * (R @ (v.ravel() + linear) - q)
        else:
            raise ValueError(f"Projection budget at {name}")
        f = q * scale
        u = (B @ (C @ (B.T @ f))).reshape(-1, 3)
        slip = u[:, 1:] - demand[:, 1:]
        gap = u[:, 0] - demand[:, 0]
        p = f[::3]
        t = f.reshape(-1, 3)[:, 1:]
        loss = -np.sum(t * slip, axis=1)
        if (
            not np.isfinite(u).all()
            or gap.min() < -1e-10
            or p.min() < -1e-7
            or abs(p * gap).max() > 1e-8
            or np.any(np.linalg.norm(t, axis=1) > mu * p + 1e-7)
            or abs(loss - mu * p * np.linalg.norm(slip, axis=1)).max() > 1e-8
        ):
            raise ValueError(f"Inadmissible independent state at {name}")
        last = travel
        yield name, f.copy(), float(2 * loss.sum()), i + 1


def compare(mesh, tilt):
    x, C, z = mesh
    T, _ = face_map(x, z)
    path = list(increments(32, 8, tilt))
    forces = []

    def capture(name, gap, f, u, end):
        forces.append(f.copy())

    rows = trace(control_system(x, C, T), path, observe=capture)
    errors = []
    for row, expected, (name, f, work, it) in zip(
        rows, forces, solve(mesh, path), strict=True
    ):
        if row["stage"] != name:
            raise ValueError("Wrong stage")
        errors.append([abs(expected - f).max(), abs(row["dissipation_J"] - work), it])
    force, work, iterations = np.max(errors, axis=0)
    if force > 1e-4 or work > 1e-6:
        raise ValueError(f"Independent mismatch {force} N, {work} J")
    return {
        "stages": len(rows),
        "maxForce_N": float(force),
        "maxWork_J": float(work),
        "maxIterations": int(iterations),
    }
