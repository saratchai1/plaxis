"""Run matched contact, cutoff, length, and arc checks."""

import argparse
import json
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from crossv6.reserve54 import reserve
from crossv6.wall53 import REFERENCE, SPAN, model
from crossv6.wall54 import ROOT, run

CASES = {}
for k in [5, 6]:
    for i in (0, 1, 2, 4):
        CASES[f"g{i}{k}"] = (k, 3, 1, SPAN * i / 16, 0, None)
    CASES[f"refined{k}"] = (k, 3, 1, SPAN / 16, 8, None, True)
    CASES[f"cap{k}"] = (k, 3, 1, SPAN / 16, 8, None)
    for divisor in (128, 256):
        CASES[f"limit{divisor}_{k}"] = (k, 3, 0, SPAN / divisor, 0, None)
    CASES[f"short{k}"] = (k, 3, 0, SPAN / 64, 0, None)
    for i in (0, 1, 2):
        CASES[f"dry{i}{k}"] = (k, 3, 0, SPAN * 2**i / 32, 8 if i == 1 else 0, None)
    for label, n in (("two", 2), ("four", 4)):
        CASES[f"{label}{k}"] = (k, n, 0, SPAN / 16, 0, None)
    for d in (1, 2):
        for i in (1, 2, 4):
            CASES[f"patch{d}{i}{k}"] = (k, 3, 1, SPAN / i, 0, SPAN / d)

STATIC = [
    (f"g1{k}", k, order, scale)
    for k in (5, 6)
    for order, scale in ((0, 1), (3, 1), (3, 0))
]


def validate(name, r):
    level, order, ratio, length, arc, radius, *extra = CASES[name]
    m = model(level)
    m["layers"][0]["material"]["tensileStrength"] *= ratio
    if (
        name != r["name"]
        or r.get("refine", False) != bool(extra)
        or r["model"] != m
        or r["order"] != order
        or r["length"] != length
        or r.get("radius") != radius
        or r["designApproval"] is not False
        or r["globalFS"] is not None
    ):
        raise ValueError("Invalid study inputs")
    history = r["history"]
    days = [30, 60, 90, 90.25, 90.5, 90.75, 91, *range(106, 212, 15)]
    service = [v for v in history if "day" in v]
    path = history[len(service) :]
    extra = r.get("arc", [])
    complete = r["stop"] == "budget"
    if (
        not history
        or [v["day"] for v in service] != days[: len(service)]
        or history[: len(service)] != service
        or (path and len(service) != len(days))
        or (complete and (not path or path[-1]["factor"] != 2.5))
        or (
            not complete
            and (r["stop"] not in ("service", "reduction") or not r["failed"])
        )
        or len(extra) > arc
        or (arc and complete and not r.get("arcStop"))
    ):
        raise ValueError("Incomplete study")
    if not all(
        0 <= v["residual"] <= 1.0e-8 and np.isfinite(v["crestUx"])
        for v in history + extra
    ):
        raise ValueError("Invalid equilibrium")
    if not all(
        0 <= v["frictionUse"] <= 1 + 1.0e-8 and v["normal"] > 0 for v in path + extra
    ):
        raise ValueError("Contact violation")
    factors = [v["factor"] for v in path]
    if any(not 0 < x <= 0.25 for x in np.diff([1.0, *factors])):
        raise ValueError("Nonmonotone load path")
    if complete and any(f not in factors for f in (1.25, 1.5, 1.75, 2.0, 2.25, 2.5)):
        raise ValueError("Skipped nominal factor")
    if extra and (
        not complete
        or not all(
            1 <= v["factor"] <= 8
            and np.isfinite([v["work"], v["lagged"]]).all()
            and len(v["bands"]) == 3
            for v in extra
        )
    ):
        raise ValueError("Invalid continuation")
    return {
        "length": length,
        "radius": radius,
        "order": order,
        "stop": r["stop"],
        "service": r.get("service"),
        "final": path[-1] if complete else None,
        "factors": factors,
        "arc": extra,
        "arcStop": r.get("arcStop"),
        "failed": r["failed"],
        "maxResidual": max(v["residual"] for v in history + extra),
        "waterError": max(abs(v["water"]) for v in service),
    }


def change(a, b):
    if not a["final"] or not b["final"] or a["factors"] != b["factors"]:
        return None
    x, y = (row["final"]["crestUx"] for row in (a, b))
    return 100 * abs(x - y) / abs(y) if y else None


def summarize():
    from crossv6.report54 import export

    cases = {
        name: validate(name, json.loads((ROOT / (name + ".json")).read_text()))
        for name in CASES
    }
    static = []
    for source, level, order, scale in STATIC:
        r = json.loads((ROOT / f"static-{source}-{order}-{scale}.json").read_text())
        if (
            (r["source"], r["order"], r["scale"]) != (source, order, scale)
            or r["globalFS"] is not None
            or r["designApproval"] is not False
        ):
            raise ValueError("Static deck mismatch")
        for check in (r["base"], r["rough"]):
            if (
                check["factor"] != REFERENCE
                or check["feasible"] is not False
                or check["dualPa"] <= 0.1
                or max(check["residual"], check["dualResidual"]) >= 1e-6
            ):
                raise ValueError("Reference sign or certificate changed")
        if scale:
            b = r["bracket"]
            trials = {v["factor"]: v for v in b["trials"]}
            if not (
                0 < b["upper"] - b["lower"] <= 0.005
                and all(
                    max(v["residual"], v["dualResidual"]) < 1.0e-6 for v in b["trials"]
                )
                and trials[b["lower"]]["slackPa"] < -0.1
                and trials[b["upper"]]["dualPa"] > 0.1
            ):
                raise ValueError("Static bracket unresolved")
        static.append(r)
    mesh = {
        key[:-1]: change(val, cases[key[:-1] + "6"])
        for key, val in cases.items()
        if key.endswith("5")
    }
    pairs = [
        ("g1", "g2"),
        ("g2", "g4"),
        ("limit256_", "limit128_"),
        ("limit128_", "short"),
        ("short", "dry0"),
        ("dry0", "dry1"),
        ("dry1", "dry2"),
        ("two", "dry1"),
        ("dry1", "four"),
        ("cap", "g1"),
        ("refined", "cap"),
    ]
    pairs.extend((f"patch{d}{2 * i}", f"patch{d}{i}") for d in (1, 2) for i in (1, 2))
    sensitivity = {
        f"{a}/{b}": [change(cases[a + k], cases[b + k]) for k in "56"] for a, b in pairs
    }
    for key in ["cap/g1", "refined/cap"]:
        if not all(x is not None and x < 1.0e-5 for x in sensitivity[key]):
            raise ValueError("Different reference states before arc")
    data = {
        "cases": cases,
        "mesh": mesh,
        "sensitivity": sensitivity,
        "static": static,
        "reference": REFERENCE,
        "globalFS": None,
        "relativeError": None,
        "designApproval": False,
    }
    (ROOT / "summary.json").write_text(json.dumps(data, allow_nan=False, indent=2))
    export(data, ROOT)
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, choices=range(1, 17), default=1)
    parser.add_argument("--summarize-only", action="store_true")
    args = parser.parse_args()
    if not args.summarize_only:
        with ProcessPoolExecutor(args.workers) as pool:
            jobs = [pool.submit(run, name, *cfg) for name, cfg in CASES.items()]
            for j in jobs:
                j.result()
            jobs = [pool.submit(reserve, *cfg) for cfg in STATIC]
            for j in jobs:
                j.result()
    print(summarize()["sensitivity"])
