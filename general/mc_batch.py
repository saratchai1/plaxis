"""Batched perfect-plastic return on unambiguous active sets only."""

from functools import lru_cache
from itertools import combinations

import numpy as np

from mechanics.point import elastic, planes, strain_tensor
from mechanics.soil import History

IDX = np.array([[0, 3, 5], [3, 1, 4], [5, 4, 2]])
I, J = [0, 1, 2, 0, 1, 0], [0, 1, 2, 1, 2, 2]


@lru_cache(maxsize=16)
def maps(K, G, sf, sp):
    N = np.vstack([planes(sf), -np.eye(3)])
    P = np.vstack([planes(sp), -np.eye(3)])
    D = 2 * G * np.eye(3) + (K - 2 * G / 3)
    ops = []
    for size in (1, 2, 3):
        for active in combinations(range(9), size):
            A = N[list(active)]
            B = P[list(active)]
            H = D @ B.T
            M = A @ H
            if np.linalg.cond(M) > 1.0e12:
                continue
            ops.append((list(active), H, M, np.eye(3) - H @ np.linalg.solve(M, A)))
    E = np.stack([elastic(K, G, strain_tensor(v)) for v in np.eye(6)])
    return N, ops, E


def update(soil, k, indices, de, stress, tangent, histories, plastic, errors):
    law = soil.laws[0]
    ids = indices[soil.m.m[indices] == 0]
    if (
        len(ids) < 8
        or law.hs
        or getattr(law, "soft", False)
        or law.tension is None
        or soil.substeps[0] != 1
    ):
        return indices
    G = law.E / (2 * (1 + law.nu))
    K = law.E / (3 * (1 - 2 * law.nu))
    N, ops, E = maps(K, G, law.sf, law.sp)
    limit = np.r_[np.full(6, law.limit), np.full(3, law.tension)]
    old = -soil.sigma[k, ids]
    trial = old[:, IDX] + np.einsum("ij,jkl->ikl", de[ids], E)
    eig, V = np.linalg.eigh(trial)
    scale = np.maximum(np.max(abs(eig), axis=1), max(1.0, law.limit))
    F = eig @ N.T - limit
    todo = np.flatnonzero(F.max(axis=1) > 1e-10 * scale)
    used = np.zeros(soil.m.ne, bool)
    for active, H, M, A in ops:
        if not len(todo):
            break
        gamma = np.linalg.solve(M, F[todo][:, active].T).T
        sn = eig[todo] - gamma @ H.T
        rem = sn @ N.T - limit
        err = np.maximum(rem.max(axis=1), abs(rem[:, active]).max(axis=1)) / scale[todo]
        ok = (gamma.min(axis=1) >= -1e-13) & (err <= 1e-9)
        if not ok.any():
            continue
        ix = todo[ok]
        todo = todo[~ok]
        chosen = ids[ix]
        axes = V[ix]
        e = sn[ok]
        axesT = axes.transpose(0, 2, 1)
        new = ((axes * e[:, None, :]) @ axesT)[:, I, J]
        stress[chosen] = -new
        ds = new - old[ix]
        ep = de[chosen] - ds * np.array([0.5, 0.5, 0.5, 1.0, 1.0, 1.0]) / G
        ep[:, :3] += ds[:, :3].sum(axis=1)[:, None] * (1 / (6 * G) - 1 / (9 * K))
        plastic[k, chosen] -= ep
        errors[k, chosen] = err[ok]
        histories[k, chosen] = [
            History(h.gamma + float(v), 0.0)
            for h, v in zip(soil.hist[k, chosen], gamma[ok].sum(axis=1), strict=True)
        ]
        used[chosen] = True
        if tangent is None:
            continue
        t = axesT[:, None] @ E @ axes[:, None]
        v = np.zeros_like(t)
        v[:, :, range(3), range(3)] = t.diagonal(axis1=2, axis2=3) @ A.T
        for i, j in combinations(range(3), 2):
            gap = eig[ix, j] - eig[ix, i]
            slope = np.divide(
                e[:, j] - e[:, i],
                gap,
                out=np.full(len(ix), A[j, j] - A[j, i]),
                where=gap > 1.0e-11 * scale[ix],
            )
            v[:, :, i, j] = v[:, :, j, i] = t[:, :, i, j] * slope[:, None]
        C = axes[:, None] @ v @ axesT[:, None]
        tangent[chosen] = C[:, :, I, J].transpose(0, 2, 1)
    return indices[~used[indices]]
