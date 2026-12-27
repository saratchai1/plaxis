"""Synchronous replay of the two length hypotheses. Neither path advances alone."""

import json
from concurrent.futures import ProcessPoolExecutor
from copy import deepcopy

import numpy as np

from crossv6.wall53 import SPAN
from crossv6.wall54 import measure, setup
from crossv6.wall55 import ROOT
from general.flood import weaken


def solve(s, ref, h, g, dt, f):
    trial = deepcopy(s)
    if ref is not None:
        weaken(trial, ref, f)
    try:
        out = trial.step(
            h, g, dt, f, robust=True, subdivide=not dt, max_iterations=120 if dt else 60
        )
    except (ValueError, RuntimeError, FloatingPointError) as exc:
        return None, str(exc)
    if ref is not None and not np.array_equal(ref.p, trial.p):
        raise ValueError("Pressure drift")
    if dt:
        return trial, {
            "crestUx": out["crestUx"],
            "residual": out["iterations"][-1],
            "water": out["water"]["cumulativeError"],
        }
    return trial, measure(trial, f, out["iterations"][-1])


def paired(level):
    if level not in (5, 6):
        raise ValueError("Expected level 5 or 6")
    hold = 4 if level == 5 else 2
    states = []
    for d in (128, 256):
        m, s = setup(level, 3, 0, SPAN / d)
        s.soil.batch_return = True
        states.append(s)
    ROOT.mkdir(exist_ok=True, parents=True)
    path = ROOT / f"paired{level}.json"
    data = {
        "level": level,
        "hold": hold,
        "divisors": [128, 256],
        "accepted": [],
        "failed": [],
        "globalFS": None,
        "designApproval": False,
    }

    def save(status):
        data["status"] = status
        path.write_text(json.dumps(data, allow_nan=False))
        return data

    refs = [None, None]
    with ProcessPoolExecutor(2) as pool:

        def attempt(day, h, g, dt, f):
            tasks = [
                pool.submit(solve, s, ref, h, g, dt, f)
                for s, ref in zip(states, refs, strict=True)
            ]
            values = [job.result() for job in tasks]
            row = {
                "day": day,
                "head": h,
                "dt": dt,
                "factor": f,
                "values": [v for _, v in values],
            }
            if any(t is None for t, _ in values):
                data["failed"].append(row)
                save("running")
                return False
            states[:] = [t for t, _ in values]
            x, y = [v["crestUx"] for _, v in values]
            row["change"] = 100 * abs(y / x - 1) if x else None
            data["accepted"].append(row)
            save("running")
            return True

        start = 0.0
        for i, stage in enumerate(m["stages"]):
            count = stage["steps"] if i < 2 else hold
            for j in range(count):
                left = j / count
                target = end = (j + 1) / count
                while left < end:
                    h = stage["head"] * (target if stage.get("ramp") else 1)
                    dt = (target - left) * stage["duration"]
                    if not attempt(
                        (start + target * stage["duration"]) / 86400,
                        h,
                        target if not i else 1.0,
                        dt,
                        1.0,
                    ):
                        if target - left <= 1 / (32 * count):
                            return save("service")
                        target = (target + left) / 2
                        continue
                    left, target = target, min(end, 2 * target - left)
            start += stage["duration"]
        refs = states.copy()
        f = 1.0
        while f < 2.5:
            target = (int(f * 8) + 1) / 8
            while not attempt(211.0, h, 1.0, 0.0, target):
                if target - f <= 1 / 128:
                    return save("reduction")
                target = (target + f) / 2
            f = target
    return save("complete")


def audit_pair(d, level):
    if (
        d["status"] not in ("complete", "service", "reduction")
        or d["level"] != level
        or d["hold"] != (4 if level == 5 else 2)
        or d["divisors"] != [128, 256]
        or d["globalFS"] is not None
        or d["designApproval"] is not False
    ):
        raise ValueError("Unverified pair")
    elapsed = 0.0
    factor = 1.0
    service = None
    for row in d["accepted"]:
        elapsed += row["dt"] / 86400
        if (
            abs(row["day"] - elapsed) > 1.0e-9
            or row["dt"] < 0
            or abs(row["head"] - 1.4 * np.clip(elapsed - 90, 0, 1)) > 1e-9
            or len(row["values"]) != 2
        ):
            raise ValueError("Broken joint schedule")
        if row["dt"]:
            if row["factor"] != 1 or elapsed > 211 or factor > 1:
                raise ValueError("Broken joint service")
            service = row
        else:
            if elapsed != 211 or not 0 < row["factor"] - factor <= 0.125:
                raise ValueError("Broken joint reduction")
            factor = row["factor"]
        a, b = row["values"]
        for v in (a, b):
            if not (0 <= v["residual"] <= 1e-8 and np.isfinite(v["crestUx"])):
                raise ValueError("Invalid paired residual")
            if not row["dt"] and (
                v["factor"] != factor
                or not 0 <= v["frictionUse"] <= 1.00000001
                or v["normal"] <= 0
            ):
                raise ValueError("Invalid paired contact")
        if not np.isclose(
            row["change"],
            100 * abs(b["crestUx"] / a["crestUx"] - 1),
            rtol=1e-10,
            atol=1e-10,
        ):
            raise ValueError("Paired percentage mismatch")
    complete = d["status"] == "complete"
    if complete != (factor == 2.5) or (not complete and not d["failed"]):
        raise ValueError("Missing paired endpoint")
    return {
        "service": service if elapsed == 211 else None,
        "last": d["accepted"][-1],
        "complete": complete,
        "rejected": len(d["failed"]),
    }


if __name__ == "__main__":
    import sys

    print(paired(int(sys.argv[1]))["status"])
