"""One-dimensional logarithmic compression, implicit drainage and optional radial PVD sink."""

import numpy as np
from scipy.linalg import solve_banded
from .checks import fields, number, integer


def column(m):
    fields(
        m,
        "units analysis length segments stress gradient ocr lambda kappa kv kh spacing radius kExponent creep creepTime stages",
    )
    L = number(m, "length", lo=1e-5)
    n = integer(m, "segments", 20, 2, 1000)
    z = np.linspace(0, L, n + 1)
    h = L / n
    weight = np.full(n + 1, h)
    weight[[0, -1]] *= 0.5
    stress = number(m, "stress", lo=1) + number(m, "gradient", 0, 0) * z
    ocr = number(m, "ocr", 1, 1)
    lam = number(m, "lambda", lo=1e-6, hi=1)
    kap = number(m, "kappa", lo=1e-6, hi=lam)
    kv = number(m, "kv", lo=1e-18)
    mexp = number(m, "kExponent", 0, 0, 5)
    creep = number(m, "creep", 0, 0, 0.2)
    ct = number(m, "creepTime", 86400, 1)
    radial = 0
    if any(k in m for k in ("spacing", "radius", "kh")):
        d = np.sqrt(4 / np.pi) * number(m, "spacing", lo=1e-4)
        r = number(m, "radius", lo=1e-6, hi=d / 4)
        ratio = d / (2 * r)
        F = ratio**2 / (ratio**2 - 1) * np.log(ratio) - (3 * ratio**2 - 1) / (
            4 * ratio**2
        )
        radial = 8 * number(m, "kh", lo=1e-18) / (9810 * d * d * F)
    old = stress.copy()
    pc = stress * ocr
    strain = np.zeros_like(stress)
    time = 0.0
    history = []
    for stage, s in enumerate(m["stages"], 1):
        fields(s, "load vacuum seconds steps")
        load = number(s, "load", lo=0)
        vacuum = number(s, "vacuum", 0, 0, 101325)
        count = integer(s, "steps", 10, 1, 5000)
        if (len(history) + count) * (n + 1) > 250000:
            raise ValueError("Exceeded soft-column budget")
        dt = number(s, "seconds", lo=1e-5) / count
        for step in range(count):
            scale = (old / stress) ** (-mexp)
            a = kv * dt / (9810 * h) * 2 / (1 / scale[:-1] + 1 / scale[1:])
            sink = radial * dt * weight * scale
            creep_step = creep * np.log1p(dt / (ct + time))
            drained = stress + load + vacuum
            relative = drained - old
            relative[0] = 0.0
            for iteration in range(40):
                x = drained - relative
                u = relative - vacuum
                increment = (
                    kap * np.log(x / old)
                    + (lam - kap) * np.log(np.maximum(x / pc, 1))
                    + creep_step
                )
                drain = sink * relative
                q = a * np.diff(relative)
                flow = drain.copy()
                flow[1:] += q
                flow[:-1] -= q
                residual = weight * increment - flow
                norm = np.linalg.norm(residual[1:], 1)
                magnitude = max(
                    np.linalg.norm(weight * increment, 1),
                    np.linalg.norm(flow[1:], 1),
                    1e-5 * L,
                )
                if norm < 1e-8 * magnitude:
                    break
                diag = weight * np.where(x > pc, lam, kap) / x + sink
                diag[:-1] += a
                diag[1:] += a
                band = np.zeros((3, n))
                band[1] = diag[1:]
                band[0, 1:] = band[2, :-1] = -a[1:]
                dx = solve_banded((1, 1), band, -residual[1:])
                damping = 1 / max(1.0, np.max(-dx / (0.8 * x[1:])))
                relative[1:] -= damping * dx
            else:
                raise ValueError(
                    f"Stage {stage} step {step + 1} water imbalance {norm} m"
                )
            strain += increment
            if np.max(abs(strain)) >= 1:
                raise ValueError("Strain outside column formulation")
            old = x
            pc = np.maximum(x, pc)
            time += dt
            compression = 0.5 * h * (strain[1:] + strain[:-1])
            settlement = np.r_[compression[::-1].cumsum()[::-1], 0.0]
            history.append(
                dict(
                    stage=stage,
                    time=time,
                    displacement=settlement.tolist(),
                    pressure=u.tolist(),
                    effective=x.tolist(),
                    strain=strain.tolist(),
                    preconsolidation=pc.tolist(),
                    surfaceDrainage=float(q[0] + weight[0] * increment[0]),
                    radialDrainage=float(drain.sum()),
                    imbalance=float(residual[1:].sum()),
                    residual=float(norm / magnitude),
                    iterations=iteration + 1,
                )
            )
    return dict(
        depth=z.tolist(),
        history=history,
        formulation="P1 log-compression consolidation",
        radialCoefficient=radial,
    )
