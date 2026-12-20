"""Steady groundwater finite element analyses."""

import numpy as np
from core import assemble, check, line, model, solve
from elastic import tensor_grid


def analyse(task, level, trace, *, extent=None):
    if task == "dam-free-surface-seepage":
        n = 40 * level
        x = np.linspace(0, 10, n + 1)
        head = np.linspace(8, 2, n + 1)
        model(
            trace,
            n,
            "Depth-integrated unconfined P1 Darcy flow. Picard transmissivity iteration, reservoir heads, zero recharge. Dupuit approximation neglects vertical flow and does not resolve the exit face height.",
        )
        for i in range(80):
            K, _ = line(x, 1.0e-6 * (head[:-1] + head[1:]) / 2)
            updated = solve(K, np.zeros(n + 1), trace, [0, n], [8, 2])
            if abs(updated - head).max() < 1.0e-10:
                break
            head = updated
        else:
            raise ArithmeticError("Transmissivity iteration failed")
        q = K @ updated
        trace.update(iterations=i + 1, relativeMassError=check(q[0] + q[-1], q[0]))
        return [q[0]]
    if task == "sheet-pile-seepage":
        n = 40 * level
        # Half domain downstream, symmetry gives the missing head below the tip.
        x = np.r_[
            np.linspace(0, 2, n + 1) ** 2,
            np.geomspace(4, extent or 40 * level, n + 1)[1:],
        ]
        z = np.r_[
            6 - 6 * np.linspace(1, 0, n + 1) ** 2,
            6 + 4 * np.linspace(0, 1, n + 1)[1:] ** 2,
        ]
        B = tensor_grid([x, z])
        K = 1.0e-5 * (B(0, 0) + B(1, 1))
        boundary = np.zeros((len(x), len(z)), bool)
        boundary[:, 0] = True
        boundary[0, n:] = True
        heads = np.zeros_like(boundary, float)
        heads[0, n:] = 2
        model(
            trace,
            4 * n * n,
            "Q4 half-domain head, zero downstream and 2 m on symmetry below the impermeable pile tip. Refined tip mesh. Sum exit reactions.",
            width=x[-1],
        )
        u = solve(
            K, np.zeros(K.shape[0]), trace, np.flatnonzero(boundary), heads[boundary]
        )
        q = (K @ u).reshape(boundary.shape)
        out = -q[:, 0].sum()
        trace.update(relativeMassError=check(q[0, n:].sum() - out, out))
        return [out]
    if task == "tunnel-inflow":
        n = 40 * level
        W = extent or 200 * level
        # Right semicircle expanded onto the top and distant side and base.
        theta = np.unique(
            np.r_[np.linspace(-np.pi / 2, np.pi / 2, 3 * n + 1), np.arctan2(20, W)]
        )
        rmax = np.minimum(
            W / np.maximum(1e-12, np.cos(theta)),
            np.where(theta > 0, 20, W) / np.maximum(abs(np.sin(theta)), 1.0e-10),
        )
        r = np.geomspace(np.full_like(theta, 3), rmax, n + 1)
        xy = np.column_stack([(r * np.cos(theta)).ravel(), (r * np.sin(theta)).ravel()])
        idx = np.arange(r.size).reshape(r.shape)
        a, b, c, d = idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]
        conn = np.r_[np.stack([a, b, c], -1), np.stack([a, c, d], -1)].reshape(-1, 3)
        grad = np.roll(xy[conn], -1, axis=1) - np.roll(xy[conn], 1, axis=1)
        twice = np.linalg.det(grad[:, :2, :])
        if twice.min() <= 0:
            raise ValueError("Inverted triangle")
        K = assemble(conn, 0.5e-6 * (grad @ grad.swapaxes(1, 2)) / twice[:, None, None])
        top = np.flatnonzero(np.isclose(xy[:, 1], 20))
        wall = idx[0]
        model(
            trace,
            len(conn),
            "Plane P1 seepage, right half symmetric. Tunnel head zero, water table 20 m above axis. Distant sides and base no flux. Integrated reaction on lining.",
            extent=W,
        )
        u = solve(
            K,
            np.zeros(len(xy)),
            trace,
            np.r_[wall, top],
            np.r_[np.zeros(len(wall)), np.full(len(top), 20)],
        )
        q = K @ u
        flow = -q[wall].sum()
        trace.update(relativeMassError=check(q[top].sum() - flow, flow))
        return [2 * flow]
