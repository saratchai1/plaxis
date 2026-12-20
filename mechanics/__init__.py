"""Reduced engineering models. Inputs and outputs are SI."""

from datetime import datetime, timezone
import hashlib
import json


def solve(model):
    if not isinstance(model, dict) or model.get("units") != "SI":
        raise ValueError("Expected a model with units='SI'")
    key = model.get("analysis")
    if key == "member":
        from .member import member as run
    elif key == "soft_column":
        from .column import column as run
    elif key == "unsaturated_flow":
        from .unsaturated import unsaturated as run
    elif key == "material_point":
        from .point import point as run
    else:
        raise ValueError("Unsupported mechanics analysis")
    if (
        not isinstance(model.get("stages"), list)
        or not 1 <= len(model["stages"]) <= 200
    ):
        raise ValueError("Require 1..200 stages")
    digest = hashlib.sha256(
        json.dumps(
            model, allow_nan=False, sort_keys=True, separators=(",", ":")
        ).encode()
    ).hexdigest()
    result = run(model)
    result.update(
        analysis=key,
        units="SI",
        converged=True,
        provenance=dict(
            solver="GeoFlow mechanics/1",
            input_sha256=digest,
            calculatedUTC=datetime.now(timezone.utc).isoformat(),
        ),
    )
    json.dumps(result, allow_nan=False)
    return result
