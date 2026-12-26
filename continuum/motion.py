"""Linear vertically propagating SH waves in horizontal layers."""

from datetime import datetime, timezone
import hashlib
import json
import numpy as np
from scipy.sparse import diags
from scipy.sparse.linalg import splu

from general.mesh import keys, number, array, require
from . import assemble


def count(n, limit, minimum=1):
    require(type(n) is int and minimum <= n <= limit, "Invalid count")
    return n


def system(model):
    layers = model["layers"]
    require(type(layers) is list and 0 < len(layers) <= 200, "Layer count")
    edges = [0.0]
    weights = []
    stiffness = []
    for layer in layers:
        keys(layer, "length cells rho Vs")
        L = number(layer["length"], True)
        n = count(layer["cells"], 2001 - len(edges))
        rho = number(layer["rho"], True)
        speed = number(layer["Vs"], True)
        edges.extend(np.linspace(edges[-1], edges[-1] + L, n + 1)[1:].tolist())
        weights.extend([rho * L / (6 * n)] * n)
        stiffness.extend([rho * speed**2 * n / L] * n)
    require(np.min(np.diff(edges)) > 0, "Invalid nodal spacings")
    k = np.asarray(stiffness)
    w = np.asarray(weights)
    K = assemble(k, -k)
    M = assemble(2 * w, w)
    alpha, beta = array(model.get("damping", [0, 0]), (2,))
    require(min(alpha, beta) >= 0, "Negative damping")
    C = alpha * M + beta * K
    base = model["base"]
    require(base["kind"] in ("rigid", "compliant"), "Unknown base")
    if base["kind"] == "rigid":
        keys(base, "kind")
        # Include constrained row coupling in the equivalent inertial load.
        f = -(M @ np.ones(len(edges)))[:-1]
        K, M, C = [matrix[:-1, :-1] for matrix in (K, M, C)]
    else:
        keys(base, "kind rho Vs")
        f = np.zeros(len(edges))
        f[-1] = number(base["rho"], True) * number(base["Vs"], True)
        C = C + diags(f)
    return edges, K, M, C, f


def excitation(motion, rigid, budget):
    if "frequency" in motion:
        keys(motion, "frequency accelerationAmplitude cycles samplesPerCycle window")
        hz = number(motion["frequency"], True)
        cycles = count(motion["cycles"], 500, 2)
        window = count(motion["window"], cycles // 2)
        N = count(motion["samplesPerCycle"], 4000, 12)
        require(N * cycles + 1 <= budget, "History budget")
        amp = number(motion["accelerationAmplitude"], True)
        phase = np.arange(N * cycles + 1) * (2 * np.pi / N)
        values = amp * np.sin(phase)
        if not rigid:
            values /= 2 * np.pi * hz
        return (
            values,
            1 / (N * hz),
            window * N,
            np.exp(-1j * phase[-window * N :]) / amp,
        )
    label = "acceleration" if rigid else "outcropVelocity"
    keys(motion, "dt substeps " + label)
    raw = motion[label]
    require(type(raw) is list and 2 <= len(raw) <= 100000, "Input history length")
    sub = count(motion.get("substeps", 1), 32)
    total = sub * (len(raw) - 1) + 1
    require(total <= budget, "History budget")
    values = np.interp(
        np.arange(total) / sub, np.arange(len(raw)), array(raw, (len(raw),))
    )
    return values, number(motion["dt"], True) / sub, 0, None


def newmark(K, M, C, f, signal, dt):
    B = (M + C * (dt / 2) + K * (dt**2 / 4)).tocsc()
    factor = splu(B)
    u = np.zeros_like(f)
    v = np.zeros_like(f)
    a = splu(M.tocsc()).solve(f * signal[0])
    trace = np.empty_like(signal)
    trace[0] = a[0]
    scale = max(1e-20, np.max(abs(signal)) * np.max(abs(f)))
    peak = float(np.max(abs(M @ a - f * signal[0])) / scale)
    for j, value in enumerate(signal[1:], 1):
        u += dt * v + (dt**2 / 4) * a
        v += (dt / 2) * a
        rhs = f * value - K @ u - C @ v
        a = factor.solve(rhs)
        u += (dt**2 / 4) * a
        v += (dt / 2) * a
        err = float(np.max(abs(B @ a - rhs)) / max(scale, np.max(abs(rhs))))
        require(np.isfinite(err), "Nonfinite dynamic residual")
        peak = max(peak, err)
        trace[j] = a[0]
    require(peak <= 1e-8 and np.isfinite(trace).all(), "Dynamic residual exceeded")
    return trace, peak


def solve(model):
    keys(model, "units analysis layers damping base motions")
    require(
        model["units"] == "SI" and model["analysis"] == "shear_motion",
        "Expected SI shear motion",
    )
    motions = model["motions"]
    require(type(motions) is list and 1 <= len(motions) <= 20, "Motion count")
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        edges, K, M, C, f = system(model)
        rigid = model["base"]["kind"] == "rigid"
        states = []
        budget = min(200000, 20000000 // len(edges))
        for motion in motions:
            signal, dt, window, projection = excitation(motion, rigid, budget)
            budget -= len(signal)
            trace, residual = newmark(K, M, C, f, signal, dt)
            if rigid:
                trace += signal
            absolute = abs(trace)
            pga = float(np.max(absolute))
            state = dict(
                dt=dt,
                steps=len(trace) - 1,
                relativeResidual=residual,
                peakTime=float(dt * np.argmax(absolute)),
                peakAcceleration=pga,
                peakAccelerationG=pga / 9.80665,
                surfaceAcceleration=trace.tolist(),
            )
            if window:
                last = 2 * np.mean(trace[-window:] * projection)
                prev = 2 * np.mean(trace[-2 * window : -window] * projection)
                drift = float(abs(last - prev) / max(1e-12, abs(last)))
                require(
                    drift <= 0.01, f"Unsettled harmonic response, window drift {drift}"
                )
                state.update(
                    amplification=float(abs(last)),
                    windowDrift=drift,
                    frequency=motion["frequency"],
                )
            states.append(state)
    raw = json.dumps(
        model, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()
    return dict(
        model=json.loads(raw),
        sha256=hashlib.sha256(raw).hexdigest(),
        engine="GeoFlow SI 7.0.0-rc.1",
        calculatedAt=datetime.now(timezone.utc).isoformat(),
        mesh=dict(nodes=edges, elements=[[i, i + 1] for i in range(len(edges) - 1)]),
        converged=True,
        relativeResidual=max(s["relativeResidual"] for s in states),
        states=states,
    )
