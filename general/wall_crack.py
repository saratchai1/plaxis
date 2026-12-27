"""Flood-connected vertical slit with a shared tip. SI per metre out of plane."""

import numpy as np
from scipy.sparse import csr_matrix, diags

from .mesh import require
from .poro import WATER


def split(nodes, cells, ids, column, rows):
    """Separate traces above the tip without moving the original grid."""
    pairs = []
    # Node order is lower left, lower right, upper right, upper left.
    right = {cell[3]: cell for cell in cells}
    for j in range(rows):
        left = ids[column, j]
        other = len(nodes)
        nodes.append(nodes[left].copy())
        right[left][3] = other
        if j:
            right[ids[column, j - 1]][0] = other
        pairs.append((left, other))
    tip = ids[column, rows]
    return [*pairs, (tip, tip)]


class FloodCrack:
    def __init__(self, sys, pairs, gamma):
        b = sys.base
        self.faces = np.array(pairs)
        self.nodes = np.unique(self.faces)
        self.depths = -sys.m.x[self.faces[:, 0], 1]
        self.x = float(sys.m.x[self.faces[0, 0], 0])
        self.kn = b.w["kn"]
        self.k0 = 1 - sys.soil.laws[0].sf
        self.initial = self.k0 * gamma * self.depths
        lengths = np.diff(self.depths)
        require(np.all(lengths > 0), "Invalid crack depths")
        self.w = (np.r_[lengths, 0] + np.r_[0, lengths]) / 2
        k = len(pairs)
        self.jump = csr_matrix(
            (
                np.tile([-1.0, 1.0], k),
                (np.repeat(np.arange(k), 2), 2 * self.faces.ravel()),
            ),
            shape=(k, sys.n),
        )
        self.jump.eliminate_zeros()

    def contact(self, u, head, tangent):
        # Hydrostatic reference and effective K0 prestress are balanced initially.
        gap = self.jump @ u
        effective = np.maximum(0, self.initial - self.kn * gap)
        force = self.jump.T @ (self.w * (self.initial - effective - WATER * head))
        K = None
        if tangent:
            K = self.jump.T @ diags(self.w * self.kn * (effective > 0)) @ self.jump
        return force, K

    def describe(self, u, previous, head):
        gap = self.jump @ u
        effective = np.maximum(0, self.initial - self.kn * gap)
        volume = float(self.w @ np.maximum(0, gap))
        before = float(self.w @ np.maximum(0, self.jump @ previous))
        return {
            "x": self.x,
            "depth": float(self.depths[-1]),
            "head": float(head),
            "waterForce": float(self.w @ (WATER * (head + self.depths))),
            "incrementForce": float(self.w.sum() * WATER * head),
            "volume": volume,
            "storageChange": volume - before,
            "gap": gap.tolist(),
            "normal": effective.tolist(),
        }
