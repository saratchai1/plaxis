"""Compression-positive stress paths. Voigt order xx, yy, zz, xy, yz, xz."""

from functools import lru_cache
from itertools import combinations, permutations

import numpy as np
from scipy.optimize import least_squares

from .checks import fields, integer, number

IDENTITY = np.eye(3)


def tensor(a):
    x, y, z, xy, yz, xz = a
    return np.array([[x, xy, xz], [xy, y, yz], [xz, yz, z]])


def pack(a):
    return a[[0, 1, 2, 0, 1, 0], [0, 1, 2, 1, 2, 2]]


def strain_tensor(a):
    return tensor(np.asarray(a) / [1, 1, 1, 2, 2, 2])


def dev(a):
    return a - IDENTITY * np.trace(a) / 3


def qstress(s):
    return np.sqrt(1.5) * np.linalg.norm(dev(s))


def elastic(K, G, e):
    return K * np.trace(e) * IDENTITY + 2 * G * dev(e)


def planes(angle):
    return np.array(
        [
            (1 - angle) * IDENTITY[i] - (1 + angle) * IDENTITY[j]
            for i, j in permutations(range(3), 2)
        ]
    )


def tension_limit(material, limit, sf):
    if "tensileStrength" not in material:
        return None
    apex = limit / (2 * sf) if sf else np.inf
    return number(material, "tensileStrength", lo=0, hi=apex * (1 + 1e-14))


@lru_cache(maxsize=32)
def _screening_matrices(n, p, d):
    """Precompute trial multiplier maps for repeated perfect-plastic returns."""
    N, P, D = (np.frombuffer(x).reshape(-1, 3) for x in (n, p, d))
    sets = []
    maps = []
    for count in range(1, 4):
        for active in combinations(range(len(N)), count):
            A = N[list(active)]
            B = P[list(active)]
            M = A @ D @ B.T
            condition = np.linalg.cond(M)
            if condition > 1e12:
                continue
            op = np.zeros((3, len(N)))
            if condition < 1.0e6:
                op[:count, list(active)] = np.linalg.inv(M)
            sets.append(active)
            maps.append(op)
    return sets, np.array(maps)


def _candidates(N, P, D, f, screen):
    if screen and N.dtype == P.dtype == D.dtype == np.float64:
        sets, op = _screening_matrices(N.tobytes(), P.tobytes(), D.tobytes())
        # Keep uncertain signs and verify each surviving set by direct solve.
        tol = 1.0e-13 + 1.0e-8 * (np.abs(op) @ np.abs(f))
        for i in np.flatnonzero(np.all(op @ f >= -tol, axis=1)):
            yield sets[i]
    else:
        for count in range(1, 4):
            yield from combinations(range(len(N)), count)


def coulomb(trial, K, G, N, P, limit, H, *, tension=None, screen=False):
    # Active set includes edges and apex. H is the rise in plane intercept per
    # unit cumulative multiplier, shared by every facet of the surface.
    s, V = np.linalg.eigh(trial)
    scale = max(1.0, abs(s).max(), limit)
    # Rankine planes use associated flow, compression positive. At an MC
    # corner their volumetric direction remains available even for psi=0.
    if tension is not None and (s[0] < -tension or np.max(N @ s - limit) > 0):
        if H != 0:
            raise ValueError("Tension cutoff requires perfect plasticity")
        N = np.vstack((N, -IDENTITY))
        P = np.vstack((P, -IDENTITY))
        limit = np.r_[np.full(6, limit), np.full(3, tension)]
    f = N @ s - limit
    D = np.full((3, 3), K - 2 * G / 3) + 2 * G * IDENTITY
    if f.max() <= 1.0e-11 * scale:
        return trial, 0.0, lambda e: elastic(K, G, e), 0.0
    for active in _candidates(N, P, D, f, screen and H == 0):
        A = N[list(active)]
        B = P[list(active)]
        M = A @ D @ B.T + H
        if np.linalg.cond(M) > 1e12:
            continue
        gamma = np.linalg.solve(M, f[list(active)])
        if min(gamma) < -1e-13:
            continue
        sn = s - D @ B.T @ gamma
        remaining = N @ sn - limit - H * gamma.sum()
        err = max(0, remaining.max(), np.max(abs(remaining[list(active)]))) / scale
        if err > 1e-9:
            continue
        # Spectral derivative of the return, valid away from active-set changes.
        J = IDENTITY - D @ B.T @ np.linalg.solve(M, A)

        def tangent(e):
            t = V.T @ elastic(K, G, e) @ V
            v = np.diag(J @ np.diag(t))
            for i, j in combinations(range(3), 2):
                slope = (
                    (sn[j] - sn[i]) / (s[j] - s[i])
                    if s[j] - s[i] > 1e-11 * scale
                    else J[j, j] - J[j, i]
                )
                v[i, j] = v[j, i] = t[i, j] * slope
            return V @ v @ V.T

        return V @ np.diag(sn) @ V.T, gamma.sum(), tangent, err
    raise ValueError("Mohr-Coulomb return failed (check tensile apex and dilatancy)")


def cam_clay(trial, G, pc, lam, kap, M):
    # γ scales the gradient of f = q²/M² + p(p-pc).
    pt = np.trace(trial) / 3
    S = dev(trial)
    qt = qstress(S)
    if (qt / M) ** 2 + pt * (pt - pc) <= 1e-11 * pc**2:
        return trial, pc, lambda e: elastic(pt / kap, G, e), 0.0
    b = 6 * G / (M * M * pc)

    def terms(y):
        p, c = pc * np.exp(y[:2])
        g = y[2] / pc
        d = 1 + b * y[2]
        return p, c, g, d

    def residual(y):
        p, c, g, d = terms(y)
        ep = g * (2 * p - c)
        return np.array(
            [
                np.log(p / pt) + ep / kap,
                np.log(c / pc) - ep / (lam - kap),
                ((qt / (d * M)) ** 2 + p * (p - c)) / pc**2,
            ]
        )

    def jacobian(y):
        p, c, g, d = terms(y)
        dp = np.array([2 * p * g, -c * g, (2 * p - c) / pc])
        return np.array(
            [
                IDENTITY[0] + dp / kap,
                IDENTITY[1] - dp / (lam - kap),
                np.array([p * (2 * p - c), -p * c, -2 * b * (qt / M) ** 2 / d**3])
                / pc**2,
            ]
        )

    y = least_squares(
        residual,
        [np.log(pt / pc), 0.0, 0.0],
        jac=jacobian,
        bounds=([-30, -30, 0], [30, 30, np.inf]),
        ftol=1e-13,
        xtol=1e-13,
        gtol=1e-13,
        max_nfev=100,
    ).x
    err = np.linalg.norm(residual(y), np.inf)
    if err > 1.0e-9:
        raise ValueError(f"Cam Clay residual {err} requires smaller increments")
    p, c, g, d = terms(y)

    def tangent(e):
        ds = 2 * G * dev(e)
        dy = np.linalg.solve(
            jacobian(y),
            [np.trace(e) / kap, 0.0, -3 * np.sum(S * ds) / (d * M * pc) ** 2],
        )
        return IDENTITY * p * dy[0] + ds / d - S * (b * dy[2] / d**2)

    return IDENTITY * p + S / d, c, tangent, err


def point(m):
    kind = m.get("kind")
    hs = kind == "hardening_soil"
    if not hs and kind not in ("mohr_coulomb", "cam_clay"):
        raise ValueError("Unsupported material point")
    mc = kind == "mohr_coulomb"
    fields(
        m,
        "units analysis kind nu vertical ocr K0 phi stages fluidModulus pressure "
        + (
            "E psi cohesion hardening exponent reference smallStrain strainScale tensileStrength"
            if mc
            else "psi cohesion E50Ref EurRef EoedRef pRef m Rf K0nc pc"
            if hs
            else "lambda kappa M pc"
        ),
    )
    nu = number(m, "nu", lo=0, hi=0.499)
    sv = number(m, "vertical", lo=1)
    ocr = number(m, "ocr", 1, 1)
    phi = number(
        m, "phi", 0 if not mc and "M" in m and "K0" in m else None, lo=0, hi=85
    )
    sf = float(np.sin(np.deg2rad(phi)))
    k0 = number(m, "K0", (1 - sf) * ocr**sf, lo=0.001)
    s = np.diag([k0 * sv, k0 * sv, sv])
    u = number(m, "pressure", 0)
    fluid = number(m, "fluidModulus", 0, 0)
    accumulated = 0.0
    shear = 0.0
    history = []
    if hs:
        from .soil import History, Soil

        params = {
            key: m[key]
            for key in (
                "psi",
                "phi",
                "nu",
                "E50Ref",
                "EurRef",
                "EoedRef",
                "pRef",
                "m",
                "Rf",
                "K0nc",
                "pc",
            )
            if key in m
        }
        law = Soil(
            kind,
            dict(
                **params,
                c=number(m, "cohesion", lo=0),
                initialPressure=min(sv, k0 * sv),
            ),
        )
        minor = min(sv, k0 * sv)
        q = abs(sv - k0 * sv)
        ratio = q / law.failure(minor)
        if ratio > 1 or law.radius(np.diag(s)) > law.pc0 * (1 + 1e-10):
            raise ValueError("Initial stress outside Hardening Soil envelope")
        h = History(
            2
            * q
            / law.weight(minor)
            * (1 / (law.ei * (1 - law.rf * ratio)) - 1 / law.E)
        )
        ep = np.zeros(6)
    elif mc:
        E = number(m, "E", lo=1)
        psi = number(m, "psi", 0, 0, phi)
        ref = number(m, "reference", 1e5, 1)
        exp = number(m, "exponent", 0, 0, 1)
        boost = number(m, "smallStrain", 1, 1)
        decay = number(m, "strainScale", 1e-4, 1e-12)
        N = planes(sf)
        P = planes(np.sin(np.deg2rad(psi)))
        cohesion = number(m, "cohesion", lo=0)
        limit = 2 * cohesion * np.cos(np.deg2rad(phi))
        H = number(m, "hardening", 0, 0)
        tension = tension_limit(m, limit, sf)
        if tension is not None and (H or exp):
            raise ValueError(
                "Cutoff requires perfect plasticity and pressure-independent stiffness"
            )
        if (N @ np.diag(s)).max() > limit + 1e-10 * sv:
            raise ValueError("K0 stress outside Mohr-Coulomb surface")
    else:
        lam = number(m, "lambda", lo=1e-5)
        kap = number(m, "kappa", lo=1e-6, hi=lam)
        if lam == kap:
            raise ValueError("Cam Clay requires lambda > kappa")
        M = number(m, "M", 6 * sf / (3 - sf), lo=1e-3)
        pc = number(m, "pc", sv * ocr, lo=1)
        p = np.trace(s) / 3
        if (qstress(s) / M) ** 2 + p * (p - pc) > 1e-10 * pc**2:
            raise ValueError("Initial stress outside Cam Clay ellipse")
    total_strain = np.zeros((3, 3))
    path = []
    for idx, step in enumerate(m["stages"], 1):
        if not isinstance(step, dict):
            raise ValueError("Stage must be an object")
        repeat = integer(step, "repeat", 1, 1, 500)
        if len(path) + repeat > 500:
            raise ValueError("Exceeded point step budget")
        stage = {k: v for k, v in step.items() if k != "repeat"}
        path.extend([(idx, stage)] * repeat)
    for idx, stage in path:
        p = np.trace(s) / 3
        if p <= 0 and not (mc and tension is not None):
            raise ValueError("Mean effective compression must be positive")
        if hs:
            Et = law.E * law.weight(np.linalg.eigvalsh(s)[0])
        elif mc:
            Et = E * (p / ref) ** exp * (1 + (boost - 1) / (1 + shear / decay))
            G = Et / (2 * (1 + nu))
            K = Et / (3 * (1 - 2 * nu))
        else:
            G = 1.5 * p / kap * (1 - 2 * nu) / (1 + nu)

        def integrate(de):
            if hs:
                factors = np.array([1, 1, 1, 2, 2, 2])
                stress, next_h, dp, C, error = law.update(
                    pack(s), pack(de) * factors, h
                )
                return (
                    tensor(stress),
                    (next_h, dp),
                    lambda e: tensor(C @ (pack(e) * factors)),
                    error,
                )
            if mc:
                return coulomb(
                    s + elastic(K, G, de),
                    K,
                    G,
                    N,
                    P,
                    limit + H * accumulated,
                    H,
                    tension=tension,
                )
            trial = (
                IDENTITY * (p * np.exp(np.trace(de) / kap)) + dev(s) + 2 * G * dev(de)
            )
            return cam_clay(trial, G, pc, lam, kap, M)

        drainage = stage.get("drainage", "drained")
        if drainage not in ("drained", "undrained"):
            raise ValueError("Invalid drainage")
        if "axial" in stage:
            # Homogeneous axisymmetric element with uniform lateral displacement
            # mode. Divide radial nodal equilibrium by the lateral area.
            fields(stage, "axial cell drainage")
            cell = number(stage, "cell", lo=1)
            axial = number(stage, "axial", lo=-0.25, hi=0.25)
            if np.linalg.norm(s - np.diag([s[0, 0], s[0, 0], s[2, 2]])) > 1e-9 * p:
                raise ValueError("Triaxial cell requires axisymmetric initial stress")
            if drainage == "undrained":
                if fluid:
                    raise ValueError("Undrained cell requires incompressible fluid")
                de = np.diag([-0.5 * axial, -0.5 * axial, axial])
                new, change, D, err = integrate(de)
                u = cell - new[0, 0]
            else:
                u = number(m, "pressure", 0)
                r = -nu * axial
                mode = np.diag([1.0, 1.0, 0.0])
                for _ in range(20):
                    de = np.diag([r, r, axial])
                    new, change, D, err = integrate(de)
                    off = new[0, 0] + u - cell
                    if abs(off) < 1e-9 * cell:
                        err = max(err, abs(off) / cell)
                        break
                    stiff = D(mode)[0, 0]
                    if stiff <= 0:
                        raise ValueError("Unstable radial mode")
                    r -= off / stiff
                else:
                    raise ValueError(f"Stage {idx} cell pressure equilibrium failure")
        else:
            fields(stage, "strain drainage")
            v = stage.get("strain")
            if (
                not isinstance(v, list)
                or len(v) != 6
                or any(
                    type(x) not in (float, int) or not np.isfinite(x) or abs(x) > 0.25
                    for x in v
                )
            ):
                raise ValueError(
                    "Expected six finite strain increments, each within ±0.25"
                )
            de = strain_tensor(v)
            if drainage == "undrained":
                if not fluid:
                    raise ValueError("Missing positive fluidModulus")
                u += fluid * np.trace(de)
            else:
                u = number(m, "pressure", 0)
            new, change, D, err = integrate(de)
        total_strain += de
        if hs:
            next_h, dp = change
            ep += dp
            item = dict(
                shearHistory=float(next_h.gamma),
                capVolumetricStrain=float(next_h.cap_strain),
                capPressure=float(law.pc(next_h.cap_strain)),
                yielded=next_h != h,
                plasticStrain=ep.tolist(),
                E=float(Et),
            )
            h = next_h
        elif mc:
            accumulated += change
            shear += np.sqrt(2) * np.linalg.norm(dev(de))
            item = dict(
                multiplier=float(accumulated), E=float(Et), yielded=bool(change > 0)
            )
        else:
            trial = (
                IDENTITY * (p * np.exp(np.trace(de) / kap)) + dev(s) + 2 * G * dev(de)
            )
            item = dict(
                preconsolidation=float(change),
                yielded=bool(np.linalg.norm(new - trial) > 1e-10 * pc),
            )
            pc = change
        s = new
        item.update(
            volumeStrain=float(np.trace(total_strain)),
            axialStrain=float(total_strain[2, 2]),
        )
        item.update(
            stage=idx,
            effective=pack(s).tolist(),
            total=pack(s + IDENTITY * u).tolist(),
            pressure=float(u),
            p=float(np.trace(s) / 3),
            q=float(qstress(s)),
            residual=float(err),
            tangent=np.column_stack(
                [pack(D(strain_tensor(b))) for b in np.eye(6)]
            ).tolist(),
        )
        history.append(item)
    response = dict(history=history, formulation=kind, K0=float(k0))
    if hs:
        response["designApproval"] = False
    return response
