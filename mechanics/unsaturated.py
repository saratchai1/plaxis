"""Mixed-form one-dimensional Richards flow with van Genuchten–Mualem properties."""

import numpy as np
from scipy.linalg import solve_banded
from .checks import number, integer, fields


def hydraulic(head, alpha, n, residual, saturated, conductivity):
    m = 1 - 1 / n
    suction = np.maximum(-head, 0.0)
    y = (alpha * suction) ** n
    saturation = (1 + y) ** (-m)
    theta = residual + (saturated - residual) * saturation
    capacity = (
        (saturated - residual)
        * m
        * n
        * alpha
        * (alpha * suction) ** (n - 1)
        * saturation
        / (1 + y)
    )
    # Stable expression for 1 - (1 - Se**(1/m))**m
    q = np.ones_like(head)
    dry = y > 0
    wet_side = dry & (y <= 1)
    q[wet_side] = -np.expm1(m * (np.log(y[wet_side]) - np.log1p(y[wet_side])))
    dry_side = y > 1
    q[dry_side] = -np.expm1(-m * np.log1p(1 / y[dry_side]))
    K = conductivity * np.sqrt(saturation) * q * q
    return theta, capacity, K, saturation


def unsaturated(model):
    fields(
        model,
        "analysis units length segments alpha n thetaR thetaS ks storage initialHead stages",
    )
    L = number(model, "length", lo=1.0e-5, hi=1.0e5)
    ne = integer(model, "segments", 20, 2, 1000)
    z = np.linspace(0, L, ne + 1)
    dz = L / ne
    w = np.full_like(z, dz)
    w[[0, -1]] *= 0.5
    alpha = number(model, "alpha", lo=1.0e-8, hi=1.0e4)
    n = number(model, "n", lo=1.01, hi=10)
    theta_s = number(model, "thetaS", lo=0.001, hi=1)
    theta_r = number(model, "thetaR", lo=0, hi=theta_s)
    if theta_s <= theta_r:
        raise ValueError("thetaS must exceed thetaR")
    Ks = number(model, "ks", lo=1.0e-16, hi=1)
    Ss = number(model, "storage", lo=1.0e-12, hi=1)
    initial = model.get("initialHead")
    if isinstance(initial, list):
        if len(initial) != ne + 1:
            raise ValueError("One initial head per node required")
        h = np.array(
            [number({"head": v}, "head", lo=-1.0e6, hi=1.0e6) for v in initial]
        )
    else:
        h = np.full_like(z, number(model, "initialHead", lo=-1.0e6, hi=1.0e6))

    def properties(v):
        return hydraulic(v, alpha, n, theta_r, theta_s, Ks)

    time = 0.0
    history = []
    failures = []
    internal_steps = 0
    for stage, s in enumerate(model["stages"], 1):
        fields(s, "seconds steps topHead bottomHead infiltration")
        if "topHead" in s and "infiltration" in s:
            raise ValueError("Select topHead or infiltration")
        steps = integer(s, "steps", 10, 1, 2000)
        dt = number(s, "seconds", lo=1.0e-6, hi=1.0e12) / steps
        if (len(history) + steps) * (ne + 1) > 150000:
            raise ValueError("Exceeded unsaturated budget")
        fixed = {}
        for node, name in [(0, "topHead"), (-1, "bottomHead")]:
            if name in s:
                fixed[node] = number(s, name, lo=-1.0e6, hi=1.0e6)
        rain = number(s, "infiltration", 0, -1.0, 1.0)
        i = 1 if 0 in fixed else 0
        j = ne if -1 in fixed else ne + 1

        def step(old, delta):
            theta0 = properties(old)[0]
            current = old.copy()
            for node, value in fixed.items():
                current[node] = value
            for iteration in range(60):
                if np.max(abs(current)) > 1e6:
                    return None
                theta, C, K, se = properties(current)
                # Harmonic conductivity. Depth is positive down and H = h - z.
                k = 2 / (1 / K[:-1] + 1 / K[1:])
                flux = k * (1 - np.diff(current) / dz)
                change = w * ((theta - theta0) + Ss * (current - old))
                r = change.copy()
                r[:-1] += delta * flux
                r[1:] -= delta * flux
                r[0] -= delta * rain
                error = np.linalg.norm(r[i:j], 1)
                scale = max(
                    1.0e-6 * L, np.linalg.norm(change, 1), delta * np.max(abs(flux))
                )
                if error <= 1.0e-8 * scale:
                    # Dirichlet reactions include the storage at that boundary.
                    supply = rain * delta if i == 0 else r[0]
                    drainage = 0.0 if j == ne + 1 else -r[-1]
                    return (
                        current,
                        theta,
                        se,
                        flux,
                        supply,
                        drainage,
                        change.sum(),
                        error / scale,
                        iteration + 1,
                    )
                main = w * (C + Ss)
                edge = delta * k / dz
                main[:-1] += edge
                main[1:] += edge
                band = np.zeros((3, j - i))
                band[1] = main[i:j]
                band[0, 1:] = band[2, :-1] = -edge[i : j - 1]
                correction = solve_banded((1, 1), band, -r[i:j])
                # Limit overshoots when applying flux to a nearly dry profile.
                damp = min(
                    1.0 if iteration < 4 else 0.7,
                    1 / max(1.0, alpha * np.max(abs(correction))),
                )
                current[i:j] += damp * correction
            return None

        for index in range(steps):
            queue = [(dt, 0)]
            supplied = drained = stored = worst = 0.0
            count = iterations = 0
            while queue:
                delta, level = queue.pop()
                internal_steps += 1
                if internal_steps * (ne + 1) > 1.0e6 or internal_steps > 8000:
                    raise ValueError("Exceeded unsaturated substep budget")
                accepted = step(h, delta)
                if accepted is None:
                    failures.append(dict(stage=stage, step=index + 1, seconds=delta))
                    if level >= 10:
                        raise ValueError(
                            f"Unsaturated flow failed at stage {stage}, step {index + 1}, dt={delta} s"
                        )
                    queue.extend([(delta / 2, level + 1)] * 2)
                    continue
                h, theta, se, flux, supply, drainage, change, err, it = accepted
                supplied += supply
                drained += drainage
                stored += change
                worst = max(worst, err)
                count += 1
                iterations += it
            time += dt
            history.append(
                dict(
                    stage=stage,
                    time=time,
                    head=h.tolist(),
                    pressure=(h * 9810).tolist(),
                    waterContent=theta.tolist(),
                    effectiveSaturation=se.tolist(),
                    flux=flux.tolist(),
                    inflow=supplied,
                    outflow=drained,
                    stored=stored,
                    imbalance=stored - supplied + drained,
                    residual=float(worst),
                    iterations=iterations,
                    substeps=count,
                )
            )
    return dict(
        history=history,
        depth=z.tolist(),
        formulation="Richards P1 van Genuchten-Mualem",
        rejected=failures,
    )
