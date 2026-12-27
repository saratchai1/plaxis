"""Coupled Coulomb cone solve in numerical units kN and mm.

z=(p,t/mu) and s=(gap+mu*|slip|, mu*slip). Complementarity between
these Lorentz cones enforces unilateral contact and maximum dissipation.
H maps z to scaled displacements. It can be singular after subdivision.
"""

import numpy as np
from scipy.linalg import lstsq


def project(v, derivative=True):
    """Euclidean Lorentz projection and one generalized derivative."""
    w = v[:, 1:]
    r = np.linalg.norm(w, axis=1)
    interior = v[:, 0] >= r
    shell = abs(v[:, 0]) < r
    p = np.zeros_like(v)
    p[interior] = v[interior]
    n = w[shell] / r[shell, None]
    t = 0.5 * (r[shell] + v[shell, 0])
    p[shell, 0] = t
    p[shell, 1:] = t[:, None] * n
    if not derivative:
        return p
    J = np.zeros((len(v), 3, 3))
    J[interior] = np.eye(3)
    J[shell, 0, 0] = 0.5
    J[shell, 1:, 0] = J[shell, 0, 1:] = 0.5 * n
    nn = n[:, :, None] * n[:, None, :]
    J[shell, 1:, 1:] = 0.5 * nn + (t / r[shell])[:, None, None] * (np.eye(2) - nn)
    return p, J


def polish(H, b, guess, limit=90):
    """Newton correction with rank-revealing QR and backtracking.

    Rank cutoffs affect only trial directions. Acceptance always uses
    the original, unregularized equations and relative complementarity.
    """
    z = np.asarray(guess, dtype=float)
    if not all(np.isfinite(x).all() for x in (H, b, z)):
        raise ValueError("Non-finite cone input")

    def evalz(z):
        s = H @ z + b
        sl = s.reshape(-1, 3)[:, 1:]
        length = np.linalg.norm(sl, axis=1)
        s[::3] += length
        P, D = project((z - s).reshape(-1, 3))
        err = z - P.ravel()
        res = max(abs(err).max(), abs(s @ z) / max(1, abs(z @ (H @ z)) / 2))
        return res, err, D

    for i in range(limit):
        res, err, D = evalz(z)
        if res < 1e-12:
            return z, i, float(res)
        M = H - np.eye(len(z))
        ds = (H @ z + b).reshape(-1, 3)[:, 1:]
        grad = ds / np.maximum(np.linalg.norm(ds, axis=1)[:, None], 1e-14)
        M[::3] += grad[:, 0, None] * H[1::3] + grad[:, 1, None] * H[2::3]
        J = np.eye(len(z)) + (D @ M.reshape(-1, 3, len(z))).reshape(H.shape)
        for cutoff in [1e-8, 1e-11, 1e-6, 1e-4, 1e-2]:
            d = lstsq(J, -err, cond=cutoff, lapack_driver="gelsy")[0]
            for k in range(8):
                cand = z + (0.5**k) * d
                if np.linalg.norm(evalz(cand)[1]) < np.linalg.norm(err):
                    break
            else:
                continue
            break
        else:
            raise ValueError(f"stalled {i} {res} {max(abs(err))}")
        z = cand
    raise ValueError(f"Cone correction exhausted {limit} trials")


class Predictor:
    """Preconditioned projected iteration, used only to seed the correction."""

    def __init__(self, H, beta=100.0):
        if not np.isfinite(beta) or beta <= 0:
            raise ValueError("Expected positive predictor scale")
        self.beta = beta
        self.weights = np.repeat(
            1 / np.sqrt(H.diagonal().reshape(-1, 3).max(axis=1)), 3
        )
        self.G = self.weights[:, None] * H * self.weights
        self.R = np.linalg.inv(np.eye(len(H)) + beta * self.G)

    def start(self, b, previous):
        g = previous / self.weights
        offset = b * self.weights
        for i in range(12000):
            linear = self.G @ g
            v = linear + offset
            v[::3] += np.linalg.norm(v.reshape(-1, 3)[:, 1:], axis=1)
            p = project((g - self.beta * v).reshape(-1, 3), False)
            new = self.R @ (p.ravel() + self.beta * linear)
            if abs(g - new).max() < 1e-9:
                return g * self.weights, i + 1, "seed tolerance reached"
            g += 1.5 * (new - g)
        return g * self.weights, i + 1, "seed budget exhausted"
