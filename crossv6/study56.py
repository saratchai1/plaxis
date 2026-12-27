"""Regenerate the one-way wall study and reject incomplete evidence."""

import argparse
import csv
import json
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from crossv6.current56 import current, initial
from crossv6.pressure56 import ROOT, pressure
from crossv6.static56 import check
from crossv6.wall53 import REFERENCE
from crossv6.wall56 import study
from general.mesh import require

CASES = [(k, t) for t in [0.0, 1e-8] for k in range(1, 7)]


def run(pair):
    k, t = pair
    pressure(k, t)
    if k >= 5:
        check(k, t)
        initial(k, t)
    study(k, t)
    if k >= 5:
        current(k, t)
    if k == 6:
        study(k, t, True)


def audit(d):
    a = d["history"]
    require(
        d["stop"] in ("drift", "budget", "reduction")
        and d["globalFS"] is None
        and d["designApproval"] is False,
        "Incomplete study",
    )
    prev = 0
    for x in a:
        key = x.get("day", 211 + x["factor"] - 1)
        require(
            key > prev
            and 0 <= x["residual"] <= 1e-8
            and min(x["minJ"], x["minScaled"]) > 0.02
            and x["normal"] > 0
            and 0 <= x["frictionUse"] <= 1 + 1e-10
            and 0 <= x["openWidth"] <= 1.300001,
            "Invalid accepted state",
        )
        require(
            np.isfinite([v for v in x.values() if v is not None]).all(),
            "Nonfinite result",
        )
        prev = key
    require(
        d["stop"] != "reduction"
        or 0 < d["failed"][-1]["factor"] - a[-1]["factor"] <= 1 / 128,
        "Missing rejected trial",
    )
    return [next(x for x in a if x.get("day", x["factor"]) == v) for v in (211, 2.5)]


def changes(a, b):
    return [
        100 * abs(x["crestUx"] / y["crestUx"] - 1) for x, y in zip(a, b, strict=True)
    ]


def summarize():
    from crossv6.report56 import export

    cases = {}
    records = []
    for k, t in CASES:
        code = f"{k}_{t:g}"
        water = np.load(ROOT / f"water{code}.npy")
        require(
            len(water) == 15
            and np.isfinite(water).all()
            and water[:, 0].sum() == 211 * 86400
            and max(abs(water[:, 4])) < 1e-6,
            "Pressure replay",
        )
        for kind in ["wall", "half"] if k == 6 else ["wall"]:
            name = kind + code
            d = json.loads((ROOT / f"{name}.json").read_text())
            require((d["level"], d["T"]) == (k, t), "Case mismatch")
            a = audit(d)
            if d["stop"] == "budget":
                require(
                    d["history"][-1]["factor"] == (2.5 if kind == "half" else 4),
                    "Short run",
                )
            if d["stop"] == "drift":
                require(abs(d["history"][-1]["crestUx"]) > 0.26, "Invalid drift stop")
            require(
                a[0]["smallBeamCrest"] == water[-1, 3], "Inconsistent pressure history"
            )
            last = d["history"][-1]
            with np.load(ROOT / f"{name}.npz") as z:
                np.testing.assert_allclose(
                    z["initial"] + z["u"][:-3].reshape(-1, 2), z["updated"]
                )
                require(
                    z["u"][-1] == last["rotation"]
                    and len(z["initial"]) == water.shape[1] - 5,
                    "Geometry mismatch",
                )
            cases[name] = {
                "checkpoints": a,
                "last": last,
                "stop": d["stop"],
                "cuts": len(d["failed"]),
                "maxResidual": max(x["residual"] for x in d["history"]),
            }
            records.extend({"case": name, **x} for x in d["history"])
        c = cases["wall" + code]
        if k >= 5:
            s = json.loads((ROOT / f"static-reference{code}-3-1.json").read_text())
            np.testing.assert_array_equal(
                json.loads((ROOT / f"reference{code}.json").read_text())["pressure"],
                water[-1, 5:],
            )
            b = s["bracket"]
            trials = {x["factor"]: x for x in b["trials"]}
            lo, hi = b["lower"], b["upper"]
            require(
                0 < hi - lo <= 0.005
                and trials[lo]["slackPa"] < -0.1
                and trials[hi]["dualPa"] > 0.1,
                "Unresolved endpoints",
            )
            require(
                all(
                    s[tag]["factor"] == REFERENCE
                    and s[tag]["feasible"] is False
                    and s[tag]["dualPa"] > 0.1
                    for tag in ("base", "rough")
                ),
                "Review reference result",
            )
            result = json.loads((ROOT / f"current-wall{code}.json").read_text())
            require(
                [(v["withJump"], v["factor"]) for v in result["trials"]]
                == [
                    (j, f)
                    for j in (True, False)
                    for f in (c["last"]["factor"], REFERENCE)
                ],
                "Missing updated checks",
            )
            c["current"] = result
            c["initial"] = json.loads((ROOT / f"initial-wall{code}.json").read_text())
            require(
                [x["factor"] for x in c["initial"]] == [4.0, REFERENCE],
                "Missing control",
            )
            c["static"] = [lo, hi]
            c["dualPa"] = [s[tag]["dualPa"] for tag in ("base", "rough")]
        if k == 6:
            c["meshPct"] = changes(
                cases[f"wall5_{t:g}"]["checkpoints"], c["checkpoints"]
            )
            c["stepPct"] = changes(
                c["checkpoints"], cases["half" + code]["checkpoints"]
            )
    data = {
        "cases": cases,
        "reference": REFERENCE,
        "globalFS": None,
        "relativeError": None,
        "designApproval": False,
    }
    with (ROOT / "history.csv").open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(records[0]))
        writer.writeheader()
        writer.writerows(records)
    (ROOT / "summary.json").write_text(
        json.dumps(data, allow_nan=False, indent=2) + "\n"
    )
    export(data, ROOT)
    return data


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--workers", type=int, default=1, choices=range(1, 17))
    p.add_argument("--summarize-only", action="store_true")
    args = p.parse_args()
    if not args.summarize_only:
        with ProcessPoolExecutor(args.workers) as pool:
            list(pool.map(run, CASES))
    print(len(summarize()["cases"]), "cases verified")
