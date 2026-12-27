"""Controlled load and frozen-pressure diagnostics, all units SI."""

import itertools
import json
from copy import deepcopy
from pathlib import Path

import numpy as np

from crossv6.wall50 import case
from crossv6.wall51 import motion
from general.flood import WallSystem, weaken
from general.localization import shear
from general.wall_mechanism import interface, persistence
from general.wall_rocking import path_screen, support

ROOT = Path("runs/round52")


def refine_patch(model, halo=0):
    # Once the first side column and row below the underside are both
    # smaller than a base span, grow the patch instead of halving them again.
    # Index 2 is the next parent strip in the initial dyadic sequence.
    plan = ([2, 3], [4, 5, 6], [8, 9, 10])
    if halo:
        # Preserve patch6 and taper the adjacent parent-strip widths using
        # four, two and one subdivisions moving away from the refined core.
        plan = ([2, 3, 4, 5], list(range(4, 8 + halo)), list(range(8, 12)))
    for split, indices in zip(model["mesh"]["grading"]["refine"][3:], plan):
        split.update(side=indices, rows=indices, faces=False, tip=False)


def study(
    name,
    n=64,
    level=1,
    ratio=0,
    time=2,
    maximum=2.5,
    slit=None,
    tip=False,
    patch=False,
    halo=0,
):
    ROOT.mkdir(exist_ok=True, parents=True)
    m = case(0.3, ratio, level)
    m["mesh"]["base"] = n
    for stage in m["stages"][1:]:
        stage["steps"] *= time
    if tip:
        for split in m["mesh"]["grading"]["refine"][1:]:
            split.update(faces=False, tip=True)
    if patch:
        refine_patch(m, halo)
    system = WallSystem(m, relative_beam=True, slit=slit, nested=bool(ratio))
    r = {
        "name": name,
        "model": m,
        "cells": system.m.ne,
        "steps": [],
        "globalFS": None,
        "designApproval": False,
    }
    if slit:
        r["slit"] = slit
    file = ROOT / (name + ".json")

    def save():
        file.write_text(json.dumps(r, indent=2, allow_nan=False))

    def record(sys, s, f, i, j):
        base = support(
            s["contactNormal"][: n + 1],
            s["contactOpening"][: n + 1],
            sys.base.w["width"],
        )
        if base["contact"] == "detached":
            r["stop"] = "detached"
            r["steps"].append(
                {
                    "factor": f,
                    "stage": i,
                    "step": j,
                    "accepted": False,
                    "reason": "Loss of all underside contact",
                    "residual": s["iterations"][-1],
                    "gap": s["contactOpening"][: n + 1],
                    "pressure": s["contactNormal"][: n + 1],
                }
            )
            save()
            return None
        row = motion(sys, s, f)
        row.update(
            stage=i,
            step=j,
            accepted=True,
            iterations=s["iterations"],
            retries=s["searchRetries"],
            water=s["water"],
            forceError=s["equilibriumResidual"],
            interface=interface(s, sys.base, f),
            gap=s["contactOpening"][: n + 1],
            pressure=s["contactNormal"][: n + 1],
        )
        if "crack" in s:
            row["crack"] = s["crack"]
        r["steps"].append(row)
        save()
        return row

    h = 0.0
    try:
        for i, stage in enumerate(m["stages"]):
            old = h
            h, count = stage["head"], stage["steps"]
            for j in range(1, count + 1):
                head = old + (h - old) * j / count if stage.get("ramp") else h
                s = system.step(
                    head,
                    1.0 if i else j / count,
                    stage["duration"] / count,
                    robust=True,
                )
                if record(system, s, 1.0, i, j) is None:
                    return r
    except (ValueError, RuntimeError, FloatingPointError) as exc:
        r["stop"] = str(exc)
        r["steps"].append(
            {"stage": i, "step": j, "accepted": False, "reason": str(exc)}
        )
        save()
        return r
    current = system
    last = None
    f = 1.0
    while f < maximum:
        step = 0.25 if f < 2.5 else 0.125
        t = min(maximum, (int(f / step) + 1) * step)
        while True:
            trial = deepcopy(current)
            weaken(trial, system, t)
            try:
                s = trial.step(h, 1.0, 0.0, t, robust=True)
            except (ValueError, RuntimeError, FloatingPointError) as exc:
                r["steps"].append({"factor": t, "accepted": False, "reason": str(exc)})
                save()
                if t - f <= 1 / 64:
                    r["stop"] = "cutback"
                    save()
                    return r
                t = (t + f) / 2
                continue
            if not np.array_equal(trial.p, system.p):
                raise ValueError("Pressure changed")
            row = record(trial, s, t, 6, len(r["steps"]) + 1)
            if row is None:
                return r
            gamma = shear(trial.soil.ep - current.soil.ep)
            if last is not None:
                row["bands"] = persistence(
                    trial.m, last, gamma, m["wall"]["width"], m["wall"]["depth"], 0.0001
                )
            last = gamma
            current, f = trial, t
            break
    r["stop"] = "budget"
    save()
    return r


def rocking_check(n=64):
    """Verify a prescribed rigid tilt against a triangular spring-bed solution."""
    m = case(0.3, 1, 1)
    m["mesh"]["base"] = n
    system = WallSystem(m, relative_beam=True)
    b = system.base
    x = np.linspace(0, b.w["width"], n + 1)
    angle = 0.002
    length = b.w["width"] / 2
    u = system.u.copy()
    u[system.m.width + 1 :: 3] = angle * (x - length) + b.initial[: n + 1] / b.w["kn"]
    u[system.m.width + 2 :: 3] = angle
    pressure = b.contact(u, False)[3][: n + 1]
    gap = np.maximum(0, -(b.N @ u) - b.initial / b.w["kn"])[: n + 1]
    result = support(pressure, gap, b.w["width"])
    force = b.w["kn"] * angle * length**2 / 2
    if (
        abs(result["normal"] / force - 1) > 1e-10
        or abs(result["center"] / (length / 3) - 1) > 0.003
        or abs(gap[-1] - angle * length) > 1e-12
    ):
        raise ValueError("Rocking verification failed")
    return {
        "expectedForce": force,
        "expectedCenter": length / 3,
        "heelGap": float(gap[-1]),
        **result,
    }


CASES = {
    **{
        f"halo{i}": {
            "ratio": 1,
            "level": 6,
            "time": 1,
            "tip": True,
            "patch": True,
            "halo": i,
        }
        for i in (1, 2)
    },
    **{
        f"patch{k}": {"ratio": 1, "level": k, "time": 1, "tip": True, "patch": True}
        for k in (4, 5, 6)
    },
    "zero1": {"time": 1},
    "zero2": {"time": 2},
    **{
        f"tip{k}": {"ratio": 1, "level": k, "time": 1, "tip": True} for k in range(1, 7)
    },
    **{
        key: {"ratio": 1, "level": l, "time": 1, "maximum": 3.5, "slit": slit}
        for key, l, slit in (
            ("closed", 1, None),
            ("shallow", 1, (6, 4)),
            ("deep", 1, (6, 8)),
            ("controlFine", 2, None),
            ("deepFine", 2, (7, 16)),
        )
    },
}


def audit(r):
    name = r["name"]
    cfg = CASES[name]
    m = case(0.3, cfg.get("ratio", 0), cfg.get("level", 1))
    m["mesh"]["base"] = 64
    if cfg.get("tip"):
        for step in m["mesh"]["grading"]["refine"][1:]:
            step.update(faces=False, tip=True)
    for stage in m["stages"][1:]:
        stage["steps"] *= cfg["time"]
    if cfg.get("patch"):
        refine_patch(m, cfg.get("halo", 0))
    slit = cfg.get("slit")
    if (
        m != r["model"]
        or tuple(r.get("slit", ())) != (slit or ())
        or not r.get("stop")
        or r["globalFS"] is not None
        or r["designApproval"] is not False
    ):
        raise ValueError("Unverified study input")
    stages = [
        (i, j) for i, a in enumerate(m["stages"]) for j in range(1, a["steps"] + 1)
    ]
    accepted = [t for t in r["steps"] if t["accepted"]]
    service = [t for t in accepted if t["stage"] < 6]
    if (
        accepted[: len(service)] != service
        or [(t["stage"], t["step"]) for t in service] != stages[: len(service)]
    ):
        raise ValueError("Broken stage history")
    if r["stop"] != "budget" and (not r["steps"] or r["steps"][-1]["accepted"]):
        raise ValueError("Missing rejected step")
    if any(
        t["factor"] != 1.0 or not t["water"] or abs(t["water"]["error"]) > 1e-7
        for t in service
    ):
        raise ValueError("Broken stage history")
    if r["stop"] == "detached":
        t = r["steps"][-1]
        if (
            support(t["pressure"], t["gap"], m["wall"]["width"])["contact"]
            != "detached"
            or not 0 <= t["residual"] <= 1e-8
        ):
            raise ValueError("Unverified loss of contact")
    for t in accepted:
        it = t["iterations"]
        if (
            not it
            or not np.isfinite(it).all()
            or not 0 <= it[-1] == t["residual"] <= 1e-8
            or any(a <= b for a, b in itertools.pairwise(it))
        ):
            raise ValueError("Unconverged step")
        if bool(slit) != ("crack" in t):
            raise ValueError("Crack configuration mismatch")
        if slit:
            c = t["crack"]
            d = c["depth"]
            if (
                abs(c["waterForce"] - 9810 * d * (c["head"] + d / 2)) > 1e-7
                or c["gap"][-1] != 0
                or min(c["normal"]) < 0
            ):
                raise ValueError("Invalid crack equilibrium")
            w = t["water"]
            if w and abs(w["change"] + c["storageChange"] - w["reservoirNet"]) > 1e-7:
                raise ValueError("Crack reservoir imbalance")
    complete = len(service) == len(stages)
    if not complete and len(service) != len(accepted):
        raise ValueError("Reduction before full service history")
    if r["stop"] == "budget" and (
        not complete or accepted[-1]["factor"] != cfg.get("maximum", 2.5)
    ):
        raise ValueError("Missing terminal state")
    samples = accepted[len(stages) - 1 :] if complete else []
    states = path_screen(samples, m["wall"]["width"])
    return {
        "cells": r["cells"],
        "stop": r["stop"],
        "accepted": len(accepted),
        "failed": len(r["steps"]) - len(accepted),
        "recovered": sum("improved" in a for t in accepted for a in t["retries"]),
        "maxResidual": max((t["residual"] for t in accepted), default=None),
        "maxWaterError": max((abs(t["water"]["error"]) for t in service), default=None),
        "samples": {
            str(t["factor"]): {
                **a,
                **{
                    k: t[k]
                    for k in (
                        "crestUx",
                        "rotation",
                        "settlement",
                        "frictionUse",
                        "maxGap",
                        "slip",
                    )
                },
                "crackGap": max(t["crack"]["gap"]) if slit else None,
                "crackVolume": t["crack"]["volume"] if slit else None,
            }
            for a, t in zip(states, samples, strict=True)
        },
    }


def summarize():
    from crossv6.report52 import export

    cases = {}
    for name in CASES:
        r = json.loads((ROOT / f"{name}.json").read_text())
        if r["name"] != name:
            raise ValueError("Mismatched file")
        cases[name] = audit(r)
    changes = {}
    for left, right in [
        ("zero1", "zero2"),
        ("tip3", "patch4"),
        ("patch4", "patch5"),
        ("patch5", "patch6"),
        ("patch6", "halo1"),
        ("halo1", "halo2"),
        *((f"tip{k}", f"tip{k + 1}") for k in range(1, 6)),
        ("closed", "shallow"),
        ("closed", "deep"),
        ("controlFine", "deepFine"),
    ]:
        a, b = cases[left]["samples"], cases[right]["samples"]
        changes[left + "-" + right] = {
            f: {
                k: 100 * abs(a[f][k] / b[f][k] - 1) if b[f][k] else None
                for k in ("crestUx", "settlement", "rotation")
            }
            for f in a
            if f in b
        }
    report = {
        "cases": cases,
        "percent": changes,
        "analytical": rocking_check(),
        "globalFS": None,
        "designApproval": False,
    }
    (ROOT / "summary.json").write_text(json.dumps(report, indent=2, allow_nan=False))
    export(ROOT, report)
    return report


if __name__ == "__main__":
    import argparse
    from concurrent.futures import ProcessPoolExecutor

    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=1, choices=range(1, 17))
    parser.add_argument("--summarize-only", action="store_true")
    args = parser.parse_args()
    if not args.summarize_only:
        with ProcessPoolExecutor(args.workers) as pool:
            jobs = {
                key: pool.submit(study, key, **options)
                for key, options in CASES.items()
            }
            for key, job in jobs.items():
                print(key, job.result()["stop"], flush=True)
    summarize()
