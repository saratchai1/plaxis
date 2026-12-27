"""Drained isotropic pressure path followed by sealed triaxial compression."""

import math

from mechanics.soft import SoftSoil

from .mesh import keys, number, require
from .poro import run


def build(model):
    keys(model, "units analysis material pressurePath shear")
    mat = model["material"]
    law = SoftSoil(mat)
    path = model["pressurePath"]
    require(type(path) is list and 1 <= len(path) <= 98, "Pressure path length")
    p0 = law.p0
    previous = p0
    pc = law.pc0
    ev = 0.0
    stages = []
    targets = []

    def stage(p, compression, dt, steps, drained):
        bc = [
            {"face": "left", "axis": "x"},
            {"face": "bottom", "axis": "y"},
            {"face": "top", "axis": "y", "value": -compression},
        ]
        if drained:
            bc.append({"axis": "p", "nodes": [0, 1, 2, 3]})
        stages.append(
            {
                "duration": dt,
                "steps": steps,
                "ramp": True,
                "constraints": bc,
                "loads": [{"face": "right", "traction": [p0 - p, 0.0]}],
            }
        )

    for leg in path:
        keys(leg, "pressure duration steps")
        target = number(leg["pressure"], True)
        dt = number(leg["duration"], True)
        n = leg["steps"]
        require(type(n) is int and 1 <= n <= 99 - len(stages), "Pressure step limit")
        start = previous
        for j in range(1, n + 1):
            # One endpoint per stage. Interpolating strain at intermediate
            # pressures would impose a deviatoric stress during consolidation.
            p = start + (target - start) * j / n
            ev += law.kap * math.log((p + law.shift) / (previous + law.shift))
            if p > pc:
                ev += law.hard * math.log((p + law.shift) / (pc + law.shift))
                pc = p
            stage(p, ev / 3, dt / n, 1, True)
            targets.append((p, pc, ev))
            previous = p
    shear = model["shear"]
    keys(shear, "strain duration steps")
    strain = number(shear["strain"], True)
    require(strain <= 0.2, "Limit axial compression to 20 percent")
    stage(
        previous,
        ev / 3 + strain,
        number(shear["duration"], True),
        shear["steps"],
        False,
    )
    deck = {
        "units": "SI",
        "analysis": "soil_consolidation",
        "law": "soft_soil",
        "mode": "axisymmetric",
        "geometry": {"size": [1.0, 1.0], "cells": [1, 1]},
        "waterLevel": 1.0,
        "materials": [dict(mat, k=1e-9, alpha=1.0, storage=0.0)],
        "stages": stages,
    }
    return deck, targets


def solve(model):
    from . import result

    deck, targets = build(model)
    mesh, states = run(deck)
    count = len(targets)
    p, cap, vol = targets[-1]
    path = []
    for i, s in enumerate(states):
        x, y, z = s["stress"][0][:3]
        u = sum(s["pressure"]) / 4
        q = x - y
        if i < count:
            a, b, v = targets[i]
            err = max(abs(x + a), abs(y + a), abs(z + a), abs(s["capPressure"][0] - b))
            require(
                err <= 1e-6 * max(a, b)
                and abs(s["water"]["cumulativeChange"] + math.pi * v) < 1e-7,
                "Isotropic preparation failed",
            )
        else:
            require(
                max(abs(x - z), abs(x - u + p)) < 1e-6 * p
                and abs(s["water"]["cumulativeChange"] + math.pi * vol) < 1e-7,
                "Sealed shear balance failed",
            )
            path.append(
                {
                    "axialStrain": -s["u"][-1][1] - vol / 3,
                    "q": q,
                    "excessPressure": u,
                    "meanEffective": -(x + y + z) / 3,
                }
            )
    return dict(
        result(model, mesh, states),
        designApproval=False,
        preparationSteps=count,
        shearPath=path,
        peakQ=max(a["q"] for a in path),
        shearStartOCR=cap / p,
    )
