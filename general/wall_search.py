"""Frozen-pressure continuation with step rejection and explicit limit events."""

from copy import deepcopy

import numpy as np
from scipy.linalg import eigh
from scipy.sparse import diags, issparse
from scipy.sparse.linalg import ArpackNoConvergence, eigsh

from .flood import weaken
from .mesh import keys, number, require
from .wall_mechanism import interface, persistence


def work_mode(K, *, parts=None):
    # Diagonal congruence preserves inertia and handles mixed beam DOFs.
    scale = np.sqrt(np.maximum(abs(K.diagonal()), 1e-12))
    sparse = issparse(K) and K.shape[0] > 600
    if sparse:
        D = diags(1 / scale)
        S = (D @ ((K + K.T) * 0.5) @ D).tocsr()
        try:
            values, vectors = eigsh(
                S,
                k=1,
                which="SA",
                ncv=80,
                v0=np.random.default_rng(37).normal(size=len(scale)),
                tol=1e-9,
                maxiter=2000,
            )
        except ArpackNoConvergence as exc:
            raise ValueError("Sparse work mode unresolved") from exc
    else:
        if issparse(K):
            K = K.toarray()
        S = (K + K.T) / 2 / scale[:, None] / scale[None, :]
        values, vectors = eigh(S, subset_by_index=[0, 0])
    lam = float(values[0])
    residual = float(np.linalg.norm(S @ vectors[:, 0] - lam * vectors[:, 0]))
    require(residual < 1e-7 and np.isfinite(lam), "Tangent eigenpair residual")
    breakdown = {}
    if parts is not None:
        v = vectors[:, 0] / scale
        contact, plate = (float(v @ (matrix @ v)) for matrix in parts)
        breakdown["modalWork"] = {
            "interface": contact,
            "plate": plate,
            "soil": lam - contact - plate,
        }
    return {
        **breakdown,
        "modeSolver": "sparse" if sparse else "dense",
        "minWork": lam,
        "modeResidual": residual,
    }


def validate(cfg):
    keys(cfg, "maximum step tolerance drift localization")
    if "localization" in cfg:
        number(cfg["localization"], True)
    cap, step, tol, drift = [
        number(cfg[k], True) for k in ("maximum", "step", "tolerance", "drift")
    ]
    require(
        1 < cap <= 30
        and 1e-5 <= tol < step <= cap - 1
        and (cap - 1) / step <= 100
        and drift <= 0.2,
        "Invalid search controls",
    )


def metrics(s, b, factor, origin):
    bottom = slice(0, b.b + 1)
    normal = np.asarray(s["contactNormal"])[bottom]
    shear = np.asarray(s["contactShear"])[bottom]
    load = normal @ b.wt[bottom]
    capacity = load * b.w["friction"] / factor
    # Signed resultant requires all loaded points to slide in the same sense.
    usage = float(abs(shear @ b.wt[bottom]) / capacity) if capacity > 0 else None
    return {
        "crestUx": s["crestUx"],
        "drift": abs(s["crestUx"] - origin) / b.w["width"],
        "yieldingPoints": s["yieldingPoints"],
        "interface": interface(s, b, factor),
        "baseNormal": float(load),
        "frictionUse": usage,
        "maxGap": max(s["contactOpening"][bottom]),
        "residual": s["iterations"][-1],
    }


def event_at(row, cfg):
    if row["baseNormal"] <= 0:
        return "base_detachment"
    if row["frictionUse"] >= 1 - 1e-8:
        return "base_friction_limit"
    if row["minWork"] < -1e-8:
        return "negative_work"
    if row["drift"] >= cfg["drift"]:
        return "drift_limit"
    return None


def trace(system, h, inside, service, cfg):
    validate(cfg)
    current = system
    lo = 1.0
    cap, step, tol = (cfg[k] for k in ("maximum", "step", "tolerance"))
    origin = service["crestUx"]
    initial = {**metrics(service, system.base, 1.0, origin), **system.work}
    initial["event"] = event_at(initial, cfg)
    rows = []
    previous = None
    status = "trial_limit"
    interval = None
    if initial["event"]:
        status = "initial_event"
    while not initial["event"] and lo < cap and len(rows) < 160:
        f = min(lo + step, cap)
        trial = deepcopy(current)
        weaken(trial, system, f)
        row = {"factor": f, "fromFactor": lo, "accepted": False}
        rows.append(row)
        try:
            s = trial.step(h, 1.0, 0.0, f, inside, stability=True)
        except (ValueError, RuntimeError, FloatingPointError) as exc:
            row.update(converged=False, error=str(exc))
            if f - lo <= tol:
                status = "unresolved"
                break
            step = (f - lo) / 2
            continue
        require(np.array_equal(trial.p, system.p), "Pressure changed during reduction")
        row.update(converged=True, **metrics(s, trial.base, f, origin))
        row.update(trial.work)
        event = event_at(row, cfg)
        row["event"] = event
        if event:
            if f - lo <= tol:
                status = event
                interval = [lo, f]
                break
            step = (f - lo) / 2
            continue
        if "localization" in cfg:
            from .localization import snapshot

            row["localization"] = snapshot(current, trial, s, cfg["localization"])
            gamma = np.asarray(row["localization"]["gaussShear"]).T
            row["persistentBand"] = (
                None
                if previous is None
                else persistence(
                    trial.m,
                    previous,
                    gamma,
                    trial.base.w["width"],
                    trial.base.w["depth"],
                    cfg["localization"],
                )
            )
            previous = gamma
        row["accepted"] = True
        current = trial
        lo = f
        if lo == cap:
            status = "no_event"
            break
        # Retain cut-back size after an accepted substep near an event.
    return {
        "status": status,
        "initial": initial,
        "interval": interval,
        "lastAccepted": lo,
        "trials": rows,
        "collapseConfirmed": False,
    }
