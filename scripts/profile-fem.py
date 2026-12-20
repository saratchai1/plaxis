"""Bounded, CPU-only sparse FEM measurements in isolated child processes.

Run from the repository root. Standard output contains one compact JSON report.
"""

import argparse
import contextlib
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import platform
import statistics
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
CASES = ("plane", "coupled", "brick")


def size(value, low, high):
    result = int(value)
    if not low <= result <= high:
        raise argparse.ArgumentTypeError(f"Choose {low} to {high}")
    return result


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--cells",
        type=lambda x: size(x, 2, 80),
        default=48,
        help="cells along each 2D edge, 2–80",
    )
    parser.add_argument(
        "--brick",
        type=lambda x: size(x, 2, 12),
        default=9,
        help="cells along each 3D edge, 2–12",
    )
    parser.add_argument(
        "--steps",
        type=lambda x: size(x, 1, 32),
        default=8,
        help="one-day coupled steps, 1–32",
    )
    parser.add_argument(
        "--repeat",
        type=lambda x: size(x, 1, 5),
        default=3,
        help="fresh process runs per case, 1–5",
    )
    parser.add_argument(
        "--timeout",
        type=lambda x: size(x, 2, 120),
        default=60,
        help="per child wall seconds, 2–120",
    )
    parser.add_argument(
        "--study",
        action="store_true",
        help="Also run coarser meshes and refine coupled time steps",
    )
    parser.add_argument("--case", choices=("all", *CASES), default="all")
    parser.add_argument("--worker", action="store_true", help=argparse.SUPPRESS)
    return parser.parse_args()


def example(case, n, steps):
    dimensions = 3 if case == "brick" else 2
    supports = [
        dict(face="bottom", axis="y"),
        dict(face="left", axis="x"),
        dict(face="right", axis="x"),
    ]
    if dimensions == 3:
        supports.extend([dict(face="front", axis="z"), dict(face="back", axis="z")])
    model = dict(
        units="SI",
        analysis="elastic",
        mode="3d" if dimensions == 3 else "plane_strain",
        geometry=dict(size=[2] * dimensions, cells=[n] * dimensions),
        materials=[dict(E=20e6, nu=0.3)],
        constraints=supports,
        loads=[dict(face="top", traction=[0, -5e4, 0][:dimensions])],
        observations=[[1, 2, 1][:dimensions]],
    )
    if case == "coupled":
        model["analysis"] = "consolidation"
        model["materials"][0].update(storage=1e-8, alpha=0.9, k=1e-8)
        supports.append(dict(face="top", axis="p"))
        model["stages"] = [dict(duration=86400.0, steps=steps)]
    return model


def reference(case):
    M = 20e6 * 0.7 / (1.3 * 0.4)
    if case != "coupled":
        return 2 * 50000 / M
    S = 1e-8 + 0.9**2 / M
    cv = 1e-8 / (9810 * S)
    waves = [(i + 0.5) * math.pi for i in range(100)]
    average = (
        50000
        * 0.9
        / (M * S)
        * sum(2 / w**2 * math.exp(-w * w * cv * 86400 / 4) for w in waves)
    )
    return (50000 - 0.9 * average) * 2 / M


def peak_memory():
    if sys.platform not in ("linux", "darwin"):
        return None
    import resource

    value = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return int(value * (1024 if sys.platform == "linux" else 1))


def worker(args):
    if args.case == "all":
        raise ValueError("Single worker requires --case")
    sys.path.insert(0, str(ROOT))
    import numpy
    import scipy
    import general

    phases = {}
    calls = {}
    systems = []

    @contextlib.contextmanager
    def measured(key):
        start = time.perf_counter()
        yield
        phases[key] = phases.get(key, 0) + time.perf_counter() - start
        calls[key] = calls.get(key, 0) + 1

    # Subclasses only observe the production operations in this process.
    class Mesh(general.Mesh):
        def __init__(self, *args):
            with measured("mesh"):
                super().__init__(*args)

    class System(general.System):
        def __init__(self, *args):
            with measured("elementAssembly"):
                super().__init__(*args)

        def state(self, *args):
            with measured("extract"):
                return super().state(*args)

    class Reduced(general.Reduced):
        def __init__(self, *args):
            with measured("scaleAndFactor"):
                super().__init__(*args)
            systems.append(self)

        def solve(self, *args):
            with measured("backsolveAndResidual"):
                return super().solve(*args)

    general.Mesh = Mesh
    general.System = System
    general.Reduced = Reduced
    n = args.brick if args.case == "brick" else args.cells
    model = example(args.case, n, args.steps)
    begin = time.perf_counter()
    result = general.solve(model)
    wall = time.perf_counter() - begin
    peak = peak_memory()
    states = result["states"]
    last = states[-1]
    system = systems[0]
    matrix = system.A
    residual = max(s["relativeResidual"] for s in states)
    settlement = -last["observations"][0]["u"][1]
    exact = reference(args.case)
    error = abs(settlement / exact - 1)
    if (
        not result["converged"]
        or residual > 1e-7
        or (args.case != "coupled" and error > 1e-8)
    ):
        raise ValueError("Solution verification failed")
    return dict(
        modelSha256=result["sha256"],
        engine=result["engine"],
        numpy=numpy.__version__,
        scipy=scipy.__version__,
        elements=len(result["mesh"]["elements"]),
        nodes=len(result["mesh"]["nodes"]),
        dof=matrix.shape[0],
        freeDof=int(system.free.sum()),
        csrEntries=int(matrix.nnz),
        factorEntries=int(system.lu.nnz),
        csrBytes=sum(a.nbytes for a in (matrix.data, matrix.indptr, matrix.indices)),
        steps=len(states),
        calls=calls,
        peakRssBytes=peak,
        wallSeconds=wall,
        phaseSeconds=phases,
        maxRelativeResidual=residual,
        maxVerticalForceImbalanceN=max(abs(s["forceBalanceError"][1]) for s in states),
        maxWaterImbalanceM3=max(
            (abs(s["waterBalanceError"]) for s in states if "waterBalanceError" in s),
            default=None,
        ),
        settlementM=settlement,
        referenceM=exact,
        relativeSettlementError=error,
    )


def summarize(case, args):
    runs = []
    command = [
        sys.executable,
        str(Path(__file__).resolve()),
        "--worker",
        "--case",
        case,
        "--cells",
        str(args.cells),
        "--brick",
        str(args.brick),
        "--steps",
        str(args.steps),
    ]
    env = {
        **os.environ,
        **dict.fromkeys(
            [
                "OPENBLAS_NUM_THREADS",
                "MKL_NUM_THREADS",
                "OMP_NUM_THREADS",
                "VECLIB_MAXIMUM_THREADS",
                "BLIS_NUM_THREADS",
            ],
            "1",
        ),
    }
    for _ in range(args.repeat):
        try:
            child = subprocess.run(
                command,
                cwd=ROOT,
                env=env,
                capture_output=True,
                text=True,
                timeout=args.timeout,
            )
            if child.returncode:
                return dict(case=case, status="ERROR", message=child.stderr[-800:])
            runs.append(json.loads(child.stdout))
        except subprocess.TimeoutExpired:
            return dict(case=case, status="TIMEOUT")
    first = runs[0]
    phases = {
        k: statistics.median(run["phaseSeconds"][k] for run in runs)
        for k in first["phaseSeconds"]
    }
    times = [run["wallSeconds"] for run in runs]
    data = {
        k: v
        for k, v in first.items()
        if k not in ("phaseSeconds", "wallSeconds", "peakRssBytes")
    }
    return dict(
        case=case,
        status="SOLVED",
        **data,
        wallSeconds=times,
        medianSeconds=statistics.median(times),
        medianPhaseSeconds=phases,
        peakRssBytes=max(
            (run["peakRssBytes"] for run in runs if run["peakRssBytes"] is not None),
            default=None,
        ),
    )


if __name__ == "__main__":
    args = arguments()
    if args.worker:
        print(json.dumps(worker(args), allow_nan=False))
    else:
        cases = CASES if args.case == "all" else [args.case]
        report = dict(
            timestamp=datetime.now(timezone.utc).isoformat(),
            python=platform.python_version(),
            system=platform.system(),
            machine=platform.machine(),
            threadsRequested=1,
            settings={k: v for k, v in vars(args).items() if k != "worker"},
            results=[summarize(case, args) for case in cases],
        )
        if args.study:
            smaller = argparse.Namespace(**vars(args))
            smaller.cells = max(2, args.cells // 2)
            smaller.brick = max(2, args.brick // 2)
            for case in cases:
                if (
                    smaller.brick != args.brick
                    if case == "brick"
                    else smaller.cells != args.cells
                ):
                    report["results"].append(
                        dict(study="coarser", **summarize(case, smaller))
                    )
            if "coupled" in cases and args.steps < 32:
                refined = argparse.Namespace(**vars(args))
                refined.steps = min(32, 4 * args.steps)
                report["results"].append(
                    dict(study="shorterTimeStep", **summarize("coupled", refined))
                )
        print(json.dumps(report, allow_nan=False, indent=2))
        sys.exit(0 if all(r["status"] == "SOLVED" for r in report["results"]) else 1)
