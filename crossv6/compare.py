"""Run independent synthetic comparisons and write compact summaries."""

import argparse
import datetime
import hashlib
import json
from pathlib import Path
import platform
import subprocess
from time import perf_counter
import numpy as np
import scipy
from scipy.optimize import brentq
from scipy.integrate import quad
import skfem
from general import solve
from .problems import problems
from .reference import reference

ROOT = Path(__file__).resolve().parent


def compare(case, m):
    start = perf_counter()
    run = solve(m)
    split = perf_counter()
    if run["converged"] is not True:
        raise ValueError("GeoFlow rejected the solution")
    if m["analysis"] == "member":
        history = run["history"]
        actual = [r["displacement"][0] for r in history]
        residual = max(row["residual"] for row in history)
        elements = m["segments"]
        digest = run["provenance"]["input_sha256"]
        unit = "m"
    else:
        history = run["states"]
        obs = [r["observations"][0] for r in history]
        actual = [o["u"][1] if o["u"] is not None else o["pressure"] for o in obs]
        residual = max(row["relativeResidual"] for row in history)
        elements = len(run["mesh"]["elements"])
        digest = run["sha256"]
        unit = "Pa" if m["analysis"] == "seepage" else "m"
    ref, dofs, form, err = reference(m)
    end = perf_counter()
    if (
        ref.shape != (len(actual),)
        or not np.all(np.isfinite(ref))
        or not np.all(np.isfinite(actual))
    ):
        raise ValueError("Mismatched or nonfinite observations")
    peak = np.max(abs(ref))
    if not peak > 0:
        raise ValueError("Zero reference history")
    return dict(
        case=case,
        inputSHA256=digest,
        unit=unit,
        steps=len(actual),
        elements=elements,
        geoflow=actual[-1],
        reference=float(ref[-1]),
        referenceDOF=dofs,
        referenceElement=form,
        absFinalError=float(abs(actual[-1] - ref[-1])),
        normalizedMaxError=float(np.max(np.abs(actual - ref)) / peak),
        residualGeoFlow=residual,
        residualIndependent=err,
        seconds=[round(split - start, 5), round(end - split, 5)],
    )


def slope(n):
    """Dry Bishop, continuous geometry and adaptive integration vs legacy discrete slices."""
    config = dict(crest=5, length=16, ratio=2, sag=2, gamma=18, phi=30, slices=n)
    raw = subprocess.check_output(
        ["node", str(ROOT / "slope.mjs"), json.dumps(config)], text=True, timeout=20
    )
    actual = json.loads(raw)
    h, L = config["crest"], config["length"]
    angle = np.arctan2(h, L)
    radius = (h * h + L * L) / (8 * config["sag"]) + config["sag"] / 2
    offset = radius - config["sag"]
    x0 = L / 2 - offset * np.sin(angle)
    y0 = h / 2 + offset * np.cos(angle)
    t = np.tan(np.deg2rad(config["phi"]))

    def equation(F):
        def torque(x):
            sa = (x - x0) / radius
            ca = np.sqrt(1 - sa * sa)
            soil = min(x / config["ratio"], h) - (y0 - radius * ca)
            return config["gamma"] * soil * (t / (F * ca + t * sa) - sa)

        val, error = quad(
            torque, 0, L, points=[config["ratio"] * h], epsabs=1e-9, epsrel=1e-11
        )
        if error > 1e-7:
            raise ArithmeticError("Bishop quadrature failed")
        return val

    fs = brentq(equation, 0.5, 5)
    return dict(
        fixture=config,
        reference=fs,
        geoflow=actual["fs"],
        residual=actual["residual"],
        relativeError=abs(actual["fs"] / fs - 1),
    )


def run(levels=(8, 16, 32)):
    report = dict(
        classification="SYNTHETIC",
        external="scikit-fem",
        version=skfem.__version__,
        python=platform.python_version(),
        numpy=np.__version__,
        scipy=scipy.__version__,
        timestamp=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        source={
            path.name: hashlib.sha256(path.read_bytes()).hexdigest()
            for path in [
                ROOT / name
                for name in ["problems.py", "reference.py", "compare.py", "slope.mjs"]
            ]
        },
        solverSource={
            path.relative_to(ROOT.parent).as_posix(): hashlib.sha256(
                path.read_bytes()
            ).hexdigest()
            for path in [
                ROOT.parent / "web/soil3d/stability-kernel.mjs",
                *sorted((ROOT.parent / "general").glob("*.py")),
                *sorted((ROOT.parent / "mechanics").glob("*.py")),
            ]
            if not path.name.startswith("test_")
        },
        geoflow="general.solve",
        commercial="PENDING",
        levels={},
        metric="max(abs(GeoFlow - independent)) / max(abs(independent)) over matched states",
        thresholds=dict(finestFEM=0.005, finestBishop=0.0001, residual=1e-7),
    )
    for n in levels:
        rows = [compare(name, m) for name, m in problems(n)]
        report["levels"][str(n)] = dict(fem=rows, bishopLEM=slope(n * 8))
    fine = report["levels"][str(levels[-1])]
    checks = report["thresholds"]
    report["passed"] = (
        all(
            r["normalizedMaxError"] < checks["finestFEM"]
            and max(r["residualGeoFlow"], r["residualIndependent"]) < checks["residual"]
            for r in fine["fem"]
        )
        and fine["bishopLEM"]["relativeError"] < checks["finestBishop"]
    )
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("runs/crossv6.json"))
    args = parser.parse_args()
    data = run()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(data, allow_nan=False, indent=2) + "\n")
    print(args.output, "PASS" if data["passed"] else "FAIL")
    if not data["passed"]:
        raise SystemExit(1)
