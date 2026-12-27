"""Reproduce the failed-plane controls and moving-load matched-grid study."""

import argparse
import csv
import json
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from crossv6.adapt59 import adaptive
from crossv6.check58 import equations, load
from crossv6.drive59 import REFERENCE, ROOT, drive, read, restart, verify
from crossv6.follower59 import stage
from crossv6.recover59 import OLD, control, recover
from crossv6.study57 import certificate
from crossv6.study58 import accepted, at_drift
from general.mesh import require

T = (0.0, 1e-8)
LOAD = {f"L{k}T{t:g}C": (k, t) for t in T for k in (4, 5, 6)}
DRIVE = {
    "drive" + name + ("half" if h else ""): (k, t, h)
    for name, (k, t) in LOAD.items()
    for h in ([False, True] if k == 6 else [False])
}

DRIVE.update(
    {key.replace("drive", "sweep"): value for key, value in list(DRIVE.items())}
)


def eligible(name):
    k, t, _ = DRIVE[name]
    d = read(f"L{k}T{t:g}C")
    return (
        any(x["factor"] == 3.5 for x in d["history"])
        if name.startswith("sweep")
        else d["stop"] == "ready"
    )


def prepare(t):
    from crossv6.arc58 import trace
    from crossv6.path58 import run
    from crossv6.retry58 import retry

    if not (OLD / f"L5T{t:g}C.json").exists():
        run(5, t, True)
    src = f"L6T{t:g}C"
    key = "arc" + src + "half"
    if not all(
        (OLD / n).exists()
        for n in (src + ".json", key + ".json", key + ".npz", "retry-" + key + ".json")
    ):
        run(6, t, True)
        trace(src, True)
        retry(key)
    if not (OLD / f"arc{src}.json").exists():
        trace(src)


def solve(name):
    if name in LOAD:
        stage(*LOAD[name])
    elif name in DRIVE:
        k, t, h = DRIVE[name]
        if eligible(name):
            drive(k, t, h, early=name.startswith("sweep"))
    else:
        kind, t = name
        (recover if kind == "recover" else control)(t)


def static(name):
    data = {}
    if name in LOAD:
        k, t = LOAD[name]
        for label in ("3.5", "3.875", "4.0"):
            if not any(r["factor"] == float(label) for r in read(name)["history"]):
                continue
            path = ROOT / f"{name}-{label}.npz"
            w, _ = restart(k, t, path)
            data[label] = verify(w, static=True)
    else:
        k, t, _ = DRIVE[name]
        if not eligible(name):
            return
        path = ROOT / f"{name}-end.npz"
        w, _ = restart(k, t, path)
        data["end"] = verify(w, static=True, fractions=name.startswith("sweep"))
    (ROOT / f"checks-{name}.json").write_text(json.dumps(data, allow_nan=False))


def validated(name):
    data = read("checks-" + name)
    if name in LOAD:
        expected = {
            s
            for s in ("3.5", "3.875", "4.0")
            if any(r["factor"] == float(s) for r in read(name)["history"])
        }
        require(
            set(data) == expected
            and all(float(k) == v["factor"] for k, v in data.items()),
            "Incomplete load checks",
        )
    for v in data.values():
        require(v["freeError"] < 0.001, "Unbalanced restart")
        tags = ["same", "reference", "withoutJump"]
        if name.startswith("sweep"):
            tags.extend(["jump25", "jump50", "jump75"])
        for tag in tags:
            certificate(v[tag])
            require(
                v[tag]["factor"] == (v["factor"] if tag == "same" else REFERENCE),
                "Wrong query",
            )
    return data


def old(n):
    return json.loads((OLD / f"{n}.json").read_text())


def recovery(t):
    name = f"recover{t:g}"
    d = read(name)
    previous = old(d["source"])
    alt = read(f"control{t:g}")
    rows = d["history"]
    require(
        d["stop"] in ("budget", "comparison", "cutback") and bool(rows),
        "Recovery failed",
    )
    require(
        d["prior"] == previous["failed"][-1] and rows[0]["ds"] == d["prior"]["ds"],
        "Changed rejection plane",
    )
    for i, row in enumerate(rows):
        accepted(row)
        w = load(previous["source"], ROOT / f"{name}-{i}.npz")
        require(
            row["errors"][-1] == row["residual"]
            and w.factor == row["factor"]
            and abs(equations(w)[-1] - row["freeError"]) < 1e-8,
            "Restart mismatch",
        )
    require(
        alt[-1]["ds"] == rows[0]["ds"] and alt[0]["ds"] == alt[-1]["ds"] / 2,
        "Control mismatch",
    )
    base = old(previous["source"])["history"][-1]
    normal = [base, *old(d["source"].removesuffix("half"))["history"]]
    delta = {}
    if "rejected" not in alt[-1]:
        accepted(alt[-1])
        with (
            np.load(ROOT / f"{name}-0.npz") as a,
            np.load(ROOT / f"alternate{t:g}.npz") as b,
        ):
            delta = {
                "maxDOF": abs(a["u"] - b["u"]).max(),
                "factor": abs(float(a["f"]) - float(b["f"])),
            }
    return {
        "history": rows,
        "stop": d["stop"],
        "prior": d["prior"],
        "controls": alt,
        "difference": delta,
        "nominal250": at_drift(normal, 250),
        "half250": at_drift([base, *previous["history"], *rows], 250),
    }


def matched(paths, t):
    out = {}
    for label, level, tail in [
        ("L4-L5", 4, ""),
        ("L5-L6", 5, ""),
        ("L6-half", 6, "half"),
    ]:
        a, b = (
            paths.get(f"sweepL{k}T{t:g}C{suffix}", {}).get("points", {})
            for k, suffix in [(level, ""), (min(level + 1, 6), tail)]
        )
        diff = {x: 100 * abs(a[x] / b[x] - 1) for x in a if x in b}
        out[label] = {
            "percent": diff,
            "maxPct": max(diff.values(), default=None),
            "complete": set(diff) == {str(x) for x in range(270, 391, 30)},
        }
    return out


def summarize():
    from crossv6.report59 import export

    records = []
    result = {
        "globalFS": None,
        "relativeError": None,
        "designApproval": False,
        "reference": REFERENCE,
        "recovered": {},
        "loads": {},
        "paths": {},
        "adaptive": {},
        "matched": {},
    }
    for t in T:
        data = recovery(t)
        result["recovered"][f"{t:g}"] = data
        records.extend({"case": f"recover{t:g}", **x} for x in data["history"])
    for name, (k, t) in LOAD.items():
        d = read(name)
        require(
            d["stop"] in ("ready", "reduction") and d["level"] == k and d["T"] == t,
            "Incomplete service",
        )
        a = d["history"]
        for row in a:
            accepted(row)
            if "day" in row:
                require(abs(row["balance"]) < 1e-7, "Water imbalance")
        records.extend({"case": name, **x} for x in a)
        base = (
            old(name)["history"]
            if k in (5, 6) and (OLD / f"{name}.json").exists()
            else []
        )
        same = {r["factor"]: r for r in base if "day" not in r}
        changes = {
            str(r["factor"]): 100 * (r["crestUx"] / same[r["factor"]]["crestUx"] - 1)
            for r in a
            if "day" not in r and r["factor"] in same
        }
        result["loads"][name] = {
            "service": next(r for r in a if r.get("day") == 211),
            "last": a[-1],
            "stop": d["stop"],
            "changes": changes,
            "checks": validated(name),
        }
    for name, (k, t, h) in DRIVE.items():
        if not eligible(name):
            continue
        d = read(name)
        a = d["history"]
        source = f"L{k}T{t:g}C"
        start = 3.5 if name.startswith("sweep") else 4.0
        initial = next(x for x in read(source)["history"] if x["factor"] == start)
        require(
            d["source"] == source and d["initial"]["factor"] == start, "Wrong start"
        )
        if d["stop"] == "drift":
            require(
                -(a[-1] if a else initial)["crestUx"] >= 0.39 - 1e-9, "Incomplete drift"
            )
        require(
            d["stop"] in ("drift", "quality", "cutback") and h == d["half"],
            "Unfinished path",
        )
        for row in a:
            accepted(row)
            require(
                row["freeError"] < 0.001 and row["errors"][-1] <= 1e-8, "Equilibrium"
            )
            if "mm" in row:
                require(
                    abs(row["crestUx"] * 1000 + row["mm"]) < 2.0e-6,
                    "Mismatch at controlled displacement",
                )
        records.extend({"case": name, **x} for x in a)
        end = validated(name)["end"]
        require(
            end["factor"] == (a[-1] if a else d["initial"])["factor"],
            "Inconsistent final factor",
        )
        w, _ = restart(k, t, ROOT / f"{name}-end.npz")
        require(
            abs(verify(w)["freeError"] - end["freeError"]) < 1e-8, "End state mismatch"
        )
        result["paths"][name] = {
            "end": end,
            "last": a[-1] if a else None,
            "stop": "outside" if not a and d["stop"] == "drift" else d["stop"],
            "cuts": len(d["failed"]),
            "points": {str(r["mm"]): r["factor"] for r in a if "mm" in r},
        }
    for t in T:
        result["matched"][f"{t:g}"] = matched(result["paths"], t)
        choices = adaptive(t)
        result["adaptive"][f"{t:g}"] = choices
        (ROOT / f"adaptive{t:g}.json").write_text(
            json.dumps(choices, allow_nan=False, indent=2) + "\n"
        )
    (ROOT / "summary.json").write_text(
        json.dumps(result, allow_nan=False, indent=2) + "\n"
    )
    with (ROOT / "history.csv").open("w", newline="") as f:
        writer = csv.DictWriter(
            f, fieldnames=list(dict.fromkeys(k for r in records for k in r))
        )
        writer.writeheader()
        writer.writerows(records)
    export(result, ROOT)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, choices=range(1, 11), default=1)
    parser.add_argument("--summarize-only", action="store_true")
    parser.add_argument("--checks-only", action="store_true")
    args = parser.parse_args()
    if not args.summarize_only:
        with ProcessPoolExecutor(args.workers) as pool:
            if not args.checks_only:
                list(pool.map(prepare, T))
                list(
                    pool.map(
                        solve,
                        [
                            *LOAD,
                            *[(kind, t) for kind in ("recover", "control") for t in T],
                        ],
                    )
                )
                list(pool.map(solve, DRIVE))
            list(pool.map(static, [*LOAD, *DRIVE]))
    print(len(summarize()["paths"]), "paths audited")
