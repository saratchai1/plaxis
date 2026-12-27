"""Mesh, reduction step, domain and plastic-zone sensitivity on one section."""

import json
from pathlib import Path

from general import solve

from .soil33 import wall


def case(side=4, vertical=1, step=0.5, reach=20.0, maximum=3.0):
    m = wall(side=side, base=side, vertical=vertical, reach=reach)
    m.update(
        hydraulicTransfer="consistent",
        staticCheck=True,
        failureSearch={
            "maximum": maximum,
            "step": step,
            "tolerance": 0.025,
            "drift": 0.01,
            "localization": 0.0001,
        },
    )
    return m


def study(name, m):
    r = solve(m)
    last = r["states"][-1]
    stat = last["staticReduction"]
    path = r["failureSearch"]
    steps = [t for t in path["trials"] if t["accepted"]]
    assert path["status"] in (
        "no_event",
        "drift_limit",
        "base_friction_limit",
        "negative_work",
        "base_detachment",
    )
    assert all(t["localization"]["pressure"] == last["excessPressure"] for t in steps)
    assert all(t["accepted"] == ("localization" in t) for t in path["trials"])
    assert steps and r["globalFS"] is None
    root = Path("runs/wall37")
    root.mkdir(exist_ok=True, parents=True)
    (root / (name + ".json")).write_text(json.dumps(r, allow_nan=False))
    print(
        name,
        len(r["mesh"]["elements"]),
        stat["lower"],
        stat["upper"],
        path["status"],
        path["interval"],
        [
            (t["factor"], [z["connected"] for z in t["localization"]["zones"]])
            for t in steps
        ],
        flush=True,
    )


def extended():
    m = case()
    m["mesh"]["extension"] = 20.0
    return m


if __name__ == "__main__":
    for k, m in [
        ("base", case()),
        ("half", case(step=0.25)),
        ("wide", case(reach=40)),
        ("extended", extended()),
        ("medium", case(6, 2)),
    ]:
        study(k, m)
