"""Mesh convergence and boundary-distance study of the rigid strip contact resultant.

The production rigid-plane contact solver (Q4, unilateral active set) is refined on a
uniform and on a power-graded mesh family. Each family is compared with an independent
scikit-fem P2 bilateral reference (crossv6.contact_reference). The square-root traction
singularity at a rigid footing edge limits uniform Q4 to first-order convergence of the
resultant. Grading (i/n)**2 toward the edges restores a higher observed order.

Acceptance criteria, all fixed in this file:
- every candidate node is active and in compression, so the bilateral reference applies;
- relative stationarity residual below 1e-10 for every production run;
- the reference observed order is within 0.25 of 2 and its GCI is below 0.05%;
- the extrapolated production resultant of each family lies within 0.1% of the
  extrapolated reference;
- the finest graded production resultant lies within its own GCI band of the reference;
- at every side-boundary distance the extrapolated production and reference resultants
  agree within 0.1%. The width trend itself is reported, not accepted against a target.
"""

import argparse
import hashlib
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import scipy
import skfem

from general import solve
from .contact_reference import axes, footing


ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "examples" / "v7-contact.json"
E, NU, HEIGHT, HALF, CLOSURE = 2e7, 0.25, 2.0, 0.5, 0.003
GAP, ADVANCE = 0.001, 0.004
SAFETY = 1.25
REFERENCE_ORDER_TOLERANCE = 0.25
REFERENCE_GCI = 5e-4
AGREEMENT = 1e-3
WIDTHS = (4.0, 8.0, 16.0, 32.0, 64.0)


def production(x, y, centre):
    """Solve the shipped example on the given axes with candidates under the strip."""
    model = json.loads(EXAMPLE.read_text())
    model.pop("observations", None)
    if model["materials"] != [dict(E=E, nu=NU)] or model["contact"]["gap"] != GAP:
        raise ValueError("examples/v7-contact.json no longer matches this study")
    model["geometry"] = dict(axes=[[float(v) for v in x], [float(v) for v in y]])
    tol = 1e-12
    top = (len(y) - 1) * len(x)
    model["contact"]["nodes"] = [
        top + i
        for i, v in enumerate(x)
        if centre - HALF - tol <= v <= centre + HALF + tol
    ]
    model["stages"] = [dict(advance=ADVANCE)]
    state = solve(model)["states"][0]
    contact = state["contact"]
    return dict(
        resultant=contact["resultant"],
        candidates=len(contact["nodes"]),
        allActive=all(contact["active"]),
        minimumCompression=min(contact["compression"]),
        relativeResidual=state["relativeResidual"],
        elements=(len(x) - 1) * (len(y) - 1),
        inputSHA256=hashlib.sha256(
            json.dumps(model, sort_keys=True).encode()
        ).hexdigest(),
    )


def richardson(values, ratio=2.0):
    """Observed order, extrapolation and Roache GCI from three successive meshes."""
    f3, f2, f1 = values[-3:]
    e21, e32 = f1 - f2, f2 - f3
    if e21 == 0 or e32 == 0 or e32 / e21 <= 0:
        return dict(order=None, extrapolated=None, gci=None, monotone=False)
    p = math.log(e32 / e21) / math.log(ratio)
    extrapolated = f1 + e21 / (ratio**p - 1)
    gci = SAFETY * abs(e21 / f1) / (ratio**p - 1)
    return dict(order=p, extrapolated=extrapolated, gci=gci, monotone=True)


def family(name, levels, mesh, width=4.0):
    centre = width / 2
    runs = []
    for n in levels:
        x, y = mesh(n, width, centre)
        runs.append(dict(level=n, **production(x, y, centre)))
    values = [r["resultant"] for r in runs]
    return dict(family=name, width_m=width, runs=runs, **richardson(values))


def uniform(n, width, centre):
    return np.linspace(0, width, n + 1), np.linspace(0, HEIGHT, n // 2 + 1)


def graded(n, width, centre):
    return axes(width, HEIGHT, centre, HALF, n, 2.0)


def reference(levels, width=4.0, beta=2.0):
    runs = [
        dict(level=n, **footing(width, HEIGHT, width / 2, HALF, E, NU, CLOSURE, n, beta))
        for n in levels
    ]
    return dict(
        family=f"scikit-fem P2 bilateral, beta={beta}",
        width_m=width,
        runs=runs,
        **richardson([r["resultant"] for r in runs]),
    )


def study(deep=False):
    ref_levels = (6, 12, 24, 48, 96) if deep else (6, 12, 24, 48)
    ref = reference(ref_levels)
    families = [
        family("Q4 uniform", (8, 16, 32, 64, 128), uniform),
        family("Q4 graded beta=2", (6, 12, 24, 48), graded),
    ]
    target = ref["extrapolated"]
    checks = dict(
        unilateralMatchesBilateral=all(
            r["allActive"] and r["minimumCompression"] > 0
            for f in families
            for r in f["runs"]
        ),
        residuals=all(r["relativeResidual"] < 1e-10 for f in families for r in f["runs"]),
        referenceOrder=ref["order"] is not None
        and abs(ref["order"] - 2) <= REFERENCE_ORDER_TOLERANCE,
        referenceGCI=ref["gci"] is not None and ref["gci"] < REFERENCE_GCI,
    )
    for f in families:
        f["extrapolatedDifference"] = (
            None if f["extrapolated"] is None else f["extrapolated"] / target - 1
        )
        f["finestDifference"] = f["runs"][-1]["resultant"] / target - 1
        checks[f"{f['family']} extrapolation"] = (
            f["extrapolated"] is not None
            and abs(f["extrapolatedDifference"]) <= AGREEMENT
        )
    finest = families[1]
    checks["graded finest within GCI"] = (
        finest["gci"] is not None
        and abs(finest["finestDifference"]) <= finest["gci"] + ref["gci"]
    )
    boundary = []
    for width in WIDTHS:
        prod = family("Q4 graded beta=2", (12, 24, 48), graded, width)
        bilateral = reference((12, 24, 48), width)
        boundary.append(
            dict(
                width_m=width,
                edgeDistance_m=width / 2 - HALF,
                production=prod["extrapolated"],
                productionGCI=prod["gci"],
                reference=bilateral["extrapolated"],
                referenceGCI=bilateral["gci"],
            )
        )
    for b in boundary:
        b["changeFromWidth4"] = b["reference"] / boundary[0]["reference"] - 1
        b["difference"] = b["production"] / b["reference"] - 1
    width_limit = richardson([b["reference"] for b in boundary])
    if width_limit["extrapolated"] is not None:
        width_limit["changeFromWidth4"] = (
            width_limit["extrapolated"] / boundary[0]["reference"] - 1
        )
    checks["boundary study agreement"] = all(
        abs(b["difference"]) <= AGREEMENT for b in boundary
    )
    return dict(
        name="Rigid strip contact mesh convergence and boundary distance",
        generatedAt=datetime.now(timezone.utc).isoformat(),
        units=dict(force="N per metre of plane strain thickness", length="m"),
        problem=dict(
            E_Pa=E,
            nu=NU,
            height_m=HEIGHT,
            footingWidth_m=2 * HALF,
            closure_m=CLOSURE,
            supports="base u_y = 0, sides u_x = 0, smooth rigid strip",
            source="examples/v7-contact.json with candidates under the central 1 m",
        ),
        criteria=dict(
            gciSafetyFactor=SAFETY,
            referenceOrder=f"2 ± {REFERENCE_ORDER_TOLERANCE}",
            referenceGCI=REFERENCE_GCI,
            extrapolatedAgreement=AGREEMENT,
        ),
        software=dict(
            numpy=np.__version__, scipy=scipy.__version__, scikitFem=skfem.__version__
        ),
        sources={
            path: hashlib.sha256((ROOT / path).read_bytes()).hexdigest()
            for path in (
                "general/contact.py",
                "crossv6/contact_reference.py",
                "crossv6/contact_compare.py",
                "examples/v7-contact.json",
            )
        },
        reference=ref,
        families=families,
        boundary=boundary,
        widthLimit=width_limit,
        checks=checks,
        passed=all(checks.values()),
        scope="Synthetic elastic plane strain verification. No field, friction, "
        "pore pressure or design inference.",
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("runs/v7-contact.json"))
    parser.add_argument("--deep", action="store_true", help="add a 96-level reference")
    args = parser.parse_args()
    result = study(args.deep)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, allow_nan=False, indent=2) + "\n")
    summary = dict(
        reference=result["reference"]["extrapolated"],
        referenceOrder=result["reference"]["order"],
        families={
            f["family"]: [f["order"], f["extrapolated"], f["extrapolatedDifference"]]
            for f in result["families"]
        },
        boundary=[
            [b["width_m"], b["reference"], b["changeFromWidth4"], b["difference"]]
            for b in result["boundary"]
        ],
        widthLimit=result["widthLimit"],
        checks=result["checks"],
    )
    print(json.dumps(summary, indent=2))
    print(args.output, "PASS" if result["passed"] else "FAIL")
