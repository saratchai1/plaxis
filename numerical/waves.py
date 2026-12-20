"""Transient 1-D shear and plane strain wave propagation."""

import json

import numpy as np
from core import capture, check, line, model
from scipy.linalg import eigh
from scipy.sparse import diags
from scipy.sparse.linalg import splu


def shear_column(layers, level):
    dz = []
    rho = []
    G = []
    for length, vs, density in layers:
        n = int(np.ceil(length * level * 2))
        dz.extend([length / n] * n)
        rho.extend([density] * n)
        G.extend([density * vs**2] * n)
    return line(np.r_[0.0, np.cumsum(dz)], G, np.array(rho))


def newmark(K, M, C, vector, signal, dt, trace):
    B = K * (dt**2 / 4) + C * (dt / 2) + M
    lu = splu(B.tocsc())
    u = np.zeros(K.shape[0])
    v = u.copy()
    a = splu(M.tocsc()).solve(vector * signal[0])
    history = [a[0]]
    residual = 0
    for i, s in enumerate(signal[1:]):
        u += dt * v + dt * dt * 0.25 * a
        v += dt * 0.5 * a
        rhs = vector * s - K @ u - C @ v
        a = lu.solve(rhs)
        u += dt**2 * 0.25 * a
        v += dt * 0.5 * a
        history.append(a[0])
        residual = max(residual, check(B @ a - rhs, rhs))
    trace.setdefault("loads", []).append(
        dict(dt=dt, steps=len(history) - 1, relativeResidual=residual)
    )
    trace["relativeResidual"] = max(trace.get("relativeResidual", 0.0), residual)
    return np.asarray(history)


def analyse(task, level, trace, data, *, time_level=None):
    if task == "rayleigh-wave-velocity":
        from elastic import rayleigh

        return rayleigh(level, trace)
    if task == "gvda-site-response":
        layers = [
            (d["thickness_m"], d["vs"], d["unit_weight_kn_m3"] / 9.81)
            for d in json.loads((data / "profile.json").read_text())["layers"]
        ]
    elif task == "column-natural-frequencies":
        layers = [(30, 250, 1.9)]
    elif task == "layered-column-frequency":
        layers = [(10, 150, 1.8), (20, 400, 2)]
    elif task.endswith("-amplification"):
        layers = [(20, 200, 2)]
    else:
        return
    K, M = shear_column(layers, level)
    n = K.shape[0] - 1
    model(
        trace,
        n,
        "Linear shear column, consistent mass, rigid base eigenpairs.",
        dofs=n + 1,
    )
    rigid = task != "elastic-bedrock-amplification"
    forcing = -(M @ np.ones(n + 1))[:-1]
    if rigid:
        K, M = K[:-1, :-1], M[:-1, :-1]
    if "frequenc" in task:
        w, v = eigh(
            K.toarray(),
            M.toarray(),
            subset_by_index=[0, 2 if task.startswith("column") else 0],
        )
        trace["relativeResidual"] = check(K @ v - (M @ v) * w, (M @ v) * w)
        capture("modes", v)
        return np.sqrt(w) / (2 * np.pi)
    method = "Linear shear column, consistent mass, average acceleration Newmark. "
    if task == "gvda-site-response":
        a, b = 2 * np.pi * np.array([1.64, 8.2])
        C = 0.04 / (a + b) * (a * b * M + K)
        peaks = []
        trace["formulation"] = (
            method
            + "Prescribed recorded within motion. 2% Rayleigh at 1.64 and 8.2 Hz. Peak absolute surface acceleration (g)."
        )
        for comp in "EN":
            raw = np.loadtxt(data / f"gvda2016_d050m_{comp}_22-47s.txt")
            sub = 2 * (time_level or level)
            motion = np.interp(
                np.arange((len(raw) - 1) * sub + 1) / sub, np.arange(len(raw)), raw
            )
            accel = newmark(K, M, C, forcing, motion, 0.005 / sub, trace) + motion
            peaks.append(np.abs(accel).max())
            capture(f"gvda_{comp}", accel)
        return peaks
    trace["formulation"] = (
        method
        + "Harmonic input. Project absolute surface acceleration onto last four cycles. "
    )
    if rigid:
        C = 0.010610 * K
        trace["formulation"] += "Rigid base relative coordinates and stiffness damping."
    else:
        forcing = np.r_[np.zeros(n), 2500.0]
        C = diags(forcing, format="csc")
        trace["formulation"] += "Lysmer base with outcrop velocity forcing."
    ratios = []
    for f in [1, 2.5, 4] if rigid else [1.25, 2.5]:
        N = 100 * (time_level or level)
        dt = 1 / (f * N)
        phase = np.arange(22 * N + 1) * (2 * np.pi / N)
        signal = np.sin(phase) if rigid else np.sin(phase) / (2 * np.pi * f)
        response = newmark(K, M, C, forcing, signal, dt, trace)
        if rigid:
            response += signal
        capture(f"surface_acceleration_{f}", response)
        ratios.append(
            abs(np.mean(response[-4 * N :] * np.exp(1j * phase[-4 * N :]))) * 2
        )
    return ratios
