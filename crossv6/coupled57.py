"""Incremental volume balance and backward Euler pressure on the accepted grid."""

import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import splu

from crossv6.wall55 import channel
from crossv6.wall56 import Wall
from general.flood import WATER
from general.mesh import require
from general.rotating import Sliding
from general.system import sparse


class Coupled(Wall):
    def __init__(self, level, T):
        super().__init__(level)
        require(np.isfinite(T) and T >= 0, "Invalid line transmissivity")
        self.contact = Sliding(self.s.base)
        self.T = T
        self.ids, _ = channel(self.s, 0.0)
        b, m = self.s.base, self.s.m
        self.trace = b.trace @ sp.eye(m.n, format="csr")[b.nodes]
        self.p = self.s.p.copy()
        self.initial = self.evaluate(self.u, self.p, 1.0, False)[0]

    def conductivity(self):
        s, m = self.s, self.s.m
        local = 0.0
        for _, B, vol in self.body.points:
            D = B[:, :2, ::2].transpose(0, 2, 1)
            local += (D * s.s.k[:, None, :]) @ D.transpose(0, 2, 1) * vol[:, None, None]
        H = sparse(local, m.e, m.e, m.n, m.n)
        if self.T:
            D = sp.eye(m.n, format="csr")[self.ids]
            ds = np.linalg.norm(np.diff(self.body.x[self.ids], axis=0), axis=1)
            require(ds.min() > 0, "Collapsed channel")
            D = D[1:] - D[:-1]
            H += D.T @ sp.diags(self.T / WATER / ds) @ D
        return H

    def volume(self, u, tangent):
        m, b = self.s.m, self.s.base
        du = (u[:-3] - self.u[:-3])[m.dofs]
        local = np.zeros((m.ne, 4))
        jac = 0.0
        for N, B, area in self.body.points:
            a, bx, c, d = (B @ du[:, :, None])[:, :, 0].T
            local += (area * (a + d + a * d - bx * c))[:, None] * N
            if tangent:
                grad = np.column_stack([1 + d, -c, -bx, 1 + a])[:, None, :] @ B
                jac += area[:, None, None] * N[None, :, None] * grad
        v = np.zeros(m.n)
        np.add.at(v, m.e, local)
        A, _, gap, *_ = self.contact.frame(u)
        v -= self.trace.T @ (b.wt * (gap - self.contact.frame(self.u)[2]))
        Q = None
        if tangent:
            Q = (
                sparse(jac, m.e, m.dofs, m.n, len(u))
                - self.trace.T @ sp.diags(b.wt) @ A
            )
        return v, Q

    def service(self, dt, h, g):
        require(np.isfinite([dt, h, g]).all() and dt > 0, "Invalid service step")
        b = self.s.base
        f = b.load(h, g)
        rhs = self.initial + np.r_[f[: -b.size], self.map.T @ f[-b.size :]]
        S = self.s.s.S
        H = dt * self.conductivity()
        x = np.r_[self.u, self.p]
        n = len(self.u)
        free = np.r_[self.free, np.ones(len(self.p), bool)]
        for nodes, val in [(b.left, 0.0), (b.top, h * WATER)]:
            idx = n + np.asarray(nodes)
            free[idx] = False
            x[idx] = val

        def evaluate(z, deriv):
            u, p = z[:n], z[n:]
            a, K, state, slip, q = self.evaluate(u, p, 1.0, deriv)
            v, Q = self.volume(u, deriv)
            storage = v + S @ (p - self.p)
            flow = storage + H @ p
            A = sp.bmat([[K, -Q.T], [Q, S + H]], format="csr") if deriv else None
            return np.r_[a - rhs, flow], A, state, slip, q, storage

        F = max(1.0, max(abs(f)))
        W = max(1e-6, F * b.w["width"] / self.s.soil.laws[0].E)
        scale = np.where(np.arange(len(x)) < n, F, W)

        def norm(r):
            return np.max(abs(r[free] / scale[free]))

        for i in range(32):
            r, A, state, slip, q, storage = evaluate(x, True)
            err = norm(r)
            if err <= 1e-8:
                break
            delta = splu(A[free][:, free].tocsc()).solve(-r[free])
            for j in range(10):
                z = x.copy()
                z[free] += delta * 0.5**j
                try:
                    test = norm(evaluate(z, False)[0])
                except (ValueError, FloatingPointError):
                    continue
                if test < err:
                    x = z
                    break
            else:
                raise ValueError(f"Coupled line search {err:g}")
        else:
            raise ValueError(f"Coupled iteration limit {err:g}")
        u = x[:n]
        row = self.contact.describe(slip, 1.0)
        row.update(self.contact.metrics(u, slip))
        flux = r[n:][~free[n:]].sum()
        balance = storage.sum() - flux
        require(abs(balance) < 1e-7, "Water imbalance")
        row.update(
            factor=1.0,
            crestUx=u[-3] - (b.w["depth"] + b.w["height"]) * np.sin(u[-1]),
            rotation=u[-1],
            minJ=q[0],
            minScaled=q[1],
            residual=err,
            iterations=i + 1,
            exchange=flux,
            storage=storage.sum(),
            balance=balance,
        )
        self.body.accept(u[:-3], state)
        self.contact.slip = slip[0]
        self.u = u.copy()
        self.p = x[n:].copy()
        return row
