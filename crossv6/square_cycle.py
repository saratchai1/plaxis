"""Cyclic mesh and increment study with a separate small-slope rocking test."""

import json
from pathlib import Path

import numpy as np

from .square_path import full_model, history
from .square_reference import tilted_smooth

SLOPE = 0.006


def check_smooth(n):
    x, y, _ = full_model(n)["geometry"]["axes"]
    f, g = tilted_smooth(x, y, SLOPE)
    patch = history(n, mu=0, tilt=SLOPE)[1]["patch"]
    df = float(abs(f - patch["compression_N"]).max())
    dg = float(abs(g - patch["gap_m"]).max())
    if not (df < 1e-5 and dg < 1e-10):
        raise ValueError("Independent nodal comparison failed")
    return {"n": n, "maxForceDifference_N": df, "maxGapDifference_m": dg}


def run(n, vertical, tilt=0.0):
    rows = history(n, steps=32, vertical=vertical, tilt=tilt)
    by_name = {row["stage"]: row for row in rows}
    total = sum(r["dissipation_J"] for r in rows)
    count = (2 * n + 1) ** 2
    if total <= 0 or min(r["dissipation_J"] for r in rows) < -1e-8:
        raise ValueError("Invalid frictional work")
    out = {
        "n": n,
        "vertical": vertical,
        "cells": 16 * n**3,
        "dissipation_J": total,
        "peakResidual_N": max(r["independentResidual_N"] for r in rows),
    }
    if tilt:
        tip = by_name["tip"]
        if not (
            0 < tip["open"] < count
            and tip["active"] + tip["open"] == count
            and tip["openShearMax_N"] < 1e-7
            and tip["normalMoment_Nm"] * tilt > 0
            and by_name["level"]["active"] == count
            and by_name["level"]["maxGap_m"] < 1e-10
        ):
            raise ValueError("Partial separation or reclosure failed")
        out.update(
            tip_N=tip["normal_N"],
            moment_Nm=tip["normalMoment_Nm"],
            maxGap_m=tip["maxGap_m"],
            open=tip["open"],
            active=tip["active"],
            residualMoment_Nm=by_name["level"]["normalMoment_Nm"],
        )
    else:
        press = by_name["press"]["normal_N"]
        forward = by_name["forward-32"]["shearX_N"]
        reverse = by_name["reverse-32"]["shearX_N"]
        if not (
            forward > 0 > reverse
            and by_name["reverse-1"]["sliding"] == 0
            and by_name["open travel"]["normal_N"] == 0
            and abs(by_name["repress"]["normal_N"] / press - 1) < 1e-8
        ):
            raise ValueError("Cyclic reversal or lift-off failed")
        out.update(press_N=press, forward_N=forward, reverse_N=reverse)
    return out, rows


def contracting(series, key):
    values = np.array([r[key] for r in series])
    changes = abs(np.diff(values))
    if not (
        np.isfinite(values).all()
        and np.all(changes[1:] < changes[:-1])
        and values[-1] > 0
    ):
        raise ValueError(f"Noncontracting {key} increments")
    return float(changes[-1] / values[-1])


def study():
    results = {"smoothChecks": [check_smooth(n) for n in (2, 4)]}
    for label, tilt in [("cycle", 0.0), ("rock", SLOPE)]:
        spatial = []
        refinement = []
        for n in (2, 3, 4, 5):
            row, _ = run(n, 8, tilt)
            spatial.append(row)
            print(label, row, flush=True)
        # Refine the vertical strokes at fixed horizontal resolution, or all
        # seating and tipping segments for the separate rocking experiment.
        n = 5 if tilt else 4
        for v in (4, 8, 16, 32):
            if v == 8:
                row = spatial[n - 2]
            else:
                row, path = run(n, v, tilt)
            refinement.append(row)
            print(label, row, flush=True)
        keys = (
            ("tip_N", "moment_Nm")
            if tilt
            else ("press_N", "forward_N", "dissipation_J")
        )
        mesh_change = {k: contracting(spatial, k) for k in keys}
        step_change = contracting(refinement, "dissipation_J")
        results[label] = {
            "mesh": spatial,
            "increments": refinement,
            "lastMeshFraction": mesh_change,
            "lastWorkFraction": step_change,
            "finestIncrementPath": path,
        }
    return results


if __name__ == "__main__":
    result = study()
    out = Path("runs/v7-square-cycle.json")
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    print(out, "PASS")
