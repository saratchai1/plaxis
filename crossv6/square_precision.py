"""Measure load integration and seed sensitivity independently of mesh changes."""

import json
from pathlib import Path

from .square_friction import conic
from .square_newton import surface
from .square_review import record


def study():
    paths = []
    for n in (2, 3):
        mesh = surface(n, coordinates=True)
        for name, steps, tilt in (("rock", 32, 0.006), ("travel", 8, 0.0)):
            levels = []
            for subdivisions in (1, 2, 4, 8):
                frames, audit = record(mesh, steps, tilt, subdivisions=subdivisions)
                if len(frames) * subdivisions != audit["states"]:
                    raise ValueError("Lost substeps")
                levels.append(
                    {
                        "subdivisions": subdivisions,
                        **{
                            key: audit[key]
                            for key in (
                                "states",
                                "peakShear_N",
                                "workDifference_J",
                                "dissipation_J",
                            )
                        },
                    }
                )
            coarse, _, live, fine = levels
            for key in ("peakShear_N", "dissipation_J"):
                if abs(live[key] - fine[key]) >= abs(coarse[key] - fine[key]):
                    raise ValueError(f"{name} n={n} no improvement in {key}")
            if abs(live["workDifference_J"]) >= abs(coarse["workDifference_J"]):
                raise ValueError(f"{name} n={n} energy balance did not improve")
            paths.append({"n": n, "path": name, "levels": levels})
    seeds = []
    mesh = surface(2, coordinates=True)
    for beta in (10.0, 100.0):
        rows = conic(mesh, 2, beta=beta)
        tip = next(row for row in rows if row["stage"] == "tip")
        seeds.append(
            {
                "n": 2,
                "beta": beta,
                "tip": tip,
                "work_J": sum(row["work_J"] for row in rows),
                "maxResidual": max(row["coneResidual"] for row in rows),
            }
        )
    return {"paths": paths, "seedSensitivity": seeds, "designApproval": False}


if __name__ == "__main__":
    out = Path("runs/v7-square-precision.json")
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(study(), indent=2, allow_nan=False))
    print(out, "PASS")
