"""Co-rotating rigid footing with compression-only Gauss contacts."""

import numpy as np
from scipy.sparse import csr_matrix, diags

from .mesh import require


class Contact:
    def __init__(self, b):
        self.b = b
        k = b.count
        m = b.m
        n = len(b.wt)
        self.x = b.trace @ m.x[b.nodes] + [0, b.w["depth"]]
        self.nx = np.zeros(n)
        self.nx[k:] = np.repeat([1.0, -1.0], (n - k) // 2)
        self.ny = np.arange(n) < k
        A = b.trace @ csr_matrix(
            (np.ones(len(b.nodes)), (np.arange(len(b.nodes)), b.nodes)),
            shape=(len(b.nodes), m.n),
        )
        self.D = []
        for j in range(2):
            B = A.tocoo()
            self.D.append(
                csr_matrix(
                    (
                        np.r_[B.data, -np.ones(n)],
                        (
                            np.r_[B.row, np.arange(n)],
                            np.r_[2 * B.col + j, np.full(n, m.width + j)],
                        ),
                    ),
                    shape=(n, m.width + 3),
                )
            )
        self.slip = np.zeros(n)
        self.e = csr_matrix(([1.0], ([0], [m.width + 2])), shape=(1, m.width + 3))

    def frame(self, u):
        c, s = np.cos(u[-1]), np.sin(u[-1])
        x, y = self.D
        X = self.x[:, 0] + x @ u
        Y = self.x[:, 1] + y @ u
        nx = c * self.nx - s * self.ny
        ny = s * self.nx + c * self.ny
        a = nx * X + ny * Y
        t = -ny * X + nx * Y
        gap = a - (self.x[:, 0] * self.nx + self.x[:, 1] * self.ny)
        rel = t - (-self.x[:, 0] * self.ny + self.x[:, 1] * self.nx)
        N = diags(nx) @ x + diags(ny) @ y
        T = diags(-ny) @ x + diags(nx) @ y
        B = N + csr_matrix(t[:, None]) @ self.e
        G = T - csr_matrix(a[:, None]) @ self.e
        return B, G, gap, rel, N, T, a, t

    def coverage(self, t):
        return np.ones_like(t), np.zeros_like(t)

    def evaluate(self, u, p, factor, tangent):
        b = self.b
        B, G, gap, rel, N, T, a, t = self.frame(u)
        kn, kt, mu = b.w["kn"], b.w["kt"], b.w["friction"] / factor
        raw = b.initial + kn * gap
        normal = np.maximum(0.0, raw)
        test = kt * (rel - self.slip)
        shear = np.clip(test, -mu * normal, mu * normal)
        pressure = b.trace @ p[b.nodes]
        weight, slope = self.coverage(t)
        w = b.wt * (weight * normal + pressure)
        v = b.wt * weight * shear
        force = B.T @ w + G.T @ v
        K = None
        if tangent:
            slide = abs(test) > mu * normal
            dN = diags(b.wt * kn * (raw > 0)) @ B
            dT = (
                diags(mu * np.sign(test) * slide) @ dN
                + diags(b.wt * kt * (~slide) * (raw > 0)) @ G
            )
            dN = diags(weight) @ dN + diags(b.wt * normal * slope) @ G
            dT = diags(weight) @ dT + diags(b.wt * shear * slope) @ G
            H = self.e.T @ csr_matrix((T.T @ w - N.T @ v)[None, :])
            K = B.T @ dN + G.T @ dT + H + H.T - (w @ a + v @ t) * (self.e.T @ self.e)
        return (
            force,
            K,
            (
                rel - (weight > 0) * shear / kt,
                weight * normal,
                weight * shear,
                np.maximum(-raw / kn, 0.0),
            ),
        )

    def describe(self, state, factor):
        slip, N, T, gap = state
        b = self.b
        k = b.count
        total = N[:k] @ b.wt[:k]
        mu = b.w["friction"] / factor
        require(
            total > 0 and np.all(abs(T) <= mu * N + 1.0e-7),
            "Detached or invalid contact",
        )
        return {
            "normal": total,
            "frictionUse": abs(T[:k] @ b.wt[:k]) / (mu * total),
            "maxGap": max(gap[:k]),
            "openWidth": b.wt[:k] @ (gap[:k] > 1.0e-9),
            "center": b.abscissa @ (b.wt[:k] * N[:k]) / total,
            "maxSlip": max(abs(slip[:k])),
            "shear": T[:k] @ b.wt[:k],
        }


class Sliding(Contact):
    """Project soil stations onto a finite, straight rigid master in its local frame."""

    def coverage(self, t):
        b = self.b
        x = -t[: b.count]
        w = np.ones_like(t)
        dw = np.zeros_like(t)
        # Regularize edge release only within the first tenth of a master span.
        width = 0.1 * b.length
        z = np.clip(np.minimum(x, b.w["width"] - x) / width, 0.0, 1.0)
        w[: b.count] = z * z * (3 - 2 * z)
        dw[: b.count] = (
            np.where(x < b.w["width"] / 2, -1.0, 1.0) * 6 * z * (1 - z) / width
        )
        return w, dw

    def projection(self, u):
        b = self.b
        t = self.frame(u)[-1]
        x = -t[: b.count]
        valid = (x >= 0) & (x <= b.w["width"])
        ids = np.minimum(np.floor(x / b.length).astype(int), b.b - 1)
        return x, np.where(valid, ids, -1)

    def metrics(self, u, state):
        b = self.b
        x, ids = self.projection(u)
        load = b.wt[: b.count] * state[1][: b.count]
        require(not np.any(load[ids < 0]), "Force outside finite master")
        return {
            "center": x @ load / load.sum(),
            "outside": int((ids < 0).sum()),
            "remapped": int(
                ((ids >= 0) & (ids != np.floor(b.abscissa / b.length))).sum()
            ),
            "loadedRemapped": int(
                ((load > 0) & (ids != np.floor(b.abscissa / b.length))).sum()
            ),
        }
