"""Contact forces per metre and persistence of incremental plastic shear."""

import numpy as np

from .localization import zones
from .mesh import require


def interface(state, b, factor):
    # Tension-free contact. Reassemble the plate's horizontal free body
    # without the FEM contact or hydraulic transfer operators.
    count = b.b + 1
    normal = np.asarray(state["contactNormal"])
    shear = np.asarray(state["contactShear"])
    pressure = np.asarray(state["contactPressure"])
    slip = np.asarray(state["contactSlip"])
    cap = b.w["friction"] * normal / factor
    require(np.all(normal >= 0) and np.all(abs(shear) <= cap + 1e-7), "Contact bound")
    force = normal - b.initial + pressure
    left, right = np.split((force * b.wt)[count:], 2)
    T = shear[:count] @ b.wt[:count]
    H = state["stemShear"]
    err = T - left.sum() + right.sum() + H
    limit = cap[:count] @ b.wt[:count]
    require(abs(err) < 1e-5 * max(1.0, abs(H), limit), "Horizontal wall balance")
    weights = b.wt[:count]
    loaded = normal[:count] > 0
    saturated = loaded & (abs(shear[:count]) >= cap[:count] - 1e-7)
    return {
        "shear": float(T),
        "capacity": float(limit),
        "absoluteShear": float(abs(shear[:count]) @ weights),
        "leftIncrement": float(left.sum()),
        "rightIncrement": float(right.sum()),
        "horizontalError": float(err),
        "loadedWidth": float(weights[loaded].sum()),
        "limitWidth": float(weights[saturated].sum()),
        "maxLoadedSlip": float(max(abs(slip[:count][loaded]), default=0.0)),
    }


def persistence(mesh, previous, current, width, depth, threshold):
    # Require the same Gauss point in the same cell to activate in both
    # accepted increments. A union could join disconnected transient patches.
    shared = np.minimum(previous, current)
    return [
        zones(mesh, shared, width, depth, k * threshold)["connected"]
        for k in (0.5, 1, 2)
    ]
