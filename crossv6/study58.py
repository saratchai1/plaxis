"""Matched replay, adaptive selection, pseudo-arclength and stress admissibility."""

import argparse
import csv
import itertools
import json
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from crossv6.adapt58 import choose
from crossv6.arc58 import read, trace
from crossv6.check58 import check, equations, load
from crossv6.path58 import ROOT, run
from crossv6.resume58 import resume
from crossv6.retry58 import retry
from crossv6.study57 import certificate
from crossv6.wall53 import REFERENCE
from general.localization import zones
from general.mesh import require

CASES = {
    f"L{k}T{t:g}" + ("C" if corner else ""): (k, t, corner)
    for t in (0.0, 1e-8)
    for corner in (False, True)
    for k in (5, 6)
}
FINE = [n for n, v in CASES.items() if v[0] == 6]
ARCS = {"arc" + n: (n, False) for n in CASES}
ARCS.update({"arc" + n + "half": (n, True) for n in FINE if n.endswith("C")})


def schedule(name):
    run(*CASES[name])


def follow(key):
    n, h = ARCS[key]
    if read(n)["stop"] == "ready":
        trace(n, h)
        retry(key)
        if key.endswith("C"):
            resume(key)


def verify(key):
    n = ARCS[key][0] if key in ARCS else key
    if read(n)["stop"] != "ready":
        return
    path = ROOT / (key + ".npz" if key in ARCS else key + "-4.0.npz")
    data = check(n, path)
    (ROOT / f"check-{key}.json").write_text(json.dumps(data, allow_nan=False))


def stress(key, n, file):
    d = read("check-" + key)
    require(d.get("materialBasis") == "unreduced", "Invalid strength basis")
    w = load(n, file)
    err = equations(w)[-1]
    require(
        abs(err - d["error"]) < 1e-8 and w.factor == d["factor"], "Unmatched geometry"
    )
    for tag in ("same", "reference", "withoutJump"):
        certificate(d[tag])
        require(
            d[tag]["factor"] == (w.factor if tag == "same" else REFERENCE),
            "Incorrect target",
        )
    return d, w


def at_drift(rows, mm):
    for a, b in itertools.pairwise(rows):
        lo, hi = -1000 * a["crestUx"], -1000 * b["crestUx"]
        if lo <= mm <= hi and hi > lo:
            return a["factor"] + (mm - lo) * (b["factor"] - a["factor"]) / (hi - lo)
    return None


def accepted(row):
    require(
        0 <= row["residual"] <= 1e-8
        and min(row["minJ"], row["minScaled"]) > 0.02
        and 0 <= row["frictionUse"] <= 1 + 1e-9
        and row["normal"] > 0,
        "Unacceptable equilibrium",
    )


def summarize():
    from crossv6.report58 import export

    paths = {}
    arcs = {}
    transfer = {}
    csvrows = []
    for name, params in CASES.items():
        d = read(name)
        require(
            d["stop"] in ("ready", "service", "reduction")
            and (d["level"], d["T"], d["corner"]) == params
            and d["globalFS"] is None
            and d["designApproval"] is False,
            "Incomplete history",
        )
        for x in d["history"]:
            accepted(x)
            csvrows.append({"case": name, **x})
        item = {"stop": d["stop"], "cuts": len(d["failed"])}
        paths[name] = item
        if d["stop"] != "ready":
            require(bool(d["failed"]), "Missing failure")
            continue
        item["service"] = next(r for r in d["history"] if r.get("day") == 211.0)
        item["last"] = d["history"][-1]
        require(item["last"]["factor"] == 4.0, "No branch point")
        item["static"], _ = stress(name, name, ROOT / f"{name}-4.0.npz")
    for name in FINE:
        if paths[name]["stop"] == "ready":
            transfer[name] = choose(name)
    for key, (name, half) in ARCS.items():
        if paths[name]["stop"] != "ready":
            continue
        d = read(key)
        require(
            d["source"] == name
            and d["half"] == half
            and d["stop"] in ("drift", "cutback", "quality", "budget")
            and d["globalFS"] is None
            and not d["designApproval"],
            "Incomplete arc",
        )
        a = d["history"]
        f = 4.0
        for x in a:
            accepted(x)
            require(
                abs(x["factor"] - f - x["df"]) < 1e-10
                and abs(x["slope"]) <= 1.000001
                and x["peakPlastic"] >= 0,
                "Bad arc",
            )
            f = x["factor"]
            csvrows.append({"case": key, **x})
        if d["stop"] == "cutback":
            require(d["failed"][-1]["ds"] <= 0.0275, "Missing cutback")
        if d["stop"] == "drift":
            require(abs(a[-1]["crestUx"]) > 0.39, "Invalid stop")
        if d["stop"] == "quality":
            require(a[-1]["minScaled"] < 0.04, "Invalid quality stop")
        result = {"stop": d["stop"], "cuts": len(d["failed"]), "count": len(a)}
        arcs[key] = result
        if d["stop"] == "cutback" and a:
            probe = read("retry-" + key)
            require(
                probe["attempt"] == d["failed"][-1] and probe["key"] == key,
                "Mismatched independent retry",
            )
            if probe["accepted"]:
                accepted(probe["row"])
                trial = load(name, ROOT / f"retry-{key}.npz")
                require(
                    probe["row"]["ds"] == probe["attempt"]["ds"]
                    and trial.factor == probe["row"]["factor"]
                    and abs(equations(trial)[-1] - probe["error"]) < 1.0e-8,
                    "Retry mismatch",
                )
                csvrows.append({"case": "retry-" + key, **probe["row"]})
                if key.endswith("C"):
                    followup = read("resume-" + key)
                    require(
                        followup["source"] == key
                        and followup["stop"]
                        in ("drift", "quality", "cutback", "budget"),
                        "Unfinished continuation",
                    )
                    before = trial.factor
                    for step in followup["history"]:
                        accepted(step)
                        require(
                            abs(before + step["df"] - step["factor"]) < 1e-10,
                            "Invalid resumed step",
                        )
                        before = step["factor"]
                        csvrows.append({"case": "resume-" + key, **step})
                    terminal = load(name, ROOT / f"resume-{key}.npz")
                    final = followup["static"]
                    require(
                        final["materialBasis"] == "unreduced"
                        and before == terminal.factor == final["factor"]
                        and abs(equations(terminal)[-1] - final["error"]) < 1e-8,
                        "Continuation mismatch",
                    )
                    for label in ("same", "reference", "withoutJump"):
                        certificate(final[label])
                    result["resume"] = followup
            result["retry"] = probe
        cert, w = stress(key, name, ROOT / f"{key}.npz")
        require(f == cert["factor"], "Wrong arc state")
        result["static"] = cert
        if not a:
            continue
        result.update(
            last=a[-1],
            minSlope=min(r["slope"] for r in a),
            atMM={
                str(mm): at_drift([paths[name]["last"], *a], mm)
                for mm in [200, 250, 300, 350]
            },
        )
        if len(a) >= 2:
            rate = np.load(ROOT / f"{key}-plastic.npy")
            require(
                rate.shape == w.s.soil.hist.shape
                and np.isfinite(rate).all()
                and rate.min() >= 0,
                "Invalid plastic shear",
            )
            groups = []
            for threshold in (0.01, 0.02, 0.04, 0.08):
                regions = zones(w.s.m, rate, 1.3, 0.7, threshold)["components"]
                groups.append(
                    [
                        {"area": g["area"], "bounds": g["bounds"]}
                        for g in regions
                        if g["baseEdge"] and g["surfaceEdge"]
                    ]
                )
            require(
                [bool(g) for g in groups] == a[-1]["plasticLinks"],
                "Incorrect plastic links",
            )
            result["regions"] = groups
    for source, decision in transfer.items():
        chosen = decision["selected"]
        key = "arc" + chosen
        decision["continuation"] = key
        decision["stop"] = arcs[key]["stop"]
        series = [
            {"phase": "load", "mesh": source, **v} for v in read(source)["history"]
        ]
        if chosen != source:
            series.append({"phase": "regrid", "mesh": chosen, **paths[chosen]["last"]})
        series.extend(
            {"phase": "arc", "mesh": chosen, **v} for v in read(key)["history"]
        )
        if arcs[key].get("retry", {}).get("accepted"):
            series.append(
                {"phase": "retry", "mesh": chosen, **arcs[key]["retry"]["row"]}
            )
        if "resume" in arcs[key]:
            decision["stop"] = arcs[key]["resume"]["stop"]
            series.extend(
                {"phase": "resume", "mesh": chosen, **v}
                for v in arcs[key]["resume"]["history"]
            )
        (ROOT / f"adaptive-{source}.json").write_text(
            json.dumps(series, allow_nan=False)
        )
    data = {
        "paths": paths,
        "arcs": arcs,
        "transfer": transfer,
        "reference": REFERENCE,
        "globalFS": None,
        "relativeError": None,
        "designApproval": False,
    }
    (ROOT / "summary.json").write_text(
        json.dumps(data, allow_nan=False, indent=2) + "\n"
    )
    with (ROOT / "history.csv").open("w", newline="") as file:
        writer = csv.DictWriter(
            file, fieldnames=list(dict.fromkeys(k for row in csvrows for k in row))
        )
        writer.writeheader()
        writer.writerows(csvrows)
    export(data, ROOT)
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, choices=range(1, 11), default=1)
    parser.add_argument("--summarize-only", action="store_true")
    parser.add_argument("--checks-only", action="store_true")
    args = parser.parse_args()
    if not args.summarize_only:
        with ProcessPoolExecutor(args.workers) as pool:
            if not args.checks_only:
                list(pool.map(schedule, CASES))
                # Select the continuation before running the comparison branches.
                selected = [
                    "arc" + choose(n)["selected"]
                    for n in FINE
                    if read(n)["stop"] == "ready"
                ]
                list(
                    pool.map(follow, selected + [n for n in ARCS if n not in selected])
                )
            list(pool.map(verify, [*CASES, *ARCS]))
    print(len(summarize()["arcs"]), "arcs audited")
