"""Reproduce the matched mesh and step controls without inferring a safety factor."""

import argparse
import csv
import json
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from crossv6.check57 import inspect, replay
from crossv6.control57 import control
from crossv6.coupled57 import Coupled
from crossv6.wall53 import REFERENCE
from crossv6.wall57 import ROOT, run
from general.localization import zones
from general.mesh import require

CASES = {
    f"L{k}T{t:g}" + ("half" if half else ""): (k, t, half)
    for t in (0.0, 1e-8)
    for k, half in [(5, False), (6, False), (6, True)]
}


def solve(name):
    k, t, half = CASES[name]
    run(k, t, half)
    if k == 6 and not half:
        control(t)
    inspect(name)


def read(name):
    return json.loads((ROOT / f"{name}.json").read_text())


def audit(d):
    require(
        d["stop"] in ("reduction", "cap", "drift")
        and d["globalFS"] is None
        and d["designApproval"] is False,
        "Unfinished or invalid run",
    )
    a = d["history"]
    prev = 0.0
    for r in a:
        key = r.get("day", 210 + r["factor"])
        require(
            key > prev
            and np.isfinite(list(r.values())).all()
            and r["normal"] > 0
            and 0 <= r["residual"] <= 1e-8
            and min(r["minJ"], r["minScaled"]) > 0.02
            and 0 <= r["frictionUse"] <= 1 + 1e-10
            and 0 <= r["loadedRemapped"] <= r["remapped"] <= 192 - r["outside"] <= 192,
            "State outside tolerances",
        )
        if "day" in r:
            require(
                abs(r["storage"] - r["exchange"]) < 1e-7 and abs(r["balance"]) < 1e-7,
                "Water balance",
            )
        prev = key
    require(any(x.get("day") == 211 for x in a), "Service incomplete")
    if d["stop"] == "cap":
        require(a[-1]["factor"] == 4.75, "Missing cap")
    if d["stop"] == "drift":
        require(abs(a[-1]["crestUx"]) > 0.26, "Drift stop mismatch")
    if d["stop"] == "reduction":
        require(
            0 < d["failed"][-1]["factor"] - a[-1]["factor"] <= 1 / 128,
            "Missing rejection",
        )
    return {r["factor"]: r for r in a if r.get("day", 211) == 211}


def difference(a, b):
    return {
        str(k): 100 * abs(a[k]["crestUx"] / b[k]["crestUx"] - 1)
        for k in sorted(a.keys() & b.keys())
    }


def certificate(trial):
    if "rejected" in trial:
        require(trial["feasible"] is None, "Rejected solve given a sign")
        return
    require(
        0 <= trial["residual"] < 1e-6
        and 0 <= trial["dualResidual"] < 1e-6
        and np.isfinite([trial["slackPa"], trial["dualPa"]]).all()
        and abs(trial["slackPa"] - trial["dualPa"]) < 0.1,
        "Unreliable static margin",
    )
    sign = True if trial["slackPa"] < -0.1 else False if trial["dualPa"] > 0.1 else None
    require(sign is trial["feasible"], "Invalid static sign")


def summarize():
    from crossv6.report57 import export

    cases = {}
    tables = {}
    history = []
    for name, params in CASES.items():
        d = read(name)
        require((d["level"], d["T"], d["half"]) == params, "Mismatched data")
        path = audit(d)
        tables[name] = path
        history.extend({"case": name, **x} for x in d["history"])
        checks = read("check-" + name)
        require(
            [v["factor"] for v in checks["crossed"]] == [4.0, REFERENCE],
            "Missing crossed control",
        )
        for trial in checks["crossed"]:
            certificate(trial)
        w = Coupled(*params[:2])
        for tag, f in [
            ("service", 1.0),
            ("2.5", 2.5),
            ("4.0", 4.0),
            ("end", max(path)),
        ]:
            if f > max(path):
                continue
            for trial in checks[tag]["checks"]:
                certificate(trial)
            checks[tag]["peakDofResidual"] = replay(w, name, tag, path[f])
            require(
                max(map(abs, checks[tag]["error"])) < 1e-3
                and [v["factor"] for v in checks[tag]["checks"]]
                == [f, REFERENCE, REFERENCE],
                "Mismatched equilibrium",
            )
        with np.load(ROOT / f"{name}-service.npz") as z:
            u = z["u"]
            x = z["updated"] - u[:-3].reshape(-1, 2)
            dx = u[:-3:2]
            base = (
                np.isclose(x[:, 1], -0.7)
                & (x[:, 0] >= -1e-10)
                & (x[:, 0] <= 1.3 + 1e-10)
            )
            require(len(dx[base]) == 65, "Unexpected trace")
            toe = u[-3]
            soil = dx[np.argmax(abs(dx))]
            trace = dx[base][np.argmax(abs(dx[base]))]
        if "persistentKinematics" in checks:
            rate = np.load(ROOT / f"{name}-shear.npy")
            require(
                rate.shape == (4, w.s.m.ne)
                and np.isfinite(rate).all()
                and rate.min() >= 0
                and rate.max() == checks["peakSharedRate"],
                "Bad shear field",
            )
            bands = []
            for threshold in (0.01, 0.02, 0.04, 0.08, 0.16):
                parts = zones(w.s.m, rate, 1.3, 0.7, threshold)["components"]
                regions = [
                    {"area": part["area"], "bounds": part["bounds"]}
                    for part in parts
                    if part["baseEdge"] and part["surfaceEdge"]
                ]
                bands.append({"threshold": threshold, "links": regions})
            require(
                [bool(v["links"]) for v in bands[:3]] == checks["persistentKinematics"],
                "Inconsistent connectivity",
            )
            checks["bands"] = bands
        cases[name] = {
            "stop": d["stop"],
            "rejected": len(d["failed"]),
            "last": d["history"][-1],
            "service": path[1.0],
            "toe": toe,
            "soil": soil,
            "baseSoil": trace,
            "firstFull": next(
                (f for f, r in path.items() if r["frictionUse"] >= 1 - 1e-7), None
            ),
            "checks": checks,
            "balance": sum(x.get("balance", 0.0) for x in d["history"]),
        }
    for t in (0.0, 1e-8):
        key = f"L6T{t:g}"
        h = tables[key + "half"]
        require(
            all(h[f] == r for f, r in tables[key].items() if f <= 2.5),
            "Half-step restart mismatch",
        )
        r = cases[key]
        r["meshPct"] = difference(tables[f"L5T{t:g}"], tables[key])
        r["stepPct"] = difference(tables[key], h)
        r["fixed"] = read(f"fixed{t:g}")
    result = {
        "cases": cases,
        "reference": REFERENCE,
        "globalFS": None,
        "relativeError": None,
        "designApproval": False,
    }
    (ROOT / "summary.json").write_text(
        json.dumps(result, allow_nan=False, indent=2) + "\n"
    )
    with (ROOT / "history.csv").open("w", newline="") as f:
        writer = csv.DictWriter(
            f, fieldnames=list(dict.fromkeys(k for r in history for k in r))
        )
        writer.writeheader()
        writer.writerows(history)
    export(result, ROOT)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, choices=range(1, 7), default=1)
    parser.add_argument("--summarize-only", action="store_true")
    args = parser.parse_args()
    if not args.summarize_only:
        with ProcessPoolExecutor(args.workers) as pool:
            list(pool.map(solve, CASES))
    print(len(summarize()["cases"]), "paths checked")
