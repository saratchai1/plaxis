"""Independent steady energy check for the transient day-211 pressure loads."""

import numpy as np
from scipy.sparse.linalg import spsolve

from crossv6.wall54 import setup
from crossv6.wall55 import channel
from general.flood import WATER
from general.mesh import quadrature


def steady(level, T, head=1.4):
    _, s = setup(level, 3, 1.0, 0.0)
    ids, ds = channel(s, T)
    H = s.s.H
    m = s.m
    p = np.zeros(m.n)
    p[s.base.top] = head * WATER
    free = np.ones(m.n, bool)
    free[s.base.top + s.base.left] = False
    p[free] = spsolve(H[free][:, free], -(H @ p)[free])
    reaction = H @ p
    inlet = float(reaction[s.base.top].sum())
    outlet = -float(reaction[s.base.left].sum())
    # Separately integrate dissipation at each station, independent of H assembly.
    soil = 0.0
    for pt in quadrature(2):
        _, D, _, w = m.station(pt)
        grad = np.einsum("eni,en->ei", D, p[m.e])
        soil += float(w @ (s.s.k * grad**2).sum(axis=1))
    surface = float(T / WATER * (np.diff(p[ids]) ** 2 / ds).sum())
    error = abs((soil + surface) / (head * WATER * inlet) - 1.0)
    if not (
        0 < inlet
        and abs(inlet - outlet) < inlet * 1e-7
        and error < 1e-7
        and np.max(abs(reaction[free])) < inlet * 1e-7
    ):
        raise ValueError("Steady balance failed")
    return {
        "inlet": inlet,
        "outlet": outlet,
        "energyError": error,
        "channelFraction": surface / (soil + surface),
        "uplift": float(-np.sum((s.base.U.T @ p)[m.width + 1 :: 3])),
        "toe": p[s.base.nodes[0]],
        "heel": p[s.base.nodes[s.base.b]],
    }
