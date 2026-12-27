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

    def evaluate(self, u, p, factor, tangent):
        b = self.b
        B, G, gap, rel, N, T, a, t = self.frame(u)
        kn, kt, mu = b.w["kn"], b.w["kt"], b.w["friction"] / factor
        raw = b.initial + kn * gap
        normal = np.maximum(0.0, raw)
        test = kt * (rel - self.slip)
        shear = np.clip(test, -mu * normal, mu * normal)
        pressure = b.trace @ p[b.nodes]
        w = b.wt * (normal + pressure)
        v = b.wt * shear
        force = B.T @ w + G.T @ v
        K = None
        if tangent:
            slide = abs(test) > mu * normal
            dN = diags(b.wt * kn * (raw > 0)) @ B
            dT = (
                diags(mu * np.sign(test) * slide) @ dN
                + diags(b.wt * kt * (~slide) * (raw > 0)) @ G
            )
            H = self.e.T @ csr_matrix((T.T @ w - N.T @ v)[None, :])
            K = B.T @ dN + G.T @ dT + H + H.T - (w @ a + v @ t) * (self.e.T @ self.e)
        return force, K, (rel - shear / kt, normal, shear, np.maximum(-raw / kn, 0.0))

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
