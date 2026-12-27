"""Bounded Workbench square footing adapter. No user-supplied paths or code."""

import json
import sys

import numpy as np

from .square_newton import surface
from .square_review import record

LIMITS = {
    "side": (0.6, 1.6),
    "depth": (1.0, 4.0),
    "E": (5.0, 80.0),
    "nu": (0.1, 0.4),
    "mu": (0.0, 0.4),
    "n": (2, 3),
}


def calculate(parameters):
    if type(parameters) is not dict or set(parameters) != set(LIMITS):
        raise ValueError("Unexpected contact fields")
    for name, (lo, hi) in LIMITS.items():
        v = parameters[name]
        if type(v) not in (int, float) or not lo <= v <= hi:
            raise ValueError(f"Invalid {name}")
    if type(parameters["n"]) is not int:
        raise ValueError("Invalid subdivision count")
    p = parameters
    mesh = surface(
        p["n"],
        coordinates=True,
        side=p["side"],
        depth=p["depth"],
        modulus=p["E"] * 1e6,
        nu=p["nu"],
    )
    rock, ra = record(mesh, 32, 0.006, p["mu"], subdivisions=4, adaptive=True)
    travel, ta = record(mesh, 8, 0.0, p["mu"], subdivisions=8, adaptive=True)
    return {
        "inputs": p,
        "designApproval": False,
        "engine": "H27 Bernstein",
        "rock": rock,
        "travel": travel,
        "xz": np.column_stack((mesh[0], mesh[2])).round(10).tolist(),
        "audit": {"rock": ra, "travel": ta},
    }


if __name__ == "__main__":
    print(json.dumps(calculate(json.load(sys.stdin)), allow_nan=False))
