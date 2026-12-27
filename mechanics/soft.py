"""Isotropic logarithmic Soft Soil variant, compression positive, SI.

An associated shifted p-q cap and zero-dilatancy Mohr-Coulomb planes
share the same end stress. No commercial implementation is assumed.
"""

import math

import numpy as np
from scipy.optimize import brentq

from .checks import fields, number
from .point import IDENTITY, dev, pack, strain_tensor, tensor
from .soil import History


class SoftSoil:
    hs = False
    soft = True

    def __init__(self, m):
        fields(m, "nu phi c rho initialPressure lambdaStar kappaStar M pc")
        self.nu = number(m, "nu", lo=0, hi=0.49)
        phi = math.radians(number(m, "phi", lo=1, hi=70))
        self.sf = math.sin(phi)
        self.shift = number(m, "c", lo=0) / math.tan(phi)
        self.p0 = number(m, "initialPressure", lo=1)
        self.kap = number(m, "kappaStar", lo=1e-6, hi=1)
        self.lam = number(m, "lambdaStar", lo=1e-6, hi=1)
        self.M = number(m, "M", lo=0.01, hi=10)
        self.pc0 = number(m, "pc", lo=self.p0)
        if self.lam <= self.kap or self.M <= 6 * self.sf / (3 - self.sf):
            raise ValueError(
                "Need lambdaStar > kappaStar and M above MC compression slope"
            )
        self.E = 3 * (1 - 2 * self.nu) * (self.p0 + self.shift) / self.kap
        self.hard = self.lam - self.kap
        self.scale = self.kap * self.hard / self.lam

    def pc(self, v):
        return (self.pc0 + self.shift) * math.exp(v / self.hard) - self.shift

    def integrate(self, stress, de, hist):
        old = tensor(stress)
        e = strain_tensor(de)
        p = np.trace(old) / 3 + self.shift
        if p <= 0:
            raise ValueError("Soft Soil needs positive shifted pressure")
        # Exact logarithmic elastic volume change. Freeze G at the start.
        G = 1.5 * (1 - 2 * self.nu) / (1 + self.nu) * p / self.kap
        a = np.trace(e) / self.kap
        if abs(a) > 40:
            raise ValueError("Reduce volumetric increment")
        pt = p * math.exp(a)
        pc = self.pc(hist.cap_strain) + self.shift
        s = dev(old) + 2 * G * dev(e)
        q2 = 1.5 * np.sum(s * s)
        axes = None

        def project(P, t):
            # MC projection with zero dilation preserves the mean pressure.
            # Resolve a single plane or either repeated-principal-stress edge.
            nonlocal axes
            if math.sqrt(q2) * t <= 6 * self.sf / (3 + self.sf) * P:
                return None, 0.0, q2 * t * t
            if axes is None:
                eig, V = np.linalg.eigh(s)
                axes = (*map(float, eig), V)
            i, j, k, _ = axes
            x, y, z = P + t * i, P + t * j, P + t * k
            A, B = 1 - self.sf, 1 + self.sf
            delta = (A * z - B * x) / 2
            if delta <= 0:
                return None, 0.0, q2 * t * t
            if x + delta > y:
                hi = 3 * P * B / (B + 2 * A)
                lo = mid = (3 * P - hi) / 2
                delta = z - hi
            elif z - delta < y:
                lo = 3 * P * A / (A + 2 * B)
                hi = mid = (3 * P - lo) / 2
                delta = lo - x
            else:
                lo, mid, hi = x + delta, y, z - delta
            q = 1.5 * ((lo - P) ** 2 + (mid - P) ** 2 + (hi - P) ** 2)
            return (lo, mid, hi), delta / (2 * t * G), q

        vals, dl, q = project(pt, 1.0)
        t = 1.0
        err = 0.0
        v = 0.0
        P = pt
        if pt + q / (self.M**2 * pt) > pc * (1 + 1e-12):
            # r=Pc/P. On the wet side cap normal has trace 2-r.
            # Hardening and log elasticity eliminate volumetric plasticity v.
            log_r0 = math.log(pc / pt)

            def point(r):
                v = max(0.0, self.scale * (math.log(r) - log_r0))
                P = pt * math.exp(-v / self.kap)
                t = (2 - r) / (2 - r + 6 * G * v / (self.M**2 * P))
                vals, dl, q = project(P, t)
                f = 1 + q / (self.M * P) ** 2 - r
                return f, vals, dl, t, v, P

            lo = max(1.0, pc / pt)
            if lo >= 2:
                raise ValueError("Soft Soil dry-side cap")
            r = brentq(lambda r: point(r)[0], lo, 2.0, xtol=1e-14)
            f, vals, dl, t, v, P = point(r)
            err = max(err, abs(f))
        if vals is None:
            new = P * IDENTITY + t * s
        else:
            V = axes[3]
            new = (V * vals) @ V.T
            err = max(err, abs((1 - self.sf) * vals[2] - (1 + self.sf) * vals[0]) / P)
        h = History(hist.gamma + float(dl), hist.cap_strain + v)
        ep = dev(e) - (dev(new) - dev(old)) / (2 * G) + IDENTITY * (v / 3)
        if err > 1e-8 or not np.isfinite(new).all() or P < 1e-9:
            raise ValueError("Invalid Soft Soil return")
        return (
            pack(new - self.shift * IDENTITY),
            h,
            pack(ep) * [1, 1, 1, 2, 2, 2],
            float(err),
            G,
            P,
        )

    def update(self, stress, de, hist=None, tangent=True):
        if hist is None:
            hist = History()
        new, h, plastic, err, G, P = self.integrate(stress, de, hist)
        C = None
        if tangent:
            if h == hist:
                C = np.diag([2 * G] * 3 + [G] * 3)
                C[:3, :3] += P / self.kap - 2 * G / 3
            else:
                # Differentiate from the committed state, never trial history.
                step = 1e-8
                C = np.column_stack(
                    [
                        (
                            self.integrate(stress, de + d, hist)[0]
                            - self.integrate(stress, de - d, hist)[0]
                        )
                        / (2 * step)
                        for d in np.eye(6) * step
                    ]
                )
            if not np.isfinite(C).all():
                raise ValueError("Nonfinite Soft Soil tangent")
        return new, h, plastic, C, err
