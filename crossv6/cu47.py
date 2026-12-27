"""Exploratory CU calibration. Training peaks at 50/200 kPa only."""

from math import sqrt
from statistics import mean

from scipy.optimize import minimize_scalar

from general import solve

from .soil33 import HOLES
from .soil34 import cu
from .soil35 import PRESSURES, plateau, samples, slope
from .soil36 import endpoints


def robust_endpoints(exclude):
    if type(exclude) is not int or not 1 <= exclude <= len(HOLES):
        raise ValueError("Missing test hole")

    def estimate(p):
        train = [
            (dict(a, pc=a["initialPressure"]), q)
            for a, k, q in samples(exclude)
            if k == p
        ]

        def loss(M):
            # Dimensionless L1 + L2, equal contributions at 3 kPa.
            errors = [(plateau(dict(a, M=M), p) - q) / 3 for a, q in train]
            return mean(abs(e) + e * e for e in errors)

        opt = minimize_scalar(
            loss, bounds=(0.95, 2.0), method="bounded", options={"xatol": 1e-10}
        )
        if not opt.success:
            raise ValueError(opt.message)
        return float(opt.x)

    return estimate(50), estimate(200)


def evaluate():
    rows = []
    for i, record in enumerate(HOLES, 1):
        old = endpoints(i)
        low, high = robust_endpoints(i)
        for p, q in zip(PRESSURES, record[-1], strict=True):
            t = (p - 50) / 150
            m = cu(i, p)
            a = m["material"]
            a.update(pc=a["initialPressure"], M=low + (high - low) * t)
            if a["M"] <= slope(a):
                raise ValueError("Inadmissible cap")
            baseline = plateau(dict(a, M=old[0] + (old[1] - old[0]) * t), p)
            result = solve(m)
            value = result["peakQ"] / 1000
            if not abs(value - plateau(a, p)) < 1e-4:
                raise ValueError("CU plateau mismatch")
            rows.append(
                {
                    "hole": i,
                    "pressure": p,
                    "plot": q,
                    "baseline": baseline,
                    "prediction": value,
                    "M": a["M"],
                    "sha256": result["sha256"],
                }
            )
    return rows


def scores(rows):
    def score(key):
        errors = [abs(r[key] - r["plot"]) for r in rows]
        return {
            "mae": mean(errors),
            "rmse": sqrt(mean(e * e for e in errors)),
            "maximum": max(errors),
            "interpolationMAE": mean(
                abs(r[key] - r["plot"]) for r in rows if r["pressure"] == 100
            ),
        }

    return {k: score(k) for k in ("baseline", "prediction")}
