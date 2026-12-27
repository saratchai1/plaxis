"""Updated-Lagrangian Q4 incremental Biot strain in a polar frame."""

import numpy as np

from .mesh import quadrature, require, shape
from .system import sparse

I = np.eye(2)
J = np.array([[0.0, -1.0], [1.0, 0.0]])
PAIR = np.array([[0, 3], [3, 1]])


def adj(a):
    return a.trace(axis1=-2, axis2=-1)[..., None, None] * I - a


def polar(F):
    a = F[:, 0, 0] + F[:, 1, 1]
    b = F[:, 1, 0] - F[:, 0, 1]
    norm = np.hypot(a, b)
    require(np.all(np.linalg.det(F) > 0), "Inverted incremental deformation")
    R = (a[:, None, None] * I + b[:, None, None] * J) / norm[:, None, None]
    return R, R.transpose(0, 2, 1) @ F


def rotate(v, R, engineering=False):
    T = v[:, PAIR].copy()
    if engineering:
        T[:, 0, 1] *= 0.5
        T[:, 1, 0] *= 0.5
    T = R @ T @ R.transpose(0, 2, 1)
    out = v.copy()
    out[:, 0] = T[:, 0, 0]
    out[:, 1] = T[:, 1, 1]
    out[:, 3] = T[:, 0, 1] * (2 if engineering else 1)
    out[:, 4:6] = (R @ v[:, [5, 4], None])[:, ::-1, 0]
    return out


def derivative(R, U, S, C):
    """d(R S adj U)/dF in the last accepted configuration."""
    D = np.empty((len(S), 4, 4))
    for k, dF in enumerate(np.eye(4).reshape(4, 2, 2)):
        A = R.transpose(0, 2, 1) @ dF
        w = ((A[:, 1, 0] - A[:, 0, 1]) / (U[:, 0, 0] + U[:, 1, 1]))[:, None, None]
        dU = A - w * (J @ U)
        e = np.column_stack([dU[:, 0, 0], dU[:, 1, 1], dU[:, 0, 1] + dU[:, 1, 0]])
        dS = (C[:, :, [0, 1, 3]] @ e[:, :, None])[:, :, 0][:, PAIR]
        D[:, :, k] = (R @ ((w * (J @ S) + dS) @ adj(U) + S @ adj(dU))).reshape(-1, 4)
    return D


class Updated:
    def __init__(self, soil):
        self.soil = soil
        m = soil.m
        require(m.d == 2 and not m.axis and m.e.shape[1] == 4, "Plane strain Q4 only")
        self.m = m
        self.check = np.array([shape(p, m.sign)[1] for p in m.sign])
        self.reference = np.linalg.det(m.X.transpose(0, 2, 1)[:, None] @ self.check)
        self.reload()

    def quality(self, x):
        A = x[self.m.e].transpose(0, 2, 1)[:, None] @ self.check
        det = np.linalg.det(A)
        ratio = det / self.reference
        scaled = det / np.maximum(np.prod(np.linalg.norm(A, axis=-2), axis=-1), 1e-30)
        require(
            np.all(np.isfinite(ratio)) and ratio.min() > 0.02 and scaled.min() > 0.02,
            f"Mesh quality J={ratio.min():g}, scaled={scaled.min():g}",
        )
        return float(ratio.min()), float(scaled.min())

    def reload(self):
        m = self.m
        self.x = m.x + self.soil.u.reshape(-1, 2)
        self.points = []
        for pt in quadrature(2):
            N, D = shape(pt, m.sign)
            A = self.x[m.e].transpose(0, 2, 1) @ D
            grad = D @ np.linalg.inv(A)
            B = np.zeros((m.ne, 4, 8))
            B[:, :2, ::2] = B[:, 2:, 1::2] = grad.transpose(0, 2, 1)
            self.points.append((N, B, np.linalg.det(A)))

    def evaluate(self, u, p, tangent):
        m, s = self.m, self.soil
        quality = self.quality(m.x + u.reshape(-1, 2))
        du = (u - s.u)[m.dofs]
        force = np.zeros((m.ne, 8))
        K = np.zeros((m.ne, 8, 8)) if tangent else None
        stress = np.empty_like(s.sigma)
        ep, history, errors = s.ep.copy(), s.hist.copy(), np.zeros_like(s.errors)
        cache = {}
        for k, (N, B, vol) in enumerate(self.points):
            F = I + (B @ du[:, :, None]).reshape(-1, 2, 2)
            R, U = polar(F)
            de = np.zeros((m.ne, 6))
            de[:, 0] = 1 - U[:, 0, 0]
            de[:, 1] = 1 - U[:, 1, 1]
            de[:, 3] = -U[:, 0, 1] - U[:, 1, 0]
            C = np.empty_like(s.s.C) if tangent else None
            s.station_return(k, de, stress, C, history, ep, errors, cache)
            S = stress[k][:, PAIR] - (p[m.e] @ N)[:, None, None] * I
            P = R @ S @ adj(U)
            Bt = B.transpose(0, 2, 1) * vol[:, None, None]
            force += (Bt @ P.reshape(-1, 4, 1))[:, :, 0]
            if tangent:
                K += Bt @ derivative(R, U, S, C) @ B
            stress[k] = rotate(stress[k], R)
            ep[k] = rotate(ep[k], R, True)
        f = np.zeros(m.width)
        np.add.at(f, m.dofs, force)
        if tangent:
            K = sparse(K, m.dofs, m.dofs, m.width, m.width)
        return f, K, (stress, history, ep, errors), quality

    def accept(self, u, state):
        self.soil.sigma, self.soil.hist, self.soil.ep, self.soil.errors = state
        self.soil.u = u.copy()
        self.reload()
