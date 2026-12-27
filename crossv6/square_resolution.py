"""Adaptive H27 comparison and exact integration of reconstructed pressure."""

import itertools
import json
from pathlib import Path

import numpy as np

from .square_faces import audit, face_map
from .square_newton import surface
from .square_split import compare


def weights(axis, lo, hi):
    # Integrals of the three quadratic Bernstein functions over a clipped span.
    a = axis.min()
    h = np.ptp(axis)

    def primitive(v):
        t = np.clip((v - a) / h, 0, 1)
        return h * np.array([t - t * t + t**3 / 3, t * t - 2 * t**3 / 3, t**3 / 3])

    return primitive(hi) - primitive(lo)


def regions(x, z, faces):
    half = np.ptp(x) / 2
    bands = {}
    for label, left, right in (
        ("minus", -half, -0.8 * half),
        ("middle", -0.8 * half, 0.8 * half),
        ("plus", 0.8 * half, half),
    ):
        for edge, low, high in ((False, 0, 0.8 * half), (True, 0.8 * half, half)):
            key = (
                ("core" if label == "middle" else label + "Edge")
                if not edge
                else ("sideEdges" if label == "middle" else label + "Corners")
            )
            w = np.zeros(len(x))
            for face in faces:
                w[face] += 2 * np.outer(
                    weights(z[face], low, high), weights(x[face], left, right)
                )
            if not np.isclose(
                w.sum(), 2 * (right - left) * (high - low), atol=1e-13, rtol=0
            ):
                raise ValueError("Incorrect band area")
            bands[key] = w
    return bands


def pressure(bands, normal):
    # Areas include reflection. Half-model loads are in newtons.
    p = 2 * normal / sum(bands.values()) / 1000
    if not np.isfinite(p).all() or min(p) < -1e-6:
        raise ValueError("Invalid pressure")
    result = {
        k: {
            "area_m2": float(w.sum()),
            "normal_kN": float(w @ p),
            "mean_kPa": float(w @ p / w.sum()),
        }
        for k, w in bands.items()
    }
    if (
        abs(sum(r["normal_kN"] for r in result.values()) - 2 * normal.sum() / 1000)
        > 1e-8
    ):
        raise ValueError("Lost pressure resultant")
    return result


def evaluate(mesh, tilt):
    x, _, z = mesh
    bands = regions(x, z, face_map(x, z)[1])
    snapshots = {}

    def capture(name, end, gap, f, u):
        if name in (
            "press",
            "forward-32",
            "reverse-32",
            "lift",
            "repress",
            "seat",
            "tip",
            "level",
        ):
            snapshots[name] = f[:, 0].copy()

    r = audit(
        mesh,
        32 if tilt else 8,
        tilt=tilt,
        capture=capture,
        split=2,
        split_reverse=True,
        subdivisions=4 if tilt else 8,
    )
    result = {
        k: r[k]
        for k in (
            "states",
            "peakNormal_N",
            "peakMoment_Nm",
            "peakShear_N",
            "dissipation_J",
            "workDifference_J",
        )
    }
    result["energyFraction"] = abs(r["workDifference_J"]) / r["dissipation_J"]
    result["penetrationBound_mm"] = max(0.0, -1000 * r["worst"]["lower_m"])
    result["regions"] = {k: pressure(bands, v) for k, v in snapshots.items()}
    result["independent"] = compare(mesh, tilt)
    return result


def study():
    cases = []
    for n in (4, 5, 6):
        mesh = surface(n, coordinates=True)
        case = {"n": n}
        for name, tilt in (("rock", 0.006), ("travel", 0.0)):
            row = evaluate(mesh, tilt)
            case[name] = row
            print(n, name, row["energyFraction"], flush=True)
        cases.append(case)
    return summarize(cases)


def summarize(cases):
    if [case["n"] for case in cases] != [4, 5, 6]:
        raise ValueError("Expected ordered n=4,5,6 results")
    for earlier, later in itertools.pairwise(cases):
        for name in ("rock", "travel"):
            row = later[name]
            row["changeFraction"] = {
                k: abs(earlier[name][k] - row[k]) / abs(row[k])
                for k in (
                    "peakNormal_N",
                    "peakShear_N",
                    "peakMoment_Nm",
                    "dissipation_J",
                )
            }
    passed = all(
        r["energyFraction"] < 0.001 and r["penetrationBound_mm"] < 0.001
        for c in cases
        for r in (c["rock"], c["travel"])
    ) and all(
        max(cases[-1][k]["changeFraction"].values()) < 0.01 for k in ("rock", "travel")
    )
    return {
        "cases": cases,
        "finestPairAndBalancePassed": passed,
        "designApproval": False,
    }


if __name__ == "__main__":
    data = study()
    out = Path("runs/v7-square-resolution.json")
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(data, indent=2, allow_nan=False))
    if not data["finestPairAndBalancePassed"]:
        raise ValueError("Resolution target missed")
    print(out, "PASS")
