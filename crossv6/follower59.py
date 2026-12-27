"""Hydrostatic resultants on a rotating stem and the loaded cover."""

import numpy as np
from scipy.sparse import block_diag, csr_matrix

from crossv6.coupled57 import Coupled
from general.corner58 import Corner
from general.flood import WATER
from general.mesh import require


def resultant(b, q, h, g):
    # Right-hand reservoir, free surface fixed relative to reference grade.
    _, v, a = q
    c, s = np.cos(a), np.sin(a)
    L, d, H = b.w["width"], b.w["depth"], b.w["height"]
    require(c > 0.5 and h >= 0, "Outside wall orientation range")
    F = np.zeros(3)
    if h:
        z = h - v + d * (1 - c)
        wet = max(0.0, z / c)
        require(wet <= H, "Water overtops rotated crest")
        V = 0.5 * WATER * c * wet**2
        F += V * np.array([-c, -s, d + wet / 3])
        # Exact linear-depth integral on the submerged part of the cover.
        lo, hi = 0.0, L
        if s > 0:
            hi = np.clip(z / s, 0, L)
        elif s < 0:
            lo = np.clip(z / s, 0, L)
        depth = np.maximum(0.0, z - s * np.array([lo, hi]))
        total = WATER * (hi - lo) * depth.sum() / 2
        moment = lo * total + WATER * (hi - lo) ** 2 * (depth[0] + 2 * depth[1]) / 6
        F += np.array([s * total, -c * total, -moment])
    # Effective replacement weight at plate mid-depth, stem at mid-height.
    stem = g * b.w["area"] * b.w["unitWeight"] * H
    net = g * b.net * L
    F[1] -= net + stem
    F[2] += stem * s * (d + H / 2) - net * (c * L / 2 - s * b.w["baseThickness"] / 2)
    return F


class Following(Coupled):
    def __init__(self, level, T):
        self.head = self.gravity = 0.0
        super().__init__(level, T)
        self.contact = Corner(self.s.base)
        self.initial = self.evaluate(self.u, self.p, 1.0, False)[0]

    def service(self, dt, h, g):
        self.head, self.gravity = h, g
        return super().service(dt, h, g)

    def step(self, p, h, g, f):
        self.head, self.gravity = h, g
        return super().step(p, h, g, f)

    def correction(self, q):
        b = self.s.base
        return (
            resultant(b, q, self.head, self.gravity)
            - self.map.T @ b.load(self.head, self.gravity)[-b.size :]
        )

    def evaluate(self, u, p, f, tangent):
        r, K, *states = super().evaluate(u, p, f, tangent)
        if self.head or self.gravity:
            q = u[-3:]
            r[-3:] -= self.correction(q)
            if tangent:
                h = 1e-7
                J = np.column_stack(
                    [
                        (self.correction(q + e) - self.correction(q - e)) / (2 * h)
                        for e in np.eye(3) * h
                    ]
                )
                K -= block_diag(
                    [csr_matrix((len(u) - 3, len(u) - 3)), csr_matrix(J)], format="csr"
                )
        return r, K, *states


def stage(k, t):
    from pathlib import Path

    from crossv6.path58 import run

    return run(k, t, True, wall=Following(k, t), root=Path("runs/round59"))


if __name__ == "__main__":
    import sys

    stage(int(sys.argv[1]), float(sys.argv[2]))
