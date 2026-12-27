"""Cross-check every H8 stage, then refine H27 and local reclosure intervals."""

import json
from pathlib import Path

from .square_newton import surface, trace
from .square_path import history, increments

TILT = 0.006


def compare(n=3):
    system = surface(n, False)
    limits = {
        "normal_N": 1e-4,
        "normalMoment_Nm": 1e-4,
        "shearX_N": 1e-4,
        "dissipation_J": 1e-7,
        "maxGap_m": 1e-10,
    }
    errors = {key: 0.0 for key in limits}
    count = 0
    for slope in (0.0, TILT):
        full = history(n, 32, vertical=8, tilt=slope)
        half = trace(system, increments(32, 8, slope))
        for r, s in zip(full, half, strict=True):
            if r["stage"] != s["stage"]:
                raise ValueError("Mismatched stages")
            for key, limit in limits.items():
                delta = abs(r[key] - s[key])
                if not delta <= limit:
                    raise ValueError(
                        f"Independent H8 disagreement at {r['stage']} in {key}"
                    )
                errors[key] = max(errors[key], delta)
            count += 1
    return {"n": n, "stages": count, "maxErrors": errors}


def evaluate(system, slope, split=0):
    rows = trace(system, increments(32, 8, slope), split=split)
    stages = {r["stage"]: r for r in rows}
    result = {"work_J": sum(r["dissipation_J"] for r in rows)}
    if slope:
        tip = stages["tip"]
        if not (
            0 < tip["openHalfNodes"] < len(system[0])
            and stages["level"]["openHalfNodes"] == 0
            and tip["normalMoment_Nm"] * slope > 0
        ):
            raise ValueError("Rocking opening or return failed")
        span = max(r["maxReclosureStroke_m"] for r in rows)
        if not 0 < span <= 0.5 * abs(slope) / 8 / (2**split) + 1e-12:
            raise ValueError("Reclosure interval not resolved")
        result.update(
            tip_N=tip["normal_N"],
            moment_Nm=tip["normalMoment_Nm"],
            residual_Nm=stages["level"]["normalMoment_Nm"],
            split=split,
            maxStroke_m=span,
            substeps=sum(r["substeps"] for r in rows),
        )
    else:
        forward = stages["forward-32"]["shearX_N"]
        reverse = stages["reverse-32"]["shearX_N"]
        if not (
            forward > 0 > reverse
            and abs(stages["lift"]["normal_N"]) < 1e-5
            and abs(stages["open travel"]["shearX_N"]) < 1e-5
            and abs(stages["press"]["normal_N"] - stages["repress"]["normal_N"]) < 1e-5
        ):
            raise ValueError("Shear reversal or lift-off failed")
        result.update(
            forward_N=forward, reverse_N=reverse, press_N=stages["press"]["normal_N"]
        )
    return result, rows


def study():
    report = {"H8": compare(), "H27": [], "localRefinement": []}
    print(report["H8"], flush=True)
    for n in (2, 3, 4, 5):
        system = surface(n)
        cycle, travel = evaluate(system, 0.0)
        rock, tip = evaluate(system, TILT)
        row = {"n": n, "halfCells": 8 * n**3, "cycle": cycle, "rock": rock}
        report["H27"].append(row)
        print(row, flush=True)
        if n == 4:
            series = report["localRefinement"]
            series.append(rock)
            for k in (2, 4, 6):
                refined, path = evaluate(system, TILT, k)
                series.append(refined)
                print(refined, flush=True)
            report["refinedRock_n4"] = path
        if n == 5:
            report["cycle_n5"] = travel
            report["rock_n5"] = tip
    return report


if __name__ == "__main__":
    out = Path("runs/v7-square-validation.json")
    out.parent.mkdir(exist_ok=True)
    result = study()
    out.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    print(out, "PASS")
