"""Separate static MC envelope with prescribed service pressures."""

import json

from crossv6.wall53 import REFERENCE
from crossv6.wall54 import ROOT, setup
from general.wall_limit import bracket, check_factor


def reserve(name, level, order, scale, *, root=ROOT):
    pressure = json.loads((root / (name + ".json")).read_text())["pressure"]
    _, s = setup(level, order, 1.0, 0.0)
    s.p[:] = pressure
    s.p *= scale
    r = {
        "source": name,
        "order": order,
        "scale": scale,
        "globalFS": None,
        "designApproval": False,
    }
    for tag, mu in (("base", 0.3), ("rough", 0.6)):
        s.base.w["friction"] = mu
        r[tag] = check_factor(s, 1.4, REFERENCE)
    s.base.w["friction"] = 0.3
    if scale == 1:
        try:
            b = bracket(s, 1.4)
        except ValueError as exc:
            r["rejected"] = str(exc)
            # Independently certify both endpoints without reusing a failed solve.
            lo, hi = 3.0, 4.0
            path = [check_factor(s, 1.4, f) for f in (lo, hi)]
            if path[0]["feasible"] is not True or path[1]["feasible"] is not False:
                raise
            while hi - lo > 0.005:
                mid = (hi + lo) / 2
                row = check_factor(s, 1.4, mid)
                path.append(row)
                if row["feasible"] is None:
                    raise ValueError("Unresolved static sign")
                if row["feasible"]:
                    lo = mid
                else:
                    hi = mid
            b = {"lower": lo, "upper": hi, "trials": path}
        if "cellActivity" in b:
            a = b.pop("cellActivity")
            b["peak"] = max(a)
            b["peakCenter"] = s.m.X[a.index(max(a))].mean(axis=0).tolist()
        r["bracket"] = b
    (root / f"static-{name}-{order}-{scale}.json").write_text(
        json.dumps(r, allow_nan=False)
    )
    return r


if __name__ == "__main__":
    import sys

    reserve(sys.argv[1], int(sys.argv[1][-1]), int(sys.argv[2]), int(sys.argv[3]))
