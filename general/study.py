"""Time-aligned site sensitivity. Each variant is a separate coupled FEM solve."""

import copy
import hashlib
import json
import math

from . import site
from .mesh import require


def _compare(base, trial, stride):
    rows = base["history"]
    require(trial["converged"] is True, "Unconverged refinement")
    require(len(trial["history"]) == stride * len(rows), "Incomplete refinement")
    matched = trial["history"][stride - 1::stride]
    for a, b in zip(rows, matched):
        require(a["stage"] == b["stage"] and a["surcharge"] == b["surcharge"]
                and math.isclose(a["time"], b["time"], rel_tol=1e-12, abs_tol=1e-9),
                "Inconsistent observation times or loads")
    differences = {}
    for name in ("settlement", "pressure"):
        peak = max(abs(row[name]) for row in matched)
        errors = [abs(b[name] - a[name]) for a, b in zip(rows, matched)]
        worst = max(errors)
        differences[name] = dict(
            maxAbs=worst, atTime=matched[errors.index(worst)]["time"],
            finalDelta=matched[-1][name] - rows[-1][name],
            relativeToPeak=worst / peak if peak else None,
        )
    return dict(
        settlement=matched[-1]["settlement"], pressure=matched[-1]["pressure"],
        steps=len(trial["history"]), mesh=trial["mesh"], sha256=trial["sha256"],
        deckSha256=trial["deckSha256"], calculatedAt=trial["calculatedAt"],
        maxResidual=max(r["relativeResidual"] for r in trial["history"]),
        maxForceError=max(r["forceBalanceError"] for r in trial["history"]),
        maxWaterError=max(r["waterBalanceError"] for r in trial["history"]),
        differences=differences, warnings=trial["warnings"],
    )


def solve(model):
    require(model.get("analysis") == "site_study", "Expected site_study")
    base = {**model, "analysis": "site"}
    site.build(base)
    spatial, temporal = copy.deepcopy(base), copy.deepcopy(base)
    for layer in spatial["layers"]:
        layer["cells"] *= 2
    for stage in temporal["stages"]:
        stage["steps"] *= 2
    # Preflight both resource budgets before starting any numerical work.
    site.build(spatial)
    site.build(temporal)
    result = site.solve(base)
    require(result["converged"] is True, "Unconverged baseline")
    comparisons = {}
    for label, variant, stride in (("mesh", spatial, 1), ("time", temporal, 2)):
        comparisons[label] = _compare(result, site.solve(variant), stride)
        result["warnings"].extend(f"{label}: {w}" for w in comparisons[label]["warnings"])
    result["study"] = dict(
        **comparisons,
        method="Separate doubling of vertical cells and steps per stage at matched times",
        normalization="Maximum absolute difference / peak absolute refined value at matched times. Null when the denominator is zero.",
        matchedSteps=len(result["history"]),
        requestSha256=hashlib.sha256(json.dumps(
            model, sort_keys=True, separators=(",", ":"), allow_nan=False
        ).encode()).hexdigest(),
        designApproved=False,
    )
    json.dumps(result, allow_nan=False)
    return result
