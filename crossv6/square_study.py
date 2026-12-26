"""Round 30 mesh, roller spacing and load-history verification. Research use only."""

import json
from pathlib import Path

import numpy as np
from scipy.optimize import brentq

from .square_contact import level, square
from .square_path import history
from .square_reference import reference


def estimate(levels, forces):
    """Fit F(n) = F_inf + C n^-p for three possibly unequal refinement ratios."""
    a, b, c = levels
    coarse, medium, fine = forces
    if not (0 < a < b < c and coarse > medium > fine > 0 and np.isfinite(forces).all()):
        raise ValueError("Expected a positive decreasing sequence")
    ratio = (coarse - medium) / (medium - fine)

    def mismatch(p):
        return ((b / a) ** p - 1) / (1 - (b / c) ** p) - ratio

    p = brentq(mismatch, 0.1, 5)
    correction = (medium - fine) / ((c / b) ** p - 1)
    if fine <= correction:
        raise ValueError("Invalid force extrapolation")
    return {
        "levels": levels,
        "order": p,
        "limit_N": fine - correction,
        "fineCorrectionFraction": correction / fine,
    }


def quadratic(n, width=4):
    x, y, _ = square(n, width)["geometry"]["axes"]
    x, y = np.array(x), np.array(y)
    return {
        "n": n,
        "width_m": width,
        "elements": n * (len(x) - 1) ** 2,
        "smooth_N": reference(x, y, False, quadratic=True),
        "mu01_N": reference(x, y, False, quadratic=True, coulomb=True),
    }


def path_check(n, steps, initial):
    rows = history(n, steps)
    stages = {r["stage"]: r for r in rows}
    forward = rows[steps]
    reverse = rows[2 * steps]
    if not (
        forward["shearX_N"] > 0 > reverse["shearX_N"]
        and rows[steps + 1]["sliding"] == 0
        and reverse["sliding"] > 0
        and forward["sliding"] > 0
    ):
        raise ValueError("Expected sticking then opposite slip")
    for key in ("lift", "open travel"):
        r = stages[key]
        if (
            r["normal_N"] != 0
            or r["shearX_N"] != 0
            or abs(r["minGap_m"] - 0.001) > 1e-11
        ):
            raise ValueError("Expected traction-free lift")
    for key in ("press", "repress"):
        if (
            abs(stages[key]["normal_N"] / initial - 1) > 1e-8
            or abs(stages[key]["shearX_N"]) > 1e-6
        ):
            raise ValueError("Quarter/full or recontact mismatch")
    return {
        "n": n,
        "stepsPerLeg": steps,
        "path": rows,
        "dissipation_J": sum(r["dissipation_J"] for r in rows),
    }


def study():
    h8 = {}
    h27 = {}
    for n in (4, 6, 9):
        for width in (4, 8, 16) if n < 9 else (4,):
            row = level(n, width)
            h8[n, width] = {
                "n": n,
                "width_m": width,
                "elements": row["elements"],
                "smooth_N": row["smooth_N"],
                "mu01_N": row["mu01"]["force_N"],
            }
            print("H8", h8[n, width], flush=True)
    for n in (3, 4, 6):
        for width in (4, 8, 16) if n < 6 else (4,):
            h27[n, width] = quadratic(n, width)
            print("H27", h27[n, width], flush=True)
    estimates = {}
    changes = []
    for key in ("smooth_N", "mu01_N"):
        estimates[key] = {}
        for label, data, levels in [("H8", h8, [4, 6, 9]), ("H27", h27, [3, 4, 6])]:
            estimates[key][label] = estimate(levels, [data[n, 4][key] for n in levels])
            for n in levels[:2]:
                a, b, c = [data[n, w][key] for w in (4, 8, 16)]
                if not 0 < b - c < a - b:
                    raise ValueError("Unexpected boundary trend")
                changes.append(
                    {
                        "family": label,
                        "n": n,
                        "case": key,
                        "change4to8": b / a - 1,
                        "change8to16": c / b - 1,
                        "change4to16": c / a - 1,
                    }
                )
        h, q = estimates[key]["H8"], estimates[key]["H27"]
        if (
            abs(h["limit_N"] / q["limit_N"] - 1) > 0.01
            or q["fineCorrectionFraction"] > 0.02
        ):
            raise ValueError(
                "Unresolved extrapolation agreement or large quadratic correction"
            )
    paths = [path_check(4, s, h8[4, 4]["mu01_N"]) for s in (16, 32)]
    if abs(paths[0]["dissipation_J"] / paths[1]["dissipation_J"] - 1) > 0.005:
        raise ValueError("Resolve the load increments further")
    return {
        "H8": list(h8.values()),
        "H27": list(h27.values()),
        "fits": estimates,
        "widthChanges": changes,
        "cycles": paths,
    }


if __name__ == "__main__":
    result = study()
    out = Path("runs/v7-square-study.json")
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    print(out, "PASS")
