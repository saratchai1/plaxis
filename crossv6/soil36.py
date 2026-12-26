"""Footing resolution, contact response and pressure interpolation screens."""

import csv
import json
from pathlib import Path
from statistics import mean

from scipy.optimize import minimize_scalar

from general import solve

from .soil33 import HOLES, wall
from .soil34 import cu
from .soil35 import PRESSURES, fit, plateau, samples

ROOT = Path("runs/soil36")
MESH = Path("examples/v7-footing.json")
SEARCH = Path("examples/v7-wall-search.json")


def endpoints(exclude):
    # Never train on the intermediate pressure or any peak of the test hole.
    def estimate(p):
        pairs = [
            (dict(a, pc=a["initialPressure"]), q)
            for a, k, q in samples(exclude)
            if k == p
        ]

        def loss(M):
            return mean((plateau(dict(a, M=M), p) - q) ** 2 for a, q in pairs)

        opt = minimize_scalar(loss, bounds=(0.95, 2.0), method="bounded")
        if not opt.success:
            raise ValueError(opt.message)
        return float(opt.x)

    return estimate(50), estimate(200)


def lab():
    for i in range(1, 6):
        low, high = endpoints(i)
        prior = fit(samples(i))
        for p, q in zip(PRESSURES, HOLES[i - 1][-1], strict=True):
            m = cu(i, p)
            a = m["material"]
            old = plateau(dict(a, M=prior), p)
            a.update(pc=a["initialPressure"], M=low + (high - low) * (p - 50) / 150)
            r = solve(m)
            value = r["peakQ"] / 1000
            if abs(value - plateau(a, p)) > 1e-4:
                raise ValueError("CU plateau mismatch")
            yield {
                "hole": i,
                "p": p,
                "plot": q,
                "old": old,
                "new": value,
                "M": a["M"],
                "excess": r["shearPath"][-1]["excessPressure"] / 1000,
                "sha256": r["sha256"],
            }


def variants():
    template = wall(side=6, base=6, vertical=2)
    w = template["wall"]
    ei = w["E"] * w["baseThickness"] ** 3 / 12
    for key, ref in [
        ("reference", 1),
        ("baseEI", ei),
        ("kn", w["kn"]),
        ("kt", w["kt"]),
        ("friction", w["friction"]),
    ]:
        for scale in [1] if key == "reference" else [0.5, 2]:
            m = dict(template, hydraulicTransfer="consistent", wall=w.copy())
            if key != "reference":
                m["wall"][key] = ref * scale
            yield key, scale, m


def sensitivity():
    for key, scale, m in variants():
        r = solve(m)
        s = r["states"][-1]
        n = m["mesh"]["base"] + 1
        normal = s["contactNormal"][:n]
        wt = r["interface"]["weights"][:n]
        load = sum(w * v for w, v in zip(wt, normal, strict=True))
        shear = sum(w * v for w, v in zip(wt, s["contactShear"][:n], strict=True))
        yield {
            "parameter": key,
            "scale": scale,
            "crest_mm": s["crestUx"] * 1000,
            "moment_kNm_per_m": max(abs(x) for f in s["baseEndForces"] for x in f[1::2])
            / 1000,
            "normal_kN_per_m": load / 1000,
            "frictionUse": abs(shear) / (load * m["wall"]["friction"]),
            "gap_mm": max(s["contactOpening"][:n]) * 1000,
            "uplift_kN_per_m": s["baseUplift"] / 1000,
            "maxWaterError": max(
                abs(t["water"]["cumulativeError"]) for t in r["states"]
            ),
            "sha256": r["sha256"],
        }


def searches():
    for name, step, drift in [
        ("drift", 0.5, 0.01),
        ("slide", 0.5, 0.08),
        ("half", 0.25, 0.08),
    ]:
        m = json.loads(SEARCH.read_text())
        m["failureSearch"].update(step=step, drift=drift)
        r = solve(m)
        yield {
            "case": name,
            "controls": m["failureSearch"],
            "sha256": r["sha256"],
            **r["failureSearch"],
        }


def save(name, rows):
    with (ROOT / name).open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def screens():
    ROOT.mkdir(exist_ok=True, parents=True)
    a = list(lab())
    save("cu_kPa.csv", a)
    for p in (*PRESSURES, None):
        print(
            p,
            [
                mean(abs(t[k] - t["plot"]) for t in a if not p or t["p"] == p)
                for k in ("old", "new")
            ],
            flush=True,
        )
    paths = list(searches())
    (ROOT / "searches.json").write_text(json.dumps(paths, allow_nan=False, indent=2))
    print([(t["case"], t["status"], t["interval"]) for t in paths], flush=True)
    b = list(sensitivity())
    save("contact.csv", b)
    return a, b, paths


def report(a, b, paths, r):
    data = [dict(cells=t["elements"], **t["checks"][-1]) for t in r["refinement"]]
    save("mesh.csv", data)
    template = Path(__file__).with_suffix(".html").read_text(encoding="utf8")
    raw = json.dumps(
        {"cu": a, "contact": b, "paths": paths, "mesh": data}, allow_nan=False
    )
    (ROOT / "report.html").write_text(
        template.replace("__DATA__", raw), encoding="utf8"
    )


def main():
    a, b, paths = screens()
    r = solve(json.loads(MESH.read_text()))
    (ROOT / "mesh.json").write_text(json.dumps(r, allow_nan=False))
    report(a, b, paths, r)


if __name__ == "__main__":
    main()
