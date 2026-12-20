"""Recompute independent sensitivity and conservation diagnostics. No grader dependency."""

import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "numerical"))
import columns
import elastic
import flow
import waves
import core


def evaluate(method, name, level, **options):
    trace = {}
    args = [name, level, trace]
    if method is waves.analyse:
        args.append(None)
    values = method(*args, **options)
    trace["settings"] = dict(level=level, **options)
    trace["values"] = list(values)
    for k in ["formulation", "depth", "grid", "poreHistory"]:
        trace.pop(k, None)
    return trace


def estimate(method, name, coarse, fine, vary, rows):
    initial = evaluate(method, name, **coarse)
    final = evaluate(method, name, **fine)
    a, b = np.array(initial["values"]), np.array(final["values"])
    rows.append(
        dict(
            id=name,
            vary=vary,
            initial=initial,
            final=final,
            maximumRelativeChange=float(max(abs(a - b) / abs(b))),
        )
    )


def energy():
    # First mode of a one-element bar. Use a compact load pulse. Reintegrate
    # the observed acceleration history to monitor work, energy and equilibrium.
    K, M = core.line(np.array([0, 1]), 150.0, 2.0)
    K, M = K[:1, :1], M[:1, :1]
    h = 0.002
    force = np.zeros(4001)
    force[:51] = np.sin(np.linspace(0, np.pi, 51))
    a = waves.newmark(K, M, 0 * K, np.ones(1), force, h, {})
    v = np.r_[0, np.cumsum(h * (a[:-1] + a[1:]) / 2)]
    u = np.r_[0, np.cumsum(h * (v[:-1] + v[1:]) / 2)]
    stored = (K[0, 0] * u * u + M[0, 0] * v * v) * 0.5
    work = np.cumsum(0.5 * (force[:-1] + force[1:]) * np.diff(u))
    return dict(
        dt=h,
        steps=len(a) - 1,
        relativeResidual=core.check(K[0, 0] * u + M[0, 0] * a - force, force),
        relativeEnergyError=core.check(work - stored[1:], work),
        freeResponseDrift=np.ptp(stored[51:]) / stored[-1],
    )


def run():
    rows = []
    for name in [
        "terzaghi-consolidation",
        "terzaghi-double-drainage",
        "terzaghi-ramp-loading",
        "mandel-consolidation",
        "radial-consolidation-ideal-drain",
        "radial-consolidation-smear",
        "elastic-bedrock-amplification",
        "soil-column-amplification",
    ]:
        method = waves.analyse if name.endswith("amplification") else columns.biot
        estimate(
            method,
            name,
            dict(level=1, time_level=2),
            dict(level=2, time_level=2),
            "mesh",
            rows,
        )
        estimate(
            method,
            name,
            dict(level=2, time_level=1),
            dict(level=2, time_level=2),
            "time step",
            rows,
        )
    # Hold node count fixed on domain expansion. Remote mesh growth also changes.
    for name in [
        "circular-load-settlement",
        "circular-load-stress",
        "rigid-circular-footing-settlement",
        "strip-load-stress",
        "rectangular-load-stress",
        "sheet-pile-seepage",
        "tunnel-inflow",
    ]:
        method = (
            flow.analyse
            if name in ["sheet-pile-seepage", "tunnel-inflow"]
            else elastic.surface
        )
        extent = {
            "rectangular-load-stress": 12,
            "tunnel-inflow": 200,
            "sheet-pile-seepage": 40,
        }.get(name, 150)
        estimate(
            method,
            name,
            dict(level=2, extent=extent),
            dict(level=2, extent=2 * extent),
            "boundary",
            rows,
        )
    return dict(
        study="Deterministic development checks. Stated task units. Relative changes normalized by fine values.",
        newmarkPulse=energy(),
        pairs=rows,
    )


if __name__ == "__main__":
    evidence = run()
    path = ROOT / "reports/numerical-sensitivity.json"
    path.write_text(json.dumps(evidence, indent=2, allow_nan=False) + "\n")
    for row in evidence["pairs"]:
        print(f"{row['id']} {row['vary']} {row['maximumRelativeChange']:.4%}")
    print(evidence["newmarkPulse"])
