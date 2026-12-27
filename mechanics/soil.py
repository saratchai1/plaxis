"""Drained effective stress soil laws. Compression positive, stress in Pa."""

from dataclasses import dataclass
from itertools import combinations

import numpy as np
from scipy.optimize import root

from .checks import fields, number
from .point import (
    IDENTITY,
    coulomb,
    elastic,
    pack,
    planes,
    strain_tensor,
    tension_limit,
    tensor,
)


@dataclass(frozen=True)
class History:
    gamma: float = 0.0
    cap_strain: float = 0.0


class Soil:
    def __init__(self, kind, m):
        self.hs = kind == "hardening_soil"
        if not self.hs and kind != "mohr_coulomb":
            raise ValueError("Unknown soil law")
        fields(
            m,
            "nu phi psi c rho initialPressure "
            + (
                "E50Ref EoedRef EurRef pRef m Rf K0nc pc"
                if self.hs
                else "E tensileStrength"
            ),
        )
        self.nu = number(m, "nu", lo=0, hi=0.49)
        phi = number(m, "phi", lo=1 if self.hs else 0, hi=80)
        psi = number(m, "psi", 0, lo=0, hi=phi)
        self.sf = np.sin(np.deg2rad(phi))
        self.sp = np.sin(np.deg2rad(psi))
        self.limit = 2 * number(m, "c", lo=0) * np.cos(np.deg2rad(phi))
        if not (self.limit or self.sf):
            raise ValueError("Zero shear strength")
        self.p0 = number(m, "initialPressure", 0, lo=0)
        if not self.hs:
            self.E = number(m, "E", lo=1)
            self.tension = tension_limit(m, self.limit, self.sf)
            return
        self.E = number(m, "EurRef", lo=1)
        self.oed = number(m, "EoedRef", lo=1)
        self.ref = number(m, "pRef", 100000, lo=1)
        self.exp = number(m, "m", lo=0, hi=1)
        self.rf = number(m, "Rf", 0.9, lo=0.01, hi=0.999)
        self.ei = 2 * number(m, "E50Ref", lo=1) / (2 - self.rf)
        self.pc0 = number(m, "pc", lo=max(1, self.p0))
        self.shift = self.limit / (2 * self.sf)
        self.cv = (self.sf - self.sp) / (1 - self.sf * self.sp)
        self.k0 = number(m, "K0nc", float(1 - self.sf), lo=0.01, hi=0.99)
        if self.E <= self.ei or self.p0 + self.shift <= 0:
            raise ValueError("Require EurRef > Ei and positive shifted confinement")
        self.calibrate()

    def weight(self, minor):
        if minor + self.shift <= 0:
            raise ValueError("Nonpositive shifted effective confinement")
        return ((minor + self.shift) / (self.ref + self.shift)) ** self.exp

    def failure(self, minor):
        return (self.limit + 2 * self.sf * minor) / (1 - self.sf)

    def dilation(self, major, minor):
        mobilized = (major - minor) / max(1e-12, major + minor + 2 * self.shift)
        if mobilized < 0.75 * self.sf or not self.sp:
            return 0.0
        return min(
            self.sp,
            max(0.0, (mobilized - self.cv) / max(1e-12, 1 - mobilized * self.cv)),
        )

    def surface(self, minor, gamma):
        # Invert the hyperbolic plastic shear strain relation, capped at MC.
        qf = self.failure(minor)
        scale = 2 * qf / self.weight(minor)
        b = scale / self.E
        a = scale / self.ei - b + self.rf * gamma
        ratio = 2 * gamma / (a + np.sqrt(a * a + 4 * b * self.rf * gamma))
        return qf * min(1.0, ratio)

    def calibrate(self):
        # Match the uniaxial strain tangent and lateral stress ratio at pRef.
        k = self.k0

        # Differentiate gamma along (v, k*v, k*v). The shifted fraction
        # vanishes exactly for c=0, avoiding cancellation for m=1.
        r = self.ref * (1 - k) / self.failure(self.ref * k)
        if r >= 1:
            raise ValueError("K0nc at or beyond failure")
        fraction = self.shift / (self.ref * k + self.shift)
        factor = 1 - self.rf * r
        dg = (
            2
            * (1 - k)
            / self.weight(self.ref * k)
            * (
                (1 - self.exp + self.exp * fraction)
                * (1 / (self.ei * factor) - 1 / self.E)
                + fraction * self.rf * r / (self.ei * factor**2)
            )
        )
        psi = self.dilation(self.ref, self.ref * k)
        e = self.E * self.weight(self.ref * k)
        axial = 1 / self.oed - (1 - 2 * self.nu * k) / e - (1 - psi) * dg / 2
        lateral = (self.nu - (1 - self.nu) * k) / e + (1 + psi) * dg / 4
        volume = axial + 2 * lateral
        if volume <= 0 or axial <= lateral or dg < 0:
            raise ValueError("Incompatible EoedRef, K0nc and triaxial stiffnesses")
        p = (1 + 2 * k) / 3
        self.alpha2 = 1.5 * (1 - k) * volume / (p * (axial - lateral))
        ratio = np.sqrt(p * p + (1 - k) ** 2 / self.alpha2)
        self.pc_ref = self.ref * ratio
        self.H = ratio / volume

    def pc(self, v):
        power = 1 - self.exp
        if power == 0:
            return self.pc0 * np.exp(self.H * v / self.pc_ref)
        return self.pc0 * np.exp(
            np.log1p(
                power * self.H * v / self.pc0 * (self.pc0 / self.pc_ref) ** self.exp
            )
            / power
        )

    def radius(self, s):
        p = s.mean()
        return np.sqrt(p * p + 1.5 * ((s - p) @ (s - p)) / self.alpha2)

    def update(self, stress, de, hist=History(), tangent=True):
        old = tensor(stress)
        E = self.E * (self.weight(np.linalg.eigvalsh(old)[0]) if self.hs else 1.0)
        K, G = E / (3 * (1 - 2 * self.nu)), E / (2 * (1 + self.nu))
        trial = old + elastic(K, G, strain_tensor(de))
        if self.hs:
            new, h, D, err = self.correct(trial, K, G, hist)
        else:
            new, dl, D, err = coulomb(
                trial,
                K,
                G,
                planes(self.sf),
                planes(self.sp),
                self.limit,
                0.0,
                tension=self.tension,
                screen=getattr(self, "screen", False),
            )
            h = History(hist.gamma + float(dl), 0.0)
        ds = new - old
        ep = (
            strain_tensor(de)
            - (ds - np.eye(3) * np.trace(ds) / 3) / (2 * G)
            - np.eye(3) * np.trace(ds) / (9 * K)
        )
        plastic = pack(ep) * [1, 1, 1, 2, 2, 2]
        C = (
            np.column_stack([pack(D(strain_tensor(b))) for b in np.eye(6)])
            if tangent
            else None
        )
        if (
            not np.isfinite(new).all()
            or not np.isfinite(plastic).all()
            or (tangent and not np.isfinite(C).all())
        ):
            raise ValueError("Nonfinite constitutive update")
        return pack(new), h, plastic, C, float(err)

    def correct(self, trial, K, G, hist):
        vals, V = np.linalg.eigh(trial)
        t, V = vals[::-1], V[:, ::-1]
        scale = max(self.ref, abs(t).max())
        D = np.full((3, 3), K - 2 * G / 3) + 2 * G * IDENTITY

        def violations(s, g, v):
            minor = max(s[2], -self.shift + 1.0e-9 * self.ref)
            return s[0] - s[2] - self.surface(minor, g), self.radius(s) - self.pc(v)

        fs, fc = violations(t, hist.gamma, hist.cap_strain)
        if max(fs, fc) <= scale * 1.0e-11 and t[2] + self.shift > 0:
            return trial, hist, lambda e: elastic(K, G, e), max(0.0, fs, fc) / scale
        # Smooth face, two possible triaxial edges and associated elliptic cap.
        for shear, cap in ([(False, True)] if fc > 0 else []) + [
            (True, False),
            (True, True),
        ]:
            edges = [None]
            if shear:
                edges += [1, 0]
                if t[1] - t[2] < scale * 1e-12:
                    edges = [1]
                elif t[0] - t[1] < scale * 1e-12:
                    edges = [0]
            for edge in edges:
                # Unknowns are principal stresses, total shear multiplier,
                # cap volume and, on edges, a second facet multiplier.
                def equations(y, shear=shear, cap=cap, edge=edge):
                    s = y[:3] * scale
                    dg, dv = y[3:5] * scale / G
                    flow = np.zeros(3)
                    if shear:
                        psi = self.dilation(s[0], s[2])
                        flow = dg * np.array([1 - psi, 0.0, -1 - psi]) / 2
                        if edge is not None:
                            share = y[5] * scale / G
                            flow[1] = share * (-1 - psi if edge else 1 - psi) / 2
                            flow[2 if edge else 0] -= flow[1]
                    if cap:
                        p = max(s.mean(), 1.0e-9 * scale)
                        flow += dv * (1 / 3 + 1.5 * (s - p) / (self.alpha2 * p))
                    a, b = violations(
                        s, max(0.0, hist.gamma + dg), max(0.0, hist.cap_strain + dv)
                    )
                    out = [
                        *((s - t + D @ flow) / scale),
                        a / scale if shear else y[3],
                        b / scale if cap else y[4],
                    ]
                    if edge is not None:
                        out.append(y[edge] - y[edge + 1])
                    return np.array(out)

                y = np.zeros(5 + int(edge is not None))
                y[:3] = t / scale
                y[3] = max(0.0, fs) / (4 * scale) if shear else 0.0
                y[4] = max(0.0, fc) * G / (scale * K) if cap else 0.0
                if edge is not None:
                    y[5] = y[3] / 2
                sol = root(equations, y, options={"xtol": 1.0e-11, "maxfev": 150})
                y = sol.x
                s = y[:3] * scale
                if (
                    not np.isfinite(y).all()
                    or min(y[3:]) < -1e-11
                    or (edge is not None and y[5] > y[3] + 1e-11)
                    or max(np.diff(s)) > scale * 1e-10
                    or s[2] + self.shift <= 0
                    or (cap and s.mean() <= 0)
                ):
                    continue
                h = History(
                    hist.gamma + max(0.0, float(y[3] * scale / G))
                    if shear
                    else hist.gamma,
                    hist.cap_strain + max(0.0, float(y[4] * scale / G))
                    if cap
                    else hist.cap_strain,
                )
                err = max(
                    abs(equations(y)).max(),
                    max(violations(s, h.gamma, h.cap_strain)) / scale,
                )
                if not np.isfinite(err) or err > 1e-9:
                    continue
                # Differentiate the converged active equations, then account for
                # rotations of the trial principal axes.
                J = None

                def tangent(e, y=y, s=s, equations=equations):
                    nonlocal J
                    if J is None:
                        step = 1e-7
                        jac = np.column_stack(
                            [
                                (equations(y + d) - equations(y - d)) / (2 * step)
                                for d in np.eye(len(y)) * step
                            ]
                        )
                        J = np.linalg.solve(jac, np.eye(len(y), 3))[:3]
                    a = V.T @ elastic(K, G, e) @ V
                    v = np.diag(J @ np.diag(a))
                    for i, j in combinations(range(3), 2):
                        ratio = (
                            (s[i] - s[j]) / (t[i] - t[j])
                            if t[i] - t[j] > scale * 1e-10
                            else J[i, i] - J[i, j]
                        )
                        v[i, j] = v[j, i] = ratio * a[i, j]
                    return V @ v @ V.T

                return (V * s) @ V.T, h, tangent, err
        raise ValueError(
            "Hardening Soil return failed. Check confinement or reduce increment"
        )
