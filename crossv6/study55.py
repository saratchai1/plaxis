"""Reproducible coupled water and wall checks."""

import argparse
import json
from concurrent.futures import ProcessPoolExecutor
from inspect import signature

import numpy as np

from crossv6.paired55 import audit_pair, paired
from crossv6.reserve54 import reserve
from crossv6.steady55 import steady
from crossv6.wall53 import REFERENCE
from crossv6.wall54 import setup
from crossv6.wall55 import FAILED, ROOT, WATER, run
from general.wall_limit import check_factor

CASES = {k: (k,) for k in FAILED}
FLOW = {}
for k in (5, 6):
    for i, t in enumerate([0.0, 1.0e-9, 1.0e-8]):
        n = f"flow{i}{k}"
        FLOW[n] = (k, t)
        CASES[n] = (f"g1{k}", t, 1, 2.5, 18 if i == 0 else 0)
    for l in (128, 256):
        source = f"limit{l}_{k}"
        for group, w, r, h in [
            ("fine", 4, 0, 0),
            ("matched", 1, 0, 0),
            ("half", 1, 4, 4),
        ]:
            CASES[f"{group}{l}_{k}"] = (source, 0, w, 2.5, 0, 1, True, 0.125, r, h)
CASES["wet6"] = ("g16", 1.0e-9, 1, 2.5, 0, 2, True, 0.125)
for k in ["g06", "patch246"]:
    for w, div in [(2, 1), (6, 1), (4, 2), (8, 2)]:
        CASES[f"{k}_{w}"] = (k, 0, w, 1, 0, div, True, 0.125)
    for steps in (1, 2, 3, 5, 6, 7, 10, 12):
        CASES[f"r{steps}_{k}"] = (
            k,
            0,
            4,
            1,
            0,
            1,
            True,
            0.125,
            steps,
            1 if steps % 2 else 2,
        )
for h, w in [(2, 2), (2, 4), (3, 4), (4, 4), (6, 4), (2, 8), (1, 8), (3, 8)]:
    CASES[f"hold{h}_{w}"] = ("g06", 0, w, 1, 0, 1, True, 0.125, 1, h)
for h in (4, 6):
    CASES[f"hold{h}_zero"] = ("limit256_6", 0, 4, 1, 0, 1, True, 0.125, 1, h)


def audit(n, d):
    config = signature(run).bind(n, *CASES[n])
    config.apply_defaults()
    for key, value in config.arguments.items():
        if (
            key != "arc"
            and d.get(key, config.signature.parameters[key].default) != value
        ):
            raise ValueError(f"{n} changed {key}")
    if d["globalFS"] is not None or d["designApproval"] is not False:
        raise ValueError("Unexpected release flag")
    history = d["history"]
    reduction = d.get("reduction", [])
    arc = d.get("arc", [])
    if (
        not history
        or d["stop"] not in ("service", "reduction", "budget")
        or (d["stop"] != "budget" and not d["failed"])
    ):
        raise ValueError(f"{n} unfinished")
    elapsed = 0.0
    for v in history:
        elapsed += v["dt"] / 86400
        if (
            v["dt"] <= 0
            or abs(v["day"] - elapsed) > 1e-8
            or abs(v["head"] - 1.4 * np.clip(elapsed - 90, 0, 1)) > 1.0e-8
        ):
            raise ValueError("Hydrograph mismatch")
    residual = max(t["residual"] for t in history + reduction + arc)
    if not all(0 <= t["residual"] <= 1.0e-8 for t in history + reduction + arc):
        raise ValueError("Equilibrium failure")
    if any(
        not (v["normal"] > 0 and 0 <= v["frictionUse"] <= 1.00000001)
        for v in reduction + arc
    ):
        raise ValueError("Contact bounds")
    service = d.get("service")
    if (service is not None) != (abs(elapsed - 211) < 1.0e-8):
        raise ValueError("Service mismatch")
    if service:
        if abs(d["trace"][0]) > 1e-9 or abs(d["trace"][-1] - 1.4) > 1e-9:
            raise ValueError("Interface boundary mismatch")
        if (
            not np.isfinite(d["pressure"]).all()
            or abs(d["distance"][-1] - 2.7) > 1.0e-9
        ):
            raise ValueError("Invalid flow trace")
    factors = [v["factor"] for v in reduction]
    if any(not 0 < x <= config.arguments["step"] for x in np.diff([1.0, *factors])):
        raise ValueError("Reduction steps")
    if d["stop"] == "budget" and (
        not service
        or (factors or [1])[-1] != d["maximum"]
        or (config.arguments["arc"] and not d.get("arcStop"))
    ):
        raise ValueError("Target missing")
    return {
        "source": d["source"],
        "schedule": [v["day"] for v in history],
        "factors": factors,
        "crestPath": [v["crestUx"] for v in reduction],
        "service": service,
        "stop": d["stop"],
        "failed": len(d["failed"]),
        "residual": residual,
        "water": max(abs(v["water"]["cumulativeError"]) for v in history),
        "final": reduction[-1] if reduction and factors[-1] == 2.5 else None,
        "arc": arc,
        "arcStop": d.get("arcStop"),
    }


def common(a, b):
    result = {}
    if a["service"] and b["service"] and a["schedule"] == b["schedule"]:
        result["1.0"] = 100 * abs(a["service"]["crestUx"] / b["service"]["crestUx"] - 1)
        for i in range(min(len(a["factors"]), len(b["factors"]))):
            if a["factors"][i] != b["factors"][i]:
                break
            result[str(a["factors"][i])] = 100 * abs(
                a["crestPath"][i] / b["crestPath"][i] - 1
            )
    return result


def sensitivity(a, b):
    if (
        not a["final"]
        or not b["final"]
        or a["schedule"] != b["schedule"]
        or a["factors"] != b["factors"]
    ):
        return None
    return 100 * abs(a["final"]["crestUx"] / b["final"]["crestUx"] - 1.0)


def certify(n, level, *, root=ROOT):
    cert = reserve(n, level, 3, 1, root=root)
    b = cert["bracket"]
    trials = {v["factor"]: v for v in b["trials"]}
    if trials[b["lower"]]["slackPa"] >= -0.1 or trials[b["upper"]]["dualPa"] <= 0.1:
        _, s = setup(level, 3, 1, 0)
        s.p[:] = json.loads((root / f"{n}.json").read_text())["pressure"]
        for tag, sign in (("lower", -1), ("upper", 1)):
            f = b[tag]
            row = trials[f]
            if -0.1 <= row["slackPa"] and row["dualPa"] <= 0.1:
                b.setdefault("unresolved", []).append(f)
                for side in (sign, -sign):
                    check = check_factor(s, 1.4, f + side / 2048)
                    if check["feasible"] is None or check["feasible"] != (side < 0):
                        raise ValueError("Unresolved static endpoint")
                    b["trials"].append(check)
                    b["lower" if side < 0 else "upper"] = check["factor"]
                break
        (root / f"static-{n}-3-1.json").write_text(json.dumps(cert, allow_nan=False))
    return cert


def summarize():
    from crossv6.report55 import export

    cases = {}
    flow = {}
    for n in CASES:
        d = json.loads((ROOT / f"{n}.json").read_text())
        cases[n] = audit(n, d)
        if n not in FLOW:
            continue
        level, t = FLOW[n]
        cert = json.loads((ROOT / f"static-{n}-3-1.json").read_text())
        b = cert["bracket"]
        a = {v["factor"]: v for v in b["trials"]}
        ref = cert["base"]
        if not (
            cert["source"] == n
            and cert["scale"] == 1
            and cert["order"] == 3
            and ref["factor"] == REFERENCE
            and ref["dualPa"] > 0.1
            and 0 < b["upper"] - b["lower"] <= 0.005
            and a[b["lower"]]["slackPa"] < -0.1
            and a[b["upper"]]["dualPa"] > 0.1
            and all(
                max(v["residual"], v["dualResidual"]) < 1.0e-6
                for v in [*a.values(), ref]
            )
        ):
            raise ValueError("Static certificate mismatch")
        v = d["history"][-1]
        flow[n] = {
            "T": t,
            "steady": steady(level, t),
            "inlet": v["water"]["rightIn"] / v["dt"],
            "outlet": v["water"]["leftOut"] / v["dt"],
            "uplift": v["uplift"],
            "toe": v["toe"] / WATER,
            "heel": v["heel"] / WATER,
            "qMid": v["qMid"],
            "static": [b["lower"], b["upper"]],
            "dualPa": ref["dualPa"],
        }
    recovery = {
        k: [n for n, v in cases.items() if v["source"] == k and v["service"]]
        for k in FAILED
    }
    delta = {
        f"{g}{k}": sensitivity(cases[f"{g}256_{k}"], cases[f"{g}128_{k}"])
        for g in ("fine", "matched", "half")
        for k in (5, 6)
    }
    result = {
        "cases": cases,
        "paired": {
            str(k): audit_pair(json.loads((ROOT / f"paired{k}.json").read_text()), k)
            for k in (5, 6)
        },
        "recovery": recovery,
        "flow": flow,
        "sensitivity": delta,
        "matchedPrefix": {
            label: common(
                cases[label[:-1] + "256_" + label[-1]],
                cases[label[:-1] + "128_" + label[-1]],
            )
            for label in delta
        },
        "globalFS": None,
        "designApproval": False,
        "reference": REFERENCE,
    }
    (ROOT / "summary.json").write_text(json.dumps(result, indent=2, allow_nan=False))
    export(result, ROOT)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=1, choices=range(1, 17))
    parser.add_argument("--summarize-only", action="store_true")
    args = parser.parse_args()
    if not args.summarize_only:
        with ProcessPoolExecutor(args.workers) as pool:
            jobs = [pool.submit(run, n, *cfg) for n, cfg in CASES.items()]
            for j in jobs:
                j.result()
            jobs = [pool.submit(certify, n, k) for n, (k, t) in FLOW.items()]
            for j in jobs:
                j.result()
        for k in (5, 6):
            paired(k)
    summary = summarize()
    print(summary["sensitivity"])
    if not all(summary["recovery"].values()):
        raise SystemExit("Unrecovered service case")
