"""2D elastic strip comparison. Only Input and Output need the vendor Python environment."""

import argparse
import csv
from datetime import datetime, timezone
import getpass
import hashlib
import json
import math
from pathlib import Path
import sys


def number(v):
    if type(v) not in (int, float) or not math.isfinite(v):
        raise ValueError("Non-finite or missing scalar")
    return v


def validate(m):
    if (
        set(m) != set("units width height E nu strip stages cells observations".split())
        or m["units"] != "SI"
    ):
        raise ValueError("Only the SI strip fixture is supported")
    W, H = number(m["width"]), number(m["height"])
    a, b = map(number, m["strip"])
    x, y = m["cells"]
    if (
        not 0 < a < b < W
        or H <= 0
        or not 0 <= number(m["nu"]) < 0.49
        or number(m["E"]) <= 0
    ):
        raise ValueError("Invalid geometry or material")
    if not all(type(v) is int and v > 0 for v in (x, y)) or x * y > 10000:
        raise ValueError("Invalid cell count")
    if any(abs(v * x / W - round(v * x / W)) > 1e-9 for v in (a, b)):
        raise ValueError("Load edges must align with GeoFlow mesh")
    if (
        not isinstance(m["stages"], list)
        or not 1 <= len(m["stages"]) <= 25
        or not all(number(v) > 0 for v in m["stages"])
    ):
        raise ValueError("Require 1 to 25 positive absolute surcharge pressures")
    points = m["observations"]
    if (
        not isinstance(points, list)
        or not 1 <= len(points) <= 100
        or not all(0 < number(u) < W and 0 < number(v) <= H for u, v in points)
    ):
        raise ValueError("Invalid observations")
    return hashlib.sha256(
        json.dumps(m, sort_keys=True, allow_nan=False).encode()
    ).hexdigest()


def labels(m):
    digest = validate(m)
    return ["GF" + digest[:12] + "_" + str(i + 1) for i in range(len(m["stages"]))]


def model(m):
    validate(m)
    return dict(
        units="SI",
        analysis="elastic",
        mode="plane_strain",
        geometry=dict(size=[m["width"], m["height"]], cells=m["cells"]),
        materials=[dict(E=m["E"], nu=m["nu"])],
        constraints=[
            dict(face=f, axis=d)
            for f, d in [
                ("bottom", "x"),
                ("bottom", "y"),
                ("left", "x"),
                ("right", "x"),
            ]
        ],
        stages=[
            dict(loads=[dict(face="top", range=m["strip"], traction=[0, -q])])
            for q in m["stages"]
        ],
        observations=m["observations"],
    )


def build(g, m):
    """Build only in a new, operator-provided disposable Input project. Never reset a session."""
    digest = validate(m)
    if (
        any(len(seq[:]) for seq in (g.Boreholes, g.Materials, g.LineLoads, g.Points))
        or len(g.Phases[:]) != 1
    ):
        raise ValueError("Input must be an empty project")
    H = m["height"]
    g.setproperties(
        "Title",
        "GeoFlow " + digest[:12],
        "ModelType",
        "Plane strain",
        "UnitForce",
        "kN",
        "UnitLength",
        "m",
    )
    g.SoilContour.initializerectangular(0, 0, m["width"], H)
    hole = g.borehole(0)
    g.soillayer(H)
    layer = g.Soillayers[0]
    layer.Zones[0].Top = H
    layer.Zones[0].Bottom = 0.0
    hole.Head = -1.0
    mat = g.soilmat(
        "Identification",
        "GF_elastic",
        "SoilModel",
        "Linear Elastic",
        "DrainageType",
        "Drained",
        "gammaUnsat",
        18.0,
        "gammaSat",
        20.0,
        "ERef",
        m["E"] / 1000,
        "nu",
        m["nu"],
    )
    g.setmaterial(layer, mat)
    g.gotostructures()
    a, b = m["strip"]
    g.lineload((a, H), (b, H))
    g.gotomesh()
    g.mesh(0.05)
    g.gotostages()
    load = g.LineLoads[0]
    phases = [g.InitialPhase]
    for name, q in zip(labels(m), m["stages"]):
        phase = g.phase(phases[-1])
        phase.Identification = name
        g.activate(load, phase)
        load.qy_start[phase] = -q / 1000
        phases.append(phase)
    g.calculate()
    if any(
        type(p.CalculationResult.value) is not int or p.CalculationResult.value != 1
        for p in phases
    ):
        raise RuntimeError("PLAXIS Input reported an incomplete phase")
    return dict(status="calculated", digest=digest, phases=labels(m))


def values(m, solver, version, series):
    if not isinstance(version, str) or not version.strip():
        raise ValueError("Missing solver version")
    if len(series) != len(m["stages"]) or any(
        len(r) != len(m["observations"]) for r in series
    ):
        raise ValueError("Missing response")
    return [
        dict(
            digest=validate(m),
            solver=solver,
            version=version,
            phase=phase,
            sensor=i,
            x_m=x,
            y_m=y,
            uy_m=number(u),
        )
        for phase, vals in zip(labels(m), series)
        for i, ((x, y), u) in enumerate(zip(m["observations"], vals))
    ]


def extract(g, m, receipt, version):
    if (
        receipt.get("digest") != validate(m)
        or receipt.get("status") != "calculated"
        or receipt.get("phases") != labels(m)
    ):
        raise ValueError("Missing or mismatched Input calculation record")
    series = []
    for name in labels(m):
        phases = [p for p in g.Phases[:] if p.Identification.value == name]
        if len(phases) != 1:
            raise ValueError("Missing or ambiguous Output phase")
        series.append(
            [
                g.getsingleresult(phases[0], g.ResultTypes.Soil.Uy, tuple(pt))
                for pt in m["observations"]
            ]
        )
    return values(m, "PLAXIS 2D", version, series)


def local(m):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    from general import solve

    result = solve(model(m))
    if result["converged"] is not True:
        raise ArithmeticError("Unconverged GeoFlow run")
    return values(
        m,
        "GeoFlow",
        result["engine"],
        [[obs["u"][1] for obs in state["observations"]] for state in result["states"]],
    )


def read(path):
    if path.suffix == ".json":
        return json.loads(path.read_text(encoding="utf-8"))
    if path.suffix != ".csv":
        raise ValueError("CSV or JSON required")
    with path.open(encoding="utf-8", newline="") as stream:
        reader = csv.DictReader(stream)
        if len(reader.fieldnames) != len(set(reader.fieldnames)):
            raise ValueError("Duplicate columns")
        rows = list(reader)
    for row in rows:
        for key in ("x_m", "y_m", "uy_m"):
            row[key] = float(row[key])
        row["sensor"] = int(row["sensor"])
    return rows


def write(path, data):
    if path.suffix == ".json":
        with path.open("x", encoding="utf-8") as f:
            json.dump(data, f, indent=2, allow_nan=False)
    elif path.suffix == ".csv" and isinstance(data, list) and data:
        with path.open("x", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(data[0]))
            writer.writeheader()
            writer.writerows(data)
    else:
        raise ValueError("Require JSON object or non-empty CSV")


def differences(m, rows):
    geo = local(m)
    if len(rows) != len(geo):
        raise ValueError("Unmatched observations")
    output = []
    for a, b in zip(geo, rows):
        if (
            set(b) != set(a)
            or b["solver"] != "PLAXIS 2D"
            or not isinstance(b["version"], str)
            or not b["version"].strip()
            or b["version"] != rows[0]["version"]
            or any(a[k] != b[k] for k in ["sensor", "x_m", "y_m", "phase", "digest"])
        ):
            raise ValueError("Model, software, coordinates or phase differ")
        v = number(b["uy_m"])
        diff = a["uy_m"] - v
        output.append(
            dict(
                **a,
                reference=b["solver"],
                referenceVersion=b["version"],
                referenceUy_m=v,
                difference_m=diff,
                absoluteError_m=abs(diff),
                relativeError=abs(diff / v) if v else None,
            )
        )
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["local", "input", "output", "compare"])
    parser.add_argument("file", type=Path)
    parser.add_argument(
        "--fixture", type=Path, default=Path(__file__).with_name("strip.json")
    )
    parser.add_argument("--source", type=Path)
    parser.add_argument("--version")
    parser.add_argument("--port", type=int)
    parser.add_argument("--empty-input", action="store_true")
    args = parser.parse_args()
    m = read(args.fixture)
    validate(m)
    if (
        args.file.exists()
        or not args.file.parent.is_dir()
        or args.file.suffix
        not in ((".json",) if args.action == "input" else (".csv", ".json"))
    ):
        parser.error(
            "Use a new destination in an existing directory. Receipts require JSON."
        )
    if args.action == "local":
        data = local(m)
    elif args.action == "compare":
        data = differences(m, read(args.source))
    else:
        from plxscripting.easy import new_server

        if not args.port or not 0 < args.port <= 65535 or not args.version:
            parser.error("Supply port and actual vendor version")
        if args.action == "input" and not args.empty_input:
            parser.error("Use --empty-input only with a disposable blank Input model")
        password = getpass.getpass("Local scripting password ")
        if not password:
            raise ValueError("Missing password")
        server, g = new_server("localhost", args.port, password=password)
        try:
            if args.action == "input":
                data = build(g, m)
                data.update(
                    version=args.version,
                    calculated=datetime.now(timezone.utc).isoformat(),
                )
            else:
                receipt = read(args.source)
                if receipt.get("version") != args.version:
                    raise ValueError("Version mismatch")
                data = extract(g, m, receipt, args.version)
        finally:
            server.close()
    write(args.file, data)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(
            "Workstation run blocked ("
            + type(exc).__name__
            + "). Review model, file paths, ports and wrapper version.",
            file=sys.stderr,
        )
        sys.exit(2)
