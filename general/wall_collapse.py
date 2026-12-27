"""Diagnostic for continuation paths. Never certifies a design factor."""

from math import isfinite


def screen(trials):
    history = []
    hits = []
    for i, t in enumerate(trials):
        if not t["accepted"]:
            continue
        if not (
            len(t["bands"]) == 3
            and all(type(b) is bool for b in t["bands"])
            and t["residuals"]
            and all(isfinite(v) and v >= 0 for v in t["residuals"])
            and t["residuals"][-1] < 1e-8
            and all(
                isfinite(t[k])
                for k in ("factor", "settlement", "exactWork", "frictionUse")
            )
            and t["factor"] > 0
            and 0 <= t["frictionUse"] <= 1 + 1e-8
        ):
            raise ValueError("Invalid continuation record")
        history.append(t)
        if len(history) < 3:
            continue
        a, b, c = history[-3:]
        stall = all(
            y["factor"] <= x["factor"] + 1e-5
            and y["settlement"] - x["settlement"] > 1e-5
            for x, y in ((a, b), (b, c))
        )
        band = all(all(x["bands"]) for x in (b, c))
        work = max(b["exactWork"], c["exactWork"]) <= 0
        sliding = min(b["frictionUse"], c["frictionUse"]) >= 0.999
        if stall and band and (work or sliding):
            hits.append(
                {"trial": i + 1, "onset": a["factor"], "work": work, "sliding": sliding}
            )
    return {
        "events": hits,
        "connected": sum(all(t["bands"]) for t in history),
        "nonpositive": sum(t["exactWork"] <= 0 for t in history),
        "maxUse": max((t["frictionUse"] for t in history), default=None),
    }


def consistent(screens):
    if len(screens) < 3 or not all(s["events"] for s in screens):
        return False
    values = [s["events"][0]["onset"] for s in screens]
    return max(values) / min(values) - 1 < 0.01
