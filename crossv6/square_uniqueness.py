"""Numerical branch diagnostics for the H27 rocking experiment (kN, mm, J)."""

import json
from pathlib import Path

import numpy as np

from .square_bounds import constraints
from .square_faces import face_map
from .square_friction import conic
from .square_newton import surface


def run(mesh, **options):
    states = {}

    def capture(name, target, u, f):
        states[name] = (target, u, f)

    rows = conic(mesh, 2, observe=capture, **options)
    return rows, states


def compare(a, b, *, fixed=False):
    rows = []
    for left, right in zip(a[0], b[0], strict=True):
        name = left["stage"]
        if name != right["stage"]:
            raise ValueError("Stage mismatch")
        target, u, f = a[1][name]
        other, v, g = b[1][name]
        if fixed and not np.array_equal(target, other):
            raise ValueError("History mismatch")
        rows.append(
            {
                "stage": name,
                "retries": sum(
                    c["retry"] is not None
                    for row in (left, right)
                    for c in row["continuation"]
                ),
                **{
                    k: abs(left[k] - right[k])
                    for k in ("shear_kN", "normal_kN", "moment_kNm", "work_J")
                },
                "shearSpreadFraction": float(
                    abs((f - g).reshape(-1, 3)[:, 1:]).max()
                    / max(1e-12, abs(f.reshape(-1, 3)[:, 1:]).max())
                ),
                "controlShear_kN": float(abs((f - g).reshape(-1, 3)[:, 1:]).max()),
                "controlForce_kN": float(abs(f - g).max()),
                "controlDisplacement_mm": float(abs(u - v).max()),
                "target_mm": float(abs(target - other).max()),
                "maxConeResidual": max(left["coneResidual"], right["coneResidual"]),
                "maxEquilibrium_kN": max(left["residual_kN"], right["residual_kN"]),
            }
        )
    return {
        "stages": rows,
        "max": {k: max(r[k] for r in rows) for k in rows[0] if k != "stage"},
    }


def check_repeatability(result):
    if not result["max"]["shearSpreadFraction"] < 0.001:
        raise ValueError(f"Local shear sensitivity {result}")
    for k in (
        "shear_kN",
        "normal_kN",
        "moment_kNm",
        "work_J",
        "controlDisplacement_mm",
    ):
        value = result["max"][k]
        if not np.isfinite(value) or value > 1e-7:
            raise ValueError(f"Branch sensitivity in {k}: {value}")


def sticking_witness(A, state, mu=0.1):
    # Construct two admissible x shear distributions at fixed displacement.
    target, u, f = state
    t = f.reshape(-1, 3)[:, 1:]
    slack = mu * f[::3] - np.linalg.norm(t, axis=1)
    slip = np.linalg.norm((u - target)[:, 1:], axis=1)
    stick = (slack > 1e-6) & (slip < 1e-11)
    M = A[stick]
    if not len(M):
        raise ValueError("No strict sticking controls")
    U, s, _ = np.linalg.svd(M, full_matrices=True)
    rank = int(np.sum(s > 1e-10))
    if rank == len(M):
        raise ValueError("No redundant sticking controls")
    # Move both ways in the kernel of M.T using at most half the cone margin.
    direction = U[:, rank]
    delta = np.zeros(len(A))
    delta[stick] = direction * (0.5 / np.max(abs(direction) / slack[stick]))
    transfer = float(abs(A.T @ delta).max())
    if transfer > 1e-12 or abs(delta).max() < 1e-8 or abs(delta.sum()) > 1e-12:
        raise ValueError("Invalid shear perturbation")
    for sign in (-1, 1):
        trial = t.copy()
        trial[:, 0] += sign * delta
        if np.any(np.linalg.norm(trial[stick], axis=1) > mu * f[::3][stick]):
            raise ValueError("Witness outside friction cone")
    return {
        "strictStick": len(M),
        "rank": rank,
        "nullity": len(M) - rank,
        "maxLocalSeparation_kN": float(2 * abs(delta).max()),
        "maxNodalChangePerSign_kN": transfer,
        "maxSlip_mm": float(slip[stick].max()),
    }


def study():
    mesh = surface(2, coordinates=True)
    direct = run(mesh, levels=0)
    frozen = {k: v[0] for k, v in direct[1].items()}
    alternate = run(mesh, beta=10, levels=0)
    same = run(mesh, beta=10, levels=0, frozen=frozen)
    witness = compare(direct, same, fixed=True)
    x, _, z = mesh
    A = constraints(x, z, face_map(x, z)[0], 2, True).toarray()
    ranks = []
    for name, (_, _, force) in direct[1].items():
        active = A[force[::3] > 1e-8]
        rank = int(np.linalg.matrix_rank(active, tol=1e-10))
        ranks.append(
            {
                "stage": name,
                "active": len(active),
                "rank": rank,
                "leftNullity": len(active) - rank,
            }
        )
    report = {
        "designApproval": False,
        "globalUniquenessEstablished": False,
        "directHistory": compare(direct, alternate),
        "directFixedTargets": witness,
        "directNormalMap": ranks,
    }
    ref = run(mesh)
    report["selectedLevel1Witness"] = sticking_witness(A, ref[1]["level-1"])
    for label, kwargs in [
        ("beta10", {"beta": 10}),
        ("cold10", {"beta": 10, "cold": True}),
        ("extraLevel", {"levels": 7}),
    ]:
        diff = compare(ref, run(mesh, **kwargs))
        print(label, diff["max"], flush=True)
        report[label] = diff
        check_repeatability(diff)
    return report


def fine_check():
    fine = surface(3, coordinates=True)
    diff = compare(run(fine), run(fine, beta=10))
    check_repeatability(diff)
    return diff


if __name__ == "__main__":
    out = Path("runs/v7-square-uniqueness.json")
    out.parent.mkdir(exist_ok=True)
    from concurrent.futures import ProcessPoolExecutor

    with ProcessPoolExecutor(max_workers=1) as pool:
        future = pool.submit(fine_check)
        report = study()
        report["n3Beta10"] = future.result()
    out.write_text(json.dumps(report, indent=2, allow_nan=False))
    print(out, "PASS")
