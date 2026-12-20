"""Data-only mapping of the pinned public single-borehole profile and fill lifts."""

import hashlib
import json
from pathlib import Path


def prepare(deck, public):
    source = (Path(public) / "environment" / "data" / "problem.json").read_bytes()
    if hashlib.sha256(source).hexdigest() != deck["problemSha256"]:
        raise ValueError("Public profile revision mismatch")
    p = json.loads(source)
    if not p["units"].startswith("kN, m, kPa, days;") or len(p["boreholes"]) != 1:
        raise ValueError("Unsupported units or borehole geometry")
    model = dict(deck["model"])
    x0, _, extent, _ = p["model_extent_xy_m"]
    near, boundary, far = deck["grid"]
    if x0 != 0 or extent <= boundary:
        raise ValueError("Expected symmetry at x = 0")
    model["x"] = [boundary * i / near for i in range(near)] + [
        boundary + (extent - boundary) * i / far for i in range(far + 1)
    ]
    initial = p["initial_state"]
    if (
        initial["method"] != "k0"
        or not all(initial["layers_on"])
        or any(initial["volumes_on"])
    ):
        raise ValueError("Unexpected initial state")
    model["waterDepth"] = -initial["head"]
    layers = []
    for h, i, n in zip(
        p["boreholes"][0]["thicknesses"],
        p["layer_materials_top_down"],
        deck["layerCells"],
        strict=True,
    ):
        m = p["materials"][i]
        soil = m["soft_soil"]
        if soil["ocr"] != 1:
            raise ValueError("Only POP-based precompression supported")
        layers.append(
            {
                "thickness": h,
                "cells": n,
                "dryWeight": m["gamma_unsat"] * 1000,
                "satWeight": m["gamma_sat"] * 1000,
                "kx": m["k_h"] / 86400,
                "ky": m["k_v"] / 86400,
                "cohesion": m["c"] * 1000,
                "phi": m["phi"],
                "lambda": soil["lambda_s"],
                "kappa": soil["kappa_s"],
                "nu": soil["nu_ur"],
                "K0": soil["k0_nc"],
                "POP": soil["pop"] * 1000,
            }
        )
    model["layers"] = layers
    stages = []
    level = 0
    material = p["volumes"][0]["material"]
    fill = p["materials"][material]
    model["fill"] = dict(
        weight=fill["gamma_unsat"] * 1000, cohesion=fill["c"] * 1000, phi=fill["phi"]
    )
    for v, load, hold in zip(
        p["volumes"], p["stages"][::2], p["stages"][1::2], strict=True
    ):
        if (
            v["material"] != material
            or v["min"] != [0, 0, level]
            or load["type"] != "plastic"
            or hold["type"] != "consolidation"
        ):
            raise ValueError(
                "Expected contiguous undrained lifts alternating with holds"
            )
        stages.append(
            dict(
                width=v["max"][0],
                thickness=v["max"][2] - level,
                seconds=hold["time_days"] * 86400,
                steps=deck["holdSteps"],
            )
        )
        level = v["max"][2]
    model["stages"] = stages
    return model
