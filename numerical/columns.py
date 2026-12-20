"""Line FE, shear-wave time histories and symmetry-reduced mixed Biot elements."""

import numpy as np
import scipy.sparse as sp
from core import assemble, capture, check, line, model, solve
from scipy.sparse.linalg import splu


def statics(task, level, trace):
    n = 120 * level
    x = np.linspace(0, 20, n + 1)
    F = np.zeros(n + 1)
    if task == "gravity-column" or task.startswith("infinite-slope"):
        E, nu = 20000, 0.3
        if task == "gravity-column":
            E = 10000
            lam = E * nu / ((1 + nu) * (1 - 2 * nu))
            K, M = line(x, lam + E / (1 + nu))
            model(
                trace,
                n,
                "Linear constrained strain column. Consistent gravity loads, base fixed. Average adjacent element stresses at midheight.",
            )
            u = solve(K, M @ np.full(n + 1, 18.0), trace, [n])
            return u[0], lam * (u[n // 2 - 1] - u[n // 2 + 1]) / (2 * x[1])
        wet = task.endswith("seepage")
        H, b, c, phi, g = (3, 20, 10, 32, 20) if wet else (4, 25, 5, 30, 19)
        a = np.radians(b)
        z = x * H * np.cos(a) / 20
        K, M = line(z, E * (1 - nu) / ((1 + nu) * (1 - 2 * nu)))
        S, _ = line(z, E / (2 + 2 * nu))
        model(
            trace,
            n,
            "Periodic slope slice, normal and shear bars. Effective gravity and prescribed seepage. Bisect Mohr-Coulomb strength against element stresses at zero dilation plastic flow. Periodic strain constraints, no end effects.",
        )
        f = M @ np.ones(n + 1)
        f1 = f * (g - 9.81 * wet) * np.cos(a)
        f2 = f * g * np.sin(a)
        u = solve(K, f1, trace, [n])
        err = trace["relativeResidual"]
        v = solve(S, f2, trace, [n])
        normal = -np.diff(u) / np.diff(z) * E * (1 - nu) / ((1 + nu) * (1 - 2 * nu))
        shear = -np.diff(v) / np.diff(z) * E / (2 + 2 * nu)
        capture("normal_stress", normal)
        capture("shear_stress", shear)
        trace.update(
            dofs=2 * n + 2,
            baseNormal=(f1 - K @ u)[-1],
            baseShear=(f2 - S @ v)[-1],
            relativeResidual=max(err, trace["relativeResidual"]),
        )
        low, high = 0, 10
        for _ in range(45):
            trial = (low + high) / 2
            angle = np.arctan(np.tan(np.radians(phi)) / trial)
            # At steady plastic flow the periodic tangent strain and zero
            # dilation enforce pure shear, with principal axes at 45 degrees.
            # Evaluate the reduced MC yield function on every element.
            margin = c / trial * np.cos(angle) + normal * np.sin(angle) - abs(shear)
            if margin.min() > 0:
                low = trial
            else:
                high = trial
        trace.update(
            criticalElement=int(np.argmin(margin)), strengthBracket=[low, high]
        )
        return [low]
    if task == "winkler-axial-pile":
        K, M = line(x, 1.5e7, 30000)
        K[-1, -1] += 2e5
        F[0] = 1000
        model(
            trace,
            n,
            "Linear axial pile, consistent shaft and discrete tip springs. Head displacement and tip reaction.",
        )
        u = solve(K + M, F, trace)
        return u[0] * 1000, u[-1] * 2e5
    if task.startswith("winkler"):
        pile = task.endswith("pile")
        L, EI, k, P = (30, 2e5, 2e4, 100) if pile else (40 * level, 5e4, 1e4, 500)
        if not pile:
            n *= level
        h = L / n
        ke = (
            EI
            / h**3
            * np.array(
                [
                    [12, 6 * h, -12, 6 * h],
                    [6 * h, 4 * h * h, -6 * h, 2 * h * h],
                    [-12, -6 * h, 12, -6 * h],
                    [6 * h, 2 * h * h, -6 * h, 4 * h * h],
                ]
            )
        )
        conn = 2 * np.arange(n)[:, None] + np.arange(4)
        w = np.zeros(2 * n + 2)
        w[::2] = k * h
        w[[0, -2]] /= 2
        load = np.zeros_like(w)
        i = 0 if pile else n
        load[i] = P
        model(
            trace,
            n,
            "Cubic Euler-Bernoulli beam, free ends. Tributary Winkler springs. Peak absolute end moment.",
            length=L,
        )
        u = solve(assemble(conn, ke) + sp.diags(w), load, trace)
        return u[i] * 1000, abs(u[conn] @ ke[:, [1, 3]]).max()
    if task == "two-layer-seepage-column":
        x = x / 4
        K, _ = line(x, np.where(x[:-1] < 2, 1.0e-5, 1.0e-7))
        model(
            trace,
            n,
            "Linear head elements, prescribed heads. Top boundary reaction and nodal interface head.",
        )
        u = solve(K, F, trace, [0, n], [0, 5])
        return -(K @ u)[0], u[n * 2 // 5]
    if task in ("theis-well", "thiem-well"):
        transient = task == "theis-well"
        x = np.geomspace(
            0.02 if transient else 0.1, 1.0e4 * level if transient else 500, n + 1
        )
        area = np.pi * (x[:-1] + x[1:]) * 10
        K, M = line(x, 1.0e-4 * area, 1.0e-5 * area)
        F[0] = 0.005
        model(
            trace,
            n,
            "Annular P1 Darcy elements, midpoint circumference, pumping flux, fixed far head. Interpolate drawdown in radius.",
            extent=x[-1],
        )
        if not transient:
            u = solve(K, F, trace, [n])
            return u[0], np.interp(10, x, u)
        u = np.zeros(n)
        values = []
        err = 0
        for dt in [3600 / n, 23 * 3600 / n]:
            A = (K + M / dt)[:-1, :-1]
            lu = splu(A)
            for _ in range(n):
                rhs = F[:-1] + M[:-1, :-1] @ u / dt
                u = lu.solve(rhs)
                err = max(err, check(A @ u - rhs, rhs))
            capture(f"drawdown_{len(values)}", u)
            values.append(np.interp(20, x[:-1], u))
        trace.update(dofs=n + 1, steps=2 * n, relativeResidual=err)
        return values


def biot(task, level, trace, *, time_level=None):
    n = 50 * level
    steps = 50 * (time_level or level)
    # Eliminate mechanical DOFs through the exact discrete Schur complement.
    if task.startswith("terzaghi"):
        both = task.endswith("drainage")
        ramp = task.endswith("loading")
        H, E, k = (8, 3000, 2.0e-9) if both else (10, 2000, 1.0e-9)
        z = np.linspace(0, H, n + 1)
        K, M = line(z, k / 9.81, 1 / E)
        free = slice(1, -1 if both else None)
        # Quadratic u, linear p. u' exactly spans the linear effective stress.
        b = (M @ np.ones(n + 1))[free]
        W = M[free, free]
        L = K[free, free]
        times = [0.25, 1] if both else ([0.5, 1, 3] if ramp else [0.5, 2, 10])
        q = 0
        p = np.zeros(L.shape[0])
        old = np.zeros(n + 1)
        balance = 0.0
        outflow = 0.0
        drainage = np.ones(n + 1, dtype=bool)
        drainage[free] = False
        answers = []
        err = 0
        settlements = []
        for start, end in zip([0] + times, times):
            dt = (end - start) * 365 * 86400 / steps
            dq = (min(1, end) - min(1, start)) * 100 / steps if ramp else 0
            A = W + dt * L
            lu = splu(A)
            for step in range(steps):
                # Apply the instantaneous stress increment variationally.
                if not ramp:
                    dq = 100 if start == 0 and step == 0 else 0
                rhs = W @ p + dq * b
                p = lu.solve(rhs)
                full = np.zeros(n + 1)
                full[free] = p
                residual = M @ (full - old - dq) + dt * (K @ full)
                outflow -= residual[drainage].sum()
                old = full
                q += dq
                balance = max(balance, check(outflow - (q * H / E - b @ p), q * H / E))
                err = max(err, check(A @ p - rhs, rhs))
            capture(f"pressure_{len(settlements)}", p)
            settlements.append(q * H / E - b @ p)
            answers.append(p[n // 2 - 1] if both else p[-1])
        model(
            trace,
            n,
            "P2/P1 Biot column condensed to consistent pressure capacity with backward Euler. Integrate effective strain for settlement. 365 d/year.",
            dofs=3 * n + 2,
            steps=len(times) * steps,
            relativeMassError=balance,
            cumulativeOutflow_m=outflow,
            relativeResidual=err,
            poreHistory=answers,
        )
        return settlements + ([] if ramp else [answers[0 if both else 1]])
    if task.startswith("radial-"):
        smear = task.endswith("smear")
        r = np.geomspace(0.025, 0.5 if smear else 0.75, n + 1)
        if smear:
            r[np.argmin(abs(r - 0.05))] = 0.05
        area = (r[:-1] + r[1:]) * np.pi
        K, M = line(
            r, area * 1.0e-9 / 9.81 / np.where(smear & (r[:-1] < 0.05), 3, 1), area
        )
        w = M @ np.ones(n + 1)
        b = w[1:]
        # For equal strain the capacity matrix has rank one.
        C = np.outer(b, b) / (w.sum() * 2000)
        return mixed(
            trace,
            n,
            K[1:, 1:].toarray(),
            C,
            b * 50 / 2000,
            np.array([5, 20] if smear else [10, 40]) * 86400,
            lambda p: (1 - b @ p / (50 * w.sum())) * (1 if smear else 0.25),
            "Annular P1 pressures and common vertical strain. Condensed rigid plate, zero radial strain.",
            n + 2,
            steps,
        )
    if task == "mandel-consolidation":
        x = np.linspace(0, 1, n + 1)
        K, M = line(x, 1.0e-8 / 9.81)
        nu = 0.2
        lam = 1.0e4 * nu / ((1 + nu) * (1 - 2 * nu))
        D = lam + 1.0e4 / (1 + nu)
        b = (M @ np.ones(n + 1))[:-1]
        H = D - lam**2 / D
        a = 1 - lam / D
        C = M[:-1, :-1].toarray() / D + a * a * np.outer(b, b) / H
        values = mixed(
            trace,
            n,
            K[:-1, :-1].toarray(),
            C,
            b * a * 100 / H,
            [3600, 86400],
            lambda p: (p[0], (100 - a * b @ p) / H),
            "Mandel symmetry-reduced plane strain Biot, P2 lateral displacement, common vertical strain, P1 lateral pressure, half width.",
            3 * n + 3,
            steps,
        )
        return values[0][0], *values[1]


def mixed(trace, n, L, C, rhs, times, extract, method, dofs, steps):
    err = 0
    values = []
    for start, end in zip([0, *times], times):
        A = C + L * ((end - start) / steps)
        lu = splu(sp.csc_matrix(A))
        for _ in range(steps):
            p = lu.solve(rhs)
            err = max(err, check(A @ p - rhs, rhs))
            rhs = C @ p
        capture(f"pressure_{len(values)}", p)
        values.append(extract(p))
    model(
        trace,
        n,
        method + " Backward Euler.",
        dofs=dofs,
        steps=2 * steps,
        relativeResidual=err,
    )
    return values
