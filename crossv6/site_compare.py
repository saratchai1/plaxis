"""Qualification of two confined Biot paths against an independent scikit-fem P2 reference."""

import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import scipy
import skfem

from general import solve
from .site_reference import modal_reference, reference


ROOT = Path(__file__).resolve().parents[1]
QUANTITIES = ("settlement", "pressure", "cumulativeOutflow")
TOLERANCE = 0.005


def specimen(n, mode, time=1):
    """Synthetic two-layer load, further load, then unload. Units SI, y upwards."""
    model = dict(
        units="SI",
        analysis="site",
        mode=mode,
        width=5.0,
        nx=2,
        layers=[
            dict(
                thickness=2.4,
                cells=n,
                E=7.3e6,
                nu=0.34,
                k=1.6e-8,
                storage=2e-8,
                alpha=0.96,
            ),
            dict(
                thickness=1.45,
                cells=n,
                E=11.6e6,
                nu=0.28,
                k=4.2e-8,
                storage=1.5e-8,
                alpha=0.88,
            ),
        ],
        stages=[
            dict(surcharge=47500, duration=86400, steps=6 * time),
            dict(surcharge=84000, duration=864000, steps=20 * time),
            dict(surcharge=14000, duration=172800, steps=12 * time),
        ],
    )
    if mode == "3d":
        model.update(depth=2.65, nz=2)
    return model


def differences(actual, expected):
    """Guard state pairing before the maximum time-history error is computed."""
    if len(actual) != len(expected) or not expected:
        raise ValueError("Missing observation states")
    for a, b in zip(actual, expected):
        if any(a[k] != b[k] for k in ("stage", "time", "surcharge")):
            raise ValueError("Different observation times, stage indices or loads")
    ans = {}
    for field in QUANTITIES:
        x, y = (np.array([r[field] for r in rows]) for rows in (actual, expected))
        peak = np.max(abs(y))
        if not np.isfinite([x, y]).all() or not peak > 0:
            raise ValueError(f"Nonfinite or unscaled observations for {field}")
        ans[field] = float(np.max(abs(x - y)) / peak)
    return ans


def compare(model):
    run = solve(model)
    if run["converged"] is not True:
        raise ArithmeticError("Unconverged site result")
    rows = run["history"]
    if len(rows) != sum(s["steps"] for s in model["stages"]):
        raise ValueError("Truncated history")
    volumes = np.cumsum([row["outflow"] for row in rows])
    readings = [dict(row, cumulativeOutflow=q) for row, q in zip(rows, volumes)]
    ref = reference(model)
    return dict(
        cellsPerLayer=model["layers"][0]["cells"],
        inputSHA256=run["sha256"],
        deckSHA256=run["deckSha256"],
        engine=run["engine"],
        mesh=run["mesh"],
        p2Dof=ref["dof"],
        matchedStates=len(rows),
        peakNormalizedErrors=differences(readings, ref["history"]),
        maxGeoFlowResidual=max(s["relativeResidual"] for s in rows),
        maxGeoFlowForceError_N=max(s["forceBalanceError"] for s in rows),
        maxGeoFlowWaterDefect_m3=max(s["waterBalanceError"] for s in rows),
        maxP2Residual=ref["maxResidual"],
        maxP2WaterDefect_m3=ref["maxWaterDefect_m3"],
        finalGeoFlow={k: float(readings[-1][k]) for k in QUANTITIES},
        finalP2={k: ref["history"][-1][k] for k in QUANTITIES},
    )


def temporal_study():
    """Hold mesh fixed. Subsample each refined pressure and displacement history at the same times."""
    model = specimen(16, "plane_strain")
    target = reference(model, time=32)["history"]
    modal = modal_reference(model)
    exact_time = modal.pop("history")
    modal["backwardEulerDifference"] = differences(target, exact_time)
    rows = []
    for factor in (1, 2, 4, 8, 16):
        run = solve(specimen(16, "plane_strain", time=factor))
        if run["converged"] is not True:
            raise ArithmeticError("Unconverged site result")
        readings = run["history"]
        totals = np.cumsum([s["outflow"] for s in readings])
        if len(readings) != len(target) * factor:
            raise ValueError("Incomplete refined history")
        sampled = [
            dict(readings[i], cumulativeOutflow=totals[i])
            for i in range(factor - 1, len(readings), factor)
        ]
        rows.append(
            dict(
                steps=len(readings),
                inputSHA256=run["sha256"],
                deckSHA256=run["deckSha256"],
                errors=differences(sampled, target),
                modalDifferences=differences(sampled, exact_time),
            )
        )
    return rows, differences(reference(model, time=16)["history"], target), modal


def run():
    sources = [
        "general/__init__.py",
        "general/site.py",
        "general/system.py",
        "general/mesh.py",
        "crossv6/site_reference.py",
        "crossv6/site_compare.py",
    ]
    report = dict(
        classification="SYNTHETIC",
        approvedForDesign=False,
        timestamp=datetime.now(timezone.utc).isoformat(),
        versions=dict(
            skfem=skfem.__version__, scipy=scipy.__version__, numpy=np.__version__
        ),
        sourceSHA256={
            path: hashlib.sha256((ROOT / path).read_bytes()).hexdigest()
            for path in sources
        },
        reference="Confined reduction, quadratic graded line FEM, banded Cholesky with backward Euler and a separate modal exponential propagator",
        observationLocations=dict(
            settlement="surface centre",
            pressure="base centre",
            cumulativeOutflow="top drainage face",
        ),
        spatialTimeSteps=38,
        temporalMode="plane_strain",
        temporalCellsPerLayer=16,
        temporalSampling="38 nominal end-of-step timestamps. Errors vs P2 backward Euler and modalDifferences vs P2 modal propagation.",
        inputAtFinest={mode: specimen(16, mode) for mode in ("plane_strain", "3d")},
        units=dict(
            settlement="m positive down",
            pressure="Pa excess",
            cumulativeOutflow="m3 net discharged",
        ),
        metric="max absolute time-history difference / peak absolute reference over matched states",
        thresholds=dict(
            finestSpatial=TOLERANCE,
            finestTemporal=TOLERANCE,
            residual=1e-7,
            water_m3=1e-9,
            force_N=0.1,
        ),
        spatial={},
    )
    passed = True
    for mode in report["inputAtFinest"]:
        levels = [compare(specimen(n, mode)) for n in (4, 8, 16)]
        report["spatial"][mode] = levels
        for item in levels:
            passed &= (
                max(item["maxGeoFlowResidual"], item["maxP2Residual"])
                < report["thresholds"]["residual"]
                and max(item["maxGeoFlowWaterDefect_m3"], item["maxP2WaterDefect_m3"])
                < report["thresholds"]["water_m3"]
                and item["maxGeoFlowForceError_N"] < report["thresholds"]["force_N"]
            )
        for field in QUANTITIES:
            a, b, c = (row["peakNormalizedErrors"][field] for row in levels)
            passed &= a > b > c and c < TOLERANCE
    report["timeRefinement"], report["p2TimeSelfDifference"], report["modal"] = (
        temporal_study()
    )
    report["timeReferenceSteps"] = (
        32 * report["spatial"]["plane_strain"][-1]["matchedStates"]
    )
    for field in QUANTITIES:
        errors = [row["errors"][field] for row in report["timeRefinement"]]
        passed &= all(a > b for a, b in zip(errors, errors[1:]))
        modal = [row["modalDifferences"][field] for row in report["timeRefinement"]]
        passed &= all(a > b for a, b in zip(modal, modal[1:]))
        passed &= (
            max(
                errors[-1],
                modal[-1],
                report["p2TimeSelfDifference"][field],
                report["modal"]["backwardEulerDifference"][field],
            )
            < TOLERANCE
        )
    report["passed"] = passed
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("runs/v7-independent.json"))
    args = parser.parse_args()
    result = run()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, allow_nan=False, indent=2) + "\n")
    print(args.output, "PASS" if result["passed"] else "FAIL")
    if not result["passed"]:
        raise SystemExit(1)
