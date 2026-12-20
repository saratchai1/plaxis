"""Validate controlled holdout models independently of the isolated agent."""

import math


def require(value):
    if not value:
        raise ValueError("Submission does not match issued holdout")


def inspect_fields(case, data):
    """Allow mesh and solver choices, reject changes to physical inputs and extraction."""
    if "slug" in case:
        # Public decks are open-ended. Never auto-certify model fidelity.
        return "EXTRACTION_CHECKED_MODEL_REVIEW_PENDING"
    m = data["model"]
    state = data["states"][-1]
    require(
        len(data["states"]) == 1
        and 0 <= state["relativeResidual"] <= 1e-8
        and m["units"] == "SI"
    )
    if case["family"] == "confined":
        require(
            set(m)
            <= set(
                "units analysis mode geometry materials constraints loads observations".split()
            )
        )
        require(m["mode"] == "plane_strain" and m["analysis"] == "elastic")
        require(
            set(m["geometry"]) == {"size", "cells"}
            and m["geometry"]["size"] == [case["width"], case["height"]]
        )
        require(m["materials"] == [dict(E=case["E"], nu=case["nu"])])
        require(m["loads"] == [dict(face="top", traction=[0, -case["q"]])])
        require(
            len(m["constraints"]) == 3
            and all(b.get("value", 0) == 0 for b in m["constraints"])
        )
        require(
            {(b["face"], b["axis"]) for b in m["constraints"]}
            == {("bottom", "y"), ("left", "x"), ("right", "x")}
        )
        require(m["observations"][0][1] == case["height"])
        require(abs(state["forceBalanceError"][1]) <= case["q"] * case["width"] * 1e-8)
    elif case["family"] == "darcy":
        require(
            m["physics"] == "flow"
            and m["analysis"] == "line"
            and "radius" not in m
            and m["stages"] == [{}]
        )
        require(
            m["constraints"] == {"start": case["head"], "end": 0}
            and len(m["layers"]) == 1
        )
        require(
            m["layers"][0]["k"] == case["k"]
            and m["layers"][0]["length"] == case["length"]
        )
        require(abs(state["imbalance"]) <= abs(state["discharge"][0]) * 1e-8)
    else:
        raise ValueError("Unknown holdout")
    require(len(data["mesh"]["elements"]) > 0)
    return "FEM_INPUT_AND_EXTRACTION_CHECKED"
