"""Q4 incremental engineering plastic shear and edge-connected zones."""

from collections import defaultdict

import numpy as np


def shear(ep):
    # Maximum in-plane engineering shear, invariant to in-plane rotation.
    return np.hypot(ep[..., 0] - ep[..., 1], ep[..., 3])


def zones(m, values, width, depth, threshold):
    selected = np.flatnonzero(values.max(axis=0) >= threshold)
    edges = {}
    adj = defaultdict(set)
    for i in selected.tolist():
        cell = m.e[i]
        for a, b in zip(cell, np.roll(cell, 1), strict=True):
            edge = tuple(sorted((a, b)))
            if edge in edges:
                j = edges[edge]
                adj[i].add(j)
                adj[j].add(i)
            edges[edge] = i
    pending = set(selected.tolist())
    groups = []
    while pending:
        start = min(pending)
        pending.remove(start)
        stack = [start]
        ids = []
        while stack:
            i = stack.pop()
            ids.append(i)
            for j in adj[i]:
                if j in pending:
                    pending.remove(j)
                    stack.append(j)
        xy = m.X[ids]
        x, y = xy[:, :, 0], xy[:, :, 1]
        base = np.any(((y == -depth) & (x >= 0) & (x <= width)).sum(axis=1) >= 2)
        surface = np.any((y == 0).sum(axis=1) >= 2)
        groups.append(
            {
                "cells": sorted(ids),
                "baseEdge": bool(base),
                "surfaceEdge": bool(surface),
                "area": float(np.sum(np.ptp(x, axis=1) * np.ptp(y, axis=1))),
                "bounds": [
                    float(x.min()),
                    float(y.min()),
                    float(x.max()),
                    float(y.max()),
                ],
            }
        )
    return {
        "threshold": threshold,
        "components": sorted(groups, key=lambda g: -g["area"]),
        "connected": any(g["baseEdge"] and g["surfaceEdge"] for g in groups),
    }


def snapshot(previous, trial, state, threshold):
    b = trial.base
    dp = trial.soil.ep - previous.soil.ep
    gamma = shear(dp)
    width, depth = b.w["width"], b.w["depth"]
    masks = [zones(trial.m, gamma, width, depth, k * threshold) for k in (0.5, 1, 2)]
    plate = trial.u[trial.m.width :].reshape(-1, 3)
    old = previous.u[trial.m.width :].reshape(-1, 3)
    dx, dy = (plate - old)[:, :2].mean(axis=0)
    rot = ((plate[-1, 1] - old[-1, 1]) - (plate[0, 1] - old[0, 1])) / width
    movement = [abs(dx), abs(dy), abs(rot) * width]
    mode = ("translation", "settlement" if dy < 0 else "uplift", "rotation")[
        np.argmax(movement)
    ]
    return {
        "deltaPlastic": dp.transpose(1, 0, 2).tolist(),
        "gaussShear": gamma.T.tolist(),
        "maxShear": gamma.max(axis=0).tolist(),
        "zones": masks,
        "movement": mode if max(movement) > 1e-10 else "stationary",
        "baseDx": float(dx),
        "baseDy": float(dy),
        "rotation": float(rot),
        "displacement": state["displacement"],
        "opening": state["contactOpening"],
        "pressure": state["excessPressure"],
    }
