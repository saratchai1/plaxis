"""Public load descriptions transcribed to static SI models, no grader imports.

Run python -m tracks.loads to build the manifest, or append --study to compare
two spatial meshes and an extended domain without using reference values.
"""

import argparse
from math import prod, pi
import json
from pathlib import Path


def extend(points, end, count):
    """Transition geometrically from the last cell to the remote boundary."""
    h = points[-1] - points[-2]
    a, b = 1.0, 5.0
    for _ in range(70):
        ratio = (a + b) / 2
        if h * sum(ratio**i for i in range(1, count + 1)) < end - points[-1]:
            a = ratio
        else:
            b = ratio
    out = list(points)
    for i in range(1, count):
        out.append(round(out[-1] + h * ratio**i, 9))
    return out + [end]


def deck(mode, settlement=False, coarse=False, wide=False):
    # Mirror on x=0 and, for the 3D square, z=0. Grade out from the loaded area.
    is3 = mode == "3d"
    plane = mode == "plane_strain"
    end = (26 if wide else 13) if is3 else (512 if wide else 256)
    if is3:
        n = 4 if coarse else 6
        x = extend([i / n for i in range(n + 1)], end, 7)
        depths = (
            [0, 0.3, 0.6, 0.85, 1.15, 1.45, 1.85, 2.15]
            if coarse
            else [0, 0.2, 0.4, 0.6, 0.8, 0.9, 1.1, 1.3, 1.5, 1.7, 1.9, 2.1]
        )
        depth = extend(depths, end, 6)
    else:
        n = 20 if coarse else 36
        x = extend([round(i / n, 9) for i in range(n + 1)], end, 50)
        if settlement:
            depth = x
        else:
            # Centre a vertical cell at every integer depth of interest.
            per_m = (6 if plane else 12) if coarse else (14 if plane else 28)
            depths = [0] + [
                round((i + 0.5) / per_m, 9)
                for i in range(per_m * (4 if plane else 2) + 1)
            ]
            depth = extend(depths, end, 50)
    y = [-d for d in reversed(depth)]
    axes = [x, y, x] if is3 else [x, y]
    supports = [("bottom", "y"), ("left", "x"), ("right", "x")]
    if is3:
        nx, ny = len(x) - 1, len(y) - 1
        supports.extend([("front", "z"), ("back", "z")])
        patch = [
            dict(element=(k * ny + ny - 1) * nx + i, side="top")
            for i in range(n)
            for k in range(n)
        ]
        pressure = dict(facets=patch, traction=[0, -100000, 0])
    else:
        pressure = dict(face="top", range=[0, 1], traction=[0, -100000])
    if settlement:
        locations = [[0, 0], [1, 0]]
        keys = ["settlement_centre", "settlement_edge"]
    else:
        samples = [1, 2, 4] if plane else [1, 2]
        locations = [[0, -d, 0] if is3 else [0, -d] for d in samples]
        keys = [f"sigma_z_{d}m" for d in samples]
    model = dict(
        units="SI",
        analysis="elastic",
        mode=mode,
        geometry=dict(axes=axes),
        materials=[dict(E=20000000, nu=0.3)],
        constraints=[dict(face=f, axis=a) for f, a in supports],
        loads=[pressure],
        observations=locations,
    )
    extract = {
        key: [
            ["states", -1, "observations", i, "u" if settlement else "stress", 1],
            -1000 if settlement else -0.001,
        ]
        for i, key in enumerate(keys)
    }
    return dict(
        model=model,
        extract=extract,
        elements=prod(len(a) - 1 for a in axes),
        dofs=len(axes) * prod(map(len, axes)),
    )


def rigid(**options):
    # Rigid smooth disk. Attach a single free axial coordinate to the
    # loaded nodes and transfer the central resultant through the constraint.
    case = deck("axisymmetric", settlement=True, **options)
    model = case["model"]
    x, y = model["geometry"]["axes"]
    nodes = [(len(y) - 1) * len(x) + i for i, r in enumerate(x) if r <= 1]
    model["ties"] = [dict(axis="y", nodes=nodes)]
    model["loads"] = [dict(node=nodes[0], force=[0, -100000 * pi])]
    case["extract"] = {"footing_settlement": case["extract"]["settlement_centre"]}
    return case


def models(**options):
    return {
        "rigid-circular-footing-settlement": rigid(**options),
        "rectangular-load-stress": deck("3d", **options),
        "strip-load-stress": deck("plane_strain", **options),
        "circular-load-stress": deck("axisymmetric", **options),
        "circular-load-settlement": deck("axisymmetric", settlement=True, **options),
    }


def study():
    from general import solve

    for name, opts in [
        ("coarse", dict(coarse=True)),
        ("fine", {}),
        ("double_extent", dict(wide=True)),
    ]:
        for slug, case in models(**opts).items():
            result = solve(case["model"])
            state = result["states"][-1]
            if not result["converged"]:
                raise ArithmeticError("Unconverged")
            if "ties" in case["model"]:
                contact = state["tieForces"][0].copy()
                contact[0] += case["model"]["loads"][0]["force"][1]
                if max(contact) > 0 or abs(sum(contact) + 100000 * pi) > 1e-4:
                    raise ArithmeticError("Tensile or unbalanced disk force")
            quantities = {}
            for key, (path, scale) in case["extract"].items():
                v = result
                for ix in path:
                    v = v[ix]
                quantities[key] = v * scale
            print(
                json.dumps(
                    dict(
                        study=name,
                        case=slug,
                        quantities=quantities,
                        hash=result["sha256"],
                        elements=case["elements"],
                        dofs=case["dofs"],
                        residual=state["relativeResidual"],
                        forceBalance=state["forceBalanceError"],
                    ),
                    allow_nan=False,
                ),
                flush=True,
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--study", action="store_true")
    if parser.parse_args().study:
        study()
    else:
        Path(__file__).with_suffix(".json").write_text(
            json.dumps(models(), separators=(",", ":"), allow_nan=False) + "\n"
        )
