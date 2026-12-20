"""Deterministic finite element models of pinned GeoFEM-Bench public instructions."""

import datetime
import hashlib
import json
import re
import sys
import time
from importlib import import_module
from math import isfinite
from pathlib import Path

import numpy as np
from columns import biot, statics
from core import fields

ROOT = Path(__file__).resolve().parent
VERSION = "GeoFlow numerical 5.0.0-rc.1"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def evaluate(task, public, output):
    token = fields.set({})
    try:
        return run(task, public, output)
    finally:
        fields.reset(token)


def run(task, public, output):
    start = time.monotonic()
    instruction = public / "instruction.md"
    expected = json.loads((ROOT / "inputs.json").read_text()).get(task)
    if not expected:
        return 3
    for name, sha in expected.items():
        if digest(public / name) != sha:
            raise ValueError(f"Unexpected input revision {task}/{name}")
    problem = instruction.read_text().split("## What you may")[0]
    keys = re.findall(r"^\| `([^`]+)`", problem, re.M)
    runs = []
    for level in (1, 2):
        fields.get().clear()
        trace = {"level": level}
        values = statics(task, level, trace)
        if values is None:
            values = biot(task, level, trace)
        if values is None:
            for module in (
                "waves",
                "elastic",
                "flow",
                "plastic",
                "slope",
                "footings",
                "field",
            ):
                if not (ROOT / f"{module}.py").is_file():
                    continue
                f = import_module(module).analyse
                values = (
                    f(task, level, trace, public / "environment/data")
                    if module in ("waves", "field")
                    else f(task, level, trace)
                )
                if values is not None:
                    break
        if values is None:
            return 3
        if (
            not all(map(isfinite, values))
            or not 0 <= trace.get("relativeResidual", float("inf")) <= 1e-5
            or trace["dofs"] <= 0
            or trace["elements"] <= 0
        ):
            raise ArithmeticError("Invalid solution")
        quantities = dict(zip(keys, map(float, values), strict=True))
        if fields.get():
            path = output / f"fields-{level}.npz"
            np.savez_compressed(path, **fields.get())
            trace["fields"] = dict(
                file=path.name, sha256=digest(path), arrays=sorted(fields.get())
            )
        runs.append(dict(trace, quantities=quantities))
    delta = {k: quantities[k] - runs[0]["quantities"][k] for k in keys}
    evidence = dict(
        task=task,
        software=VERSION,
        converged=True,
        convergenceScope="Completed discrete solves and task-specific checks. Refinement changes reported separately. No assertion of asymptotic, constitutive or field validity.",
        inputs=expected,
        sourceSha256={
            p.name: digest(p)
            for p in sorted(ROOT.glob("*.py"))
            if not p.name.startswith("test_")
        },
        units="kN, m, s, tonne (field workflows use days). Output units as stated.",
        calculated=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        runtime=time.monotonic() - start,
        refinement=runs,
        delta=delta,
        **trace,
    )
    answer = dict(task=task, software=VERSION, quantities=quantities)
    for name, data in [("evidence", evidence), ("answer", answer)]:
        (output / f"{name}.json").write_text(
            json.dumps(data, indent=2, allow_nan=False, default=float) + "\n"
        )
    rows = "\n".join(
        f"| {k} | {runs[0]['quantities'][k]:.7g} | {quantities[k]:.7g} | {delta[k]:.3g} |"
        for k in keys
    )
    (output / "report.md").write_text(f"""{problem}
## Finite element calculation

{VERSION}. The engineering statement above supplies the model inputs.
{trace["formulation"]} See evidence.json for mesh, convergence and source hashes.
The two calculations have {runs[0]["elements"]} and {trace["elements"]} elements.

| Output in stated units | Coarse | Submitted | Change |
|---|---:|---:|---:|
{rows}

Changes estimate numerical sensitivity only. Check the mesh and assumptions before interpretation.
Equilibrium or solver residual checks do not establish field accuracy or engineering approval.
""")
    return 0


if __name__ == "__main__":
    with np.errstate(invalid="raise", divide="raise", over="raise"):
        try:
            sys.exit(evaluate(sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])))
        except ArithmeticError as exc:
            print(f"Numerical check failed: {exc}", file=sys.stderr)
            sys.exit(4)
