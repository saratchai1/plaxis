"""Regularized closest-face contact for a rigid embedded block."""

import numpy as np
from scipy.sparse import csr_matrix, diags

from .mesh import require
from .rotating import Contact


class Corner(Contact):
    def __init__(self, b, width=0.001):
        super().__init__(b)
        require(0 < width < b.length, "Corner transition width")
        self.width = width
        self.origin = self.geometry(*self.x.T)

    def geometry(self, x, y):
        L = self.b.w["width"]
        side = np.minimum(x, L - x)
        sign = np.where(x < L / 2, 1.0, -1.0)
        # C1 approximation of min(y,x,L-x), exact outside the fillet.
        z = np.clip(0.5 + (side - y) / (2 * self.width), 0.0, 1.0)
        depth = z * y + (1 - z) * side - self.width * z * (1 - z)
        scale = np.hypot(z, 1 - z)
        # Continuous coordinate around the two corners for the tangential spring.
        s = z * (-x) + (1 - z) * np.where(sign > 0, y, -L - y)
        return depth, sign * (1 - z) / scale, z / scale, s

    def local(self, u):
        c, s = np.cos(u[-1]), np.sin(u[-1])
        x, y = self.D
        X = self.x[:, 0] + x @ u
        Y = self.x[:, 1] + y @ u
        return c * X + s * Y, c * Y - s * X

    def tractions(self, x, y, mu):
        b = self.b
        d, nx, ny, s = self.geometry(x, y)
        raw = b.initial + b.w["kn"] * (d - self.origin[0])
        N = np.maximum(raw, 0.0)
        rel = s - self.origin[3]
        T = np.clip(b.w["kt"] * (rel - self.slip), -mu * N, mu * N)
        state = (
            rel - T / b.w["kt"],
            N,
            T,
            np.maximum(-raw / b.w["kn"], 0.0),
            x,
            nx,
            ny,
        )
        return N * nx - T * ny, N * ny + T * nx, state

    def evaluate(self, u, p, factor, tangent):
        b = self.b
        x, y = self.local(u)
        mu = b.w["friction"] / factor
        fx, fy, state = self.tractions(x, y, mu)
        pressure = b.trace @ p[b.nodes]
        fx = b.wt * (fx + pressure * self.nx)
        fy = b.wt * (fy + pressure * self.ny)
        c, s = np.cos(u[-1]), np.sin(u[-1])
        X, Y = self.D
        P = c * X + s * Y
        Q = c * Y - s * X
        A = P + csr_matrix(y[:, None]) @ self.e
        B = Q - csr_matrix(x[:, None]) @ self.e
        force = A.T @ fx + B.T @ fy
        K = None
        if tangent:
            h = 1.0e-9

            def diff(dx, dy):
                a = self.tractions(x + dx, y + dy, mu)
                d = self.tractions(x - dx, y - dy, mu)
                return [
                    diags(b.wt * (i - j) / (2 * h))
                    for i, j in zip(a[:2], d[:2], strict=True)
                ]

            xx, yx = diff(h, 0)
            xy, yy = diff(0, h)
            H = self.e.T @ csr_matrix((Q.T @ fx - P.T @ fy)[None, :])
            K = (
                A.T @ (xx @ A + xy @ B)
                + B.T @ (yx @ A + yy @ B)
                + H
                + H.T
                - (fx @ x + fy @ y) * (self.e.T @ self.e)
            )
        return force, K, state

    def diagnostics(self, u):
        x, y = self.local(u)
        _, _nx, ny, _ = self.geometry(x, y)
        return {
            "switched": int(((ny > 0.5) != self.ny).sum()),
            "fillet": int(((ny > 0) & (ny < 1)).sum()),
        }

    def metrics(self, u, state):
        return self.diagnostics(u)

    def describe(self, state, factor):
        slip, N, T, gap, x, _nx, ny = state
        b = self.b
        # Report the flat part separately from the fillet and vertical faces.
        flat = ny == 1.0
        wt = b.wt * flat
        total = wt @ N
        mu = b.w["friction"] / factor
        require(
            total > 0 and np.all(abs(T) <= mu * N + 1.0e-7), "Invalid corner contact"
        )
        return {
            "normal": total,
            "frictionUse": abs(wt @ T) / (mu * total),
            "shear": wt @ T,
            "center": (wt * N) @ x / total,
            "maxSlip": max(abs(slip[flat])),
            "openWidth": wt @ (gap > 1e-9),
            "maxGap": max(gap[flat]),
            "filletForce": b.wt @ (N * ((ny > 0) & (ny < 1))),
        }
