"""Independent conic Coulomb comparison for the synthetic square, kN and mm."""

import clarabel
import numpy as np
from scipy.sparse import csc_matrix, diags, eye, kron, triu

from .square_bounds import constraints
from .square_cone import Predictor, polish
from .square_faces import face_map, minimum
from .square_newton import surface
from .square_path import increments
from .square_traction import select


def conic(
    mesh,
    divisions=1,
    mu=0.1,
    steps=8,
    *,
    beta=100.0,
    levels=6,
    cold=False,
    observe=None,
    frozen=None,
):
    """Modified normal demand cancels cone dilatancy at the fixed point."""
    if not np.isfinite(mu) or mu <= 0 or divisions not in (1, 2):
        raise ValueError("Expected positive friction and one or two divisions")
    if type(levels) is not int or levels not in (0, 6, 7):
        raise ValueError("Expected direct solve or six/seven continuation levels")
    x, C, z = mesh
    T, faces = face_map(x, z)
    A = constraints(x, z, T, divisions, True)
    B = kron(A, eye(3), format="csc")
    mobile = C.diagonal() > 0
    K = np.linalg.inv(C[np.ix_(mobile, mobile)] * 1e6)
    count = A.shape[0]
    scale = np.tile([1.0, mu, mu], count)
    mat = (diags(scale) @ B[:, mobile]).toarray()
    compliance = C[np.ix_(mobile, mobile)]
    H = mat @ compliance @ mat.T * 1e6
    zt = np.zeros(3 * count)
    if divisions == 2:
        # Normal compliance in mm/kN is temporary. No tangential springs.
        schedule = 1e-3 * 0.5 ** np.arange(levels)
        D = np.diag(np.tile([1.0, 0.0, 0.0], count))
        predictor = Predictor(H + schedule[0] * D if levels else H, beta)
    else:
        settings = clarabel.DefaultSettings()
        settings.verbose = False
        settings.tol_gap_abs = settings.tol_gap_rel = settings.tol_feas = 1e-12
        settings.max_iter = 150
        cones = [clarabel.SecondOrderConeT(3) for _ in range(count)]
        solver = clarabel.DefaultSolver(
            triu(csc_matrix(K), format="csc"),
            np.zeros(len(K)),
            -diags(scale, format="csc") @ B[:, mobile],
            np.zeros(3 * count),
            cones,
            settings,
        )
    mapping = A.toarray() if divisions == 2 else None
    prev = np.zeros((count, 3))
    rows = []
    for name, d, _, slope in increments(32, steps, 0.006):
        target = (prev if frozen is None else frozen[name]).copy()
        target[:, 0] = A @ ((d + slope * x) * 1000)
        offset = -target.ravel() * scale
        if divisions == 2:
            seed, iterations, seed_status = predictor.start(
                offset, np.zeros_like(zt) if cold else zt
            )
            method = "projected"
        else:
            method = "Clarabel"
            slip = np.zeros(count)
            for iterations in range(1, 41):
                q = -target.copy()
                q[:, 0] += mu * slip
                solver.update(b=q.ravel() * scale)
                result = solver.solve()
                if result.status != clarabel.SolverStatus.Solved:
                    raise ValueError(
                        f"{name}: {result.status} in predictor {iterations}"
                    )
                u = (B[:, mobile] @ result.x).reshape(-1, 3)
                length = np.linalg.norm((u - target)[:, 1:], axis=1)
                if abs(slip - length).max() < 1e-7:
                    break
                slip = length
            else:
                raise ValueError(f"Friction iteration limit {name}")
            seed = result.z
        continuation = []
        try:
            if divisions == 2 and levels:
                for e in schedule:
                    old = seed
                    # A positive scaling of the dual cone preserves its zeros.
                    system = H + e * D
                    retry = None
                    try:
                        seed, it, r = polish(50 * system, 50 * offset, seed)
                    except ValueError as failure:
                        # Reproject at this compliance, without advancing history.
                        retry = {"failure": str(failure), "attempts": []}
                        for scale_beta in (100.0, 30.0):
                            restart, steps_used, status = Predictor(
                                system, scale_beta
                            ).start(offset, zt)
                            attempt = {
                                "beta": scale_beta,
                                "iterations": steps_used,
                                "status": status,
                            }
                            retry["attempts"].append(attempt)
                            try:
                                seed, it, r = polish(50 * system, 50 * offset, restart)
                                break
                            except ValueError as exc:
                                attempt["failure"] = str(exc)
                        else:
                            raise ValueError(
                                f"Continuation at {e} failed: {retry}"
                            ) from failure
                    continuation.append(
                        {
                            "compliance_mm_per_kN": float(e),
                            "iterations": it,
                            "residual": r,
                            "retry": retry,
                        }
                    )
                # Extrapolate the last two solutions to zero compliance.
                seed = 2 * seed - old
            zt, corrections, certificate = polish(H, offset, seed)
        except ValueError as exc:
            raise ValueError(f"{name}: {exc}") from exc
        f = zt * scale
        ux = compliance @ (mat.T @ zt) * 1e6
        u = (B[:, mobile] @ ux).reshape(-1, 3)
        delta = u - target
        # Postprocess only the reported traction. Retain the converged state
        # for warm starts and displacement history.
        selection = None
        if divisions == 2 and levels:
            f, selection = select(mapping, delta, f, mu, mobile[2::3])
        length = np.linalg.norm(delta[:, 1:], axis=1)
        p = f[::3]
        t = f.reshape(-1, 3)[:, 1:]
        loss = -np.sum(t * delta[:, 1:], axis=1)
        gap = delta[:, 0]
        nodal_gap = (C @ (B.T @ f) * 1e6)[::3] - (d + slope * x) * 1000
        low, _ = minimum((T @ nodal_gap)[faces], tol=1e-7)
        residual = abs(K @ ux - (B.T @ f)[mobile]).max()
        cone_violation = float(np.maximum(np.linalg.norm(t, axis=1) - mu * p, 0).max())
        dissipation_error = float(abs(loss - mu * p * length).max())
        complementarity = float(abs(p * gap).max())
        if (
            not np.isfinite(
                [residual, low, cone_violation, dissipation_error, complementarity]
            ).all()
            or not np.isfinite(u).all()
            or not np.isfinite(f).all()
            or residual > 1e-9
            or gap.min() < -1e-9
            or low < -2e-7
            or p.min() < -1e-9
            or complementarity > 1e-9
            or cone_violation > 1e-9
            or dissipation_error > 1e-9
        ):
            raise ValueError(
                f"{name} failed admissibility {gap.min()} {low} {abs(p * gap).max()} {abs(loss - mu * p * length).max()}"
            )
        rows.append(
            {
                "stage": name,
                "minimumNorm": selection,
                "continuation": continuation,
                "normal_kN": float(2 * p.sum()),
                "moment_kNm": float(2 * (A @ x) @ p),
                "work_J": float(2 * loss.sum()),
                "iterations": iterations,
                "status": "Converged",
                "maxConeViolation_kN": cone_violation,
                "maxDissipationError_J": dissipation_error,
                "maxComplementarity_J": complementarity,
                "predictor": method,
                "corrections": corrections,
                "coneResidual": certificate,
                "shear_kN": float(2 * t[:, 0].sum()),
                "predictorStatus": str(result.status)
                if divisions == 1
                else seed_status,
                "residual_kN": float(residual),
            }
        )
        if observe is not None:
            observe(name, target.copy(), u.copy(), f.copy())
        prev = u
    return rows


def study(levels=(2, 3)):
    from .square_review import record

    result = []
    for n in levels:
        mesh = surface(n, coordinates=True)
        original, _ = record(mesh, 8, 0.006)
        baseline = conic(mesh)
        refined = conic(mesh, 2)
        for a, b in zip(original, baseline, strict=True):
            if a["stage"] != b["stage"] or any(
                abs(a[k] - b[k]) > 1e-4
                for k in ("normal_kN", "moment_kNm", "shear_kN", "work_J")
            ):
                raise ValueError(f"Newton mismatch at {a['stage']}")
        result.append({"n": n, "baseline": baseline, "subdivided": refined})
    return result


if __name__ == "__main__":
    import json
    from pathlib import Path

    data = study()
    out = Path("runs/v7-square-friction.json")
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(data, indent=2, allow_nan=False))
    print(out, "PASS")
