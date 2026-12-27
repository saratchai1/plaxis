"""Independent checks of staged drained soil response, SI units."""

import json
from pathlib import Path

import numpy as np

from general import solve
from mechanics.soil import Soil


def deck(kind="hardening_soil", pressure=1e5, axial=0.012, steps=12, confined=False):
    mat = {"c": 5000.0, "phi": 30.0, "psi": 0.0, "nu": 0.2, "initialPressure": pressure}
    if kind == "hardening_soil":
        mat.update(
            E50Ref=30e6, EoedRef=25e6, EurRef=90e6, pRef=1e5, m=0.5, Rf=0.9, pc=2e6
        )
    else:
        mat.update(E=90e6)
    bc = [
        {"face": "left", "axis": "x"},
        {"face": "bottom", "axis": "y"},
        {"face": "top", "axis": "y", "value": -axial},
    ]
    if confined:
        bc.append({"face": "right", "axis": "x"})
    return {
        "units": "SI",
        "analysis": kind,
        "mode": "axisymmetric",
        "geometry": {"size": [1, 1], "cells": [1, 1]},
        "materials": [mat],
        "constraints": bc,
        "observations": [[0.5, 0.5]],
        "stages": [{"steps": steps}],
    }


def check_cell(kind, pressure, steps=12):
    model = deck(kind, pressure, steps=steps)
    rows = solve(model)["states"]
    limit = 2 * (5000 * 3**0.5 / 2 + 0.5 * pressure) / 0.5
    stiffness = (
        60e6 / 1.1 * ((pressure + 5000 * 3**0.5) / (100000 + 5000 * 3**0.5)) ** 0.5
    )
    errors = []
    for i, r in enumerate(rows, 1):
        e = 0.012 * i / steps
        target = min(
            limit,
            e * 90e6
            if kind == "mohr_coulomb"
            else e * stiffness / (1 + 0.9 * e * stiffness / limit),
        )
        sx, sy, sz, *_ = r["stress"][0]
        errors.append(
            max(abs(sx + pressure), abs(sz + pressure), abs(-sy - pressure - target))
        )
    if max(errors) > 0.1:
        raise ValueError(f"Triaxial error {max(errors)} Pa")
    return {
        "pressure_Pa": pressure,
        "maxError_Pa": max(errors),
        "q_Pa": [-row["stress"][0][1] - pressure for row in rows],
    }


def strip(kind, steps=5):
    model = deck(kind, pressure=5e4)
    mat = model["materials"][0]
    mat["psi"] = 5.0
    if kind == "hardening_soil":
        mat["pc"] = 140000.0
    model.update(
        mode="plane_strain",
        geometry={"size": [4, 2], "cells": [6, 3]},
        constraints=[
            {"face": "left", "axis": "x"},
            {"face": "right", "axis": "x"},
            {"face": "bottom", "axis": "y"},
        ],
        observations=[[2.0, 2.0], [0.0, 2.0]],
        stages=[
            {
                "steps": steps,
                "loads": [
                    {"face": "top", "range": [1.333, 2.667], "traction": [0.0, -q]}
                ],
            }
            for q in (240000.0, 60000.0, 240000.0)
        ],
    )
    return model


def point_deck():
    m = deck()["materials"][0]
    return dict(
        units="SI",
        analysis="material_point",
        kind="hardening_soil",
        K0=1.0,
        vertical=m.pop("initialPressure"),
        cohesion=m.pop("c"),
        **m,
        stages=[
            {"axial": 0.00025, "cell": 1.0e5, "repeat": 20},
            {"axial": -0.0001, "cell": 1.0e5, "repeat": 6},
            {"axial": 0.0001, "cell": 1.0e5, "repeat": 8},
        ],
    )


def check_oedometer():
    # Reference constrained tangent and horizontal stress slope in NC loading.
    p = point_deck()
    law = Soil("hardening_soil", deck()["materials"][0])
    p.update(
        pc=float(law.pc_ref),
        K0=0.5,
        stages=[{"strain": [0.0, 0.0, 1e-8, 0.0, 0.0, 0.0]}],
    )
    row = solve(p)["history"][0]
    sx, _, sz = row["effective"][:3]
    e = (sz - 1.0e5) / 1.0e-8
    ratio = (sx - 5.0e4) / (sz - 1.0e5)
    if (
        abs(e / 25e6 - 1) > 1e-5
        or abs(ratio - 0.5) > 1.0e-5
        or not row["capVolumetricStrain"] > 0
    ):
        raise ValueError("Reference oedometric tangent failed")
    return {"Eoed_Pa": e, "K0": ratio}


def strip_history(kind, steps):
    rows = solve(strip(kind, steps))["states"]
    result = []
    for i, row in enumerate(rows):
        applied = np.interp(
            i + 1, [0, steps, 2 * steps, 3 * steps], [0.0, 240e3, 60e3, 240e3]
        )
        force = np.sum(np.array(row["reactions"])[:, 1])
        if (
            abs(force - applied * 4 / 3) > 0.1
            or row["forceResidual"] > 1e-8
            or row["constitutiveResidual"] > 1e-9
        ):
            raise ValueError(f"Strip equilibrium failed at {i}")
        result.append(
            {
                "load_kPa": float(applied / 1000),
                "settlement_mm": -1000 * row["observations"][0]["u"][1],
                "forceResidual": row["forceResidual"],
                "constitutiveResidual": row["constitutiveResidual"],
                "shearHistory": max(row["shearHistory"]),
                "capPressure_Pa": max(row["capPressure"])
                if "capPressure" in row
                else None,
            }
        )
    if not result[steps - 1]["shearHistory"] > 0:
        raise ValueError("Expected inelastic strip response")
    return result


def study():
    report = {"designApproval": False, "oedometer": check_oedometer(), "laws": {}}
    for kind in ("mohr_coulomb", "hardening_soil"):
        cells = [check_cell(kind, p, 36) for p in (50000.0, 100000.0, 200000.0)]
        runs = [strip_history(kind, k) for k in (5, 10, 20, 40)]
        peaks = np.array(
            [
                [v["settlement_mm"] for v in run[k - 1 :: k]]
                for run, k in zip(runs, (5, 10, 20, 40), strict=True)
            ]
        )
        change = float(np.max(abs(peaks[-1] - peaks[-2]) / peaks[-1]))
        if change >= 0.01:
            raise ValueError(f"Load resolution error {change}")
        report["laws"][kind] = {
            "cells": cells,
            "strip": runs[-1],
            "stepsPerStage": [5, 10, 20, 40],
            "endpoints_mm": peaks.tolist(),
            "maxRelativeStepChange": change,
        }
        print(kind, max(v["maxError_Pa"] for v in cells), peaks[-1], change, flush=True)
    return report


if __name__ == "__main__":
    folder = Path("runs")
    folder.mkdir(exist_ok=True)
    data = json.dumps(study(), allow_nan=False, indent=2)
    template = (Path(__file__).parents[1] / "web/soil31.html").read_text(
        encoding="utf-8"
    )
    (folder / "soil31.html").write_text(
        template.replace("/*report*/null", data), encoding="utf-8"
    )
    (folder / "soil31.json").write_text(data)
    print("PASS runs/soil31.json and runs/soil31.html")
