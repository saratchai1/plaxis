"""One-dimensional linear structural elements with staged unilateral springs."""

import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import spsolve, MatrixRankWarning
import warnings
from .checks import fields, number, integer


def member(m):
    fields(m, "units analysis kind length segments E A I soil tip fixedTip gap stages")
    kind = m.get("kind")
    beam = kind in ("plate", "beam")
    if not beam and kind not in ("pile", "anchor", "strut", "geogrid", "interface"):
        raise ValueError("Unknown member kind")
    if not beam and "I" in m:
        raise ValueError("Axial member has no bending stiffness")
    E = number(m, "E", lo=1e-6)
    A = number(m, "A", lo=1e-12)
    L = number(m, "length", lo=1e-6)
    n = integer(m, "segments", 20, 1, 2000)
    if n * len(m["stages"]) > 100000:
        raise ValueError("Exceeded member budget")
    tip = number(m, "tip", 0, 0)
    fixed = m.get("fixedTip", False)
    if type(fixed) is not bool or (fixed and tip):
        raise ValueError("Choose fixedTip or tip spring")
    k = number(m, "soil", 0, 0)
    unilateral = "gap" in m or kind == "interface"
    gap = number(m, "gap", 0, 0)
    if unilateral and k <= 0:
        raise ValueError("Contact requires positive foundation stiffness")
    h = L / n
    z = np.linspace(0, L, n + 1)
    stride = 2 if beam else 1
    if beam:
        e = (
            E
            * number(m, "I", lo=1e-18)
            / h**3
            * np.array(
                [
                    [12, 6 * h, -12, 6 * h],
                    [6 * h, 4 * h * h, -6 * h, 2 * h * h],
                    [-12, -6 * h, 12, -6 * h],
                    [6 * h, 2 * h * h, -6 * h, 4 * h * h],
                ]
            )
        )
        unit = h / 2 * np.array([1, h / 6, 1, -h / 6])
    else:
        e = E * A / h * np.array([[1, -1], [-1, 1]])
        unit = np.array([h / 2, h / 2])
    dof = stride * (n + 1)
    free = dof - stride if fixed else dof
    edof = stride * np.arange(n)[:, None] + np.arange(2 * stride)
    r, c = np.broadcast_arrays(edof[:, :, None], edof[:, None, :])
    K = coo_matrix(
        (np.broadcast_to(e, r.shape).ravel(), (r.ravel(), c.ravel())), shape=(dof, dof)
    ).tocsc()
    u = np.zeros(dof)
    supports = []
    history = []
    for idx, stage in enumerate(m["stages"], 1):
        fields(stage, "force forceDepth load excavation supports")
        force = number(stage, "force", 0)
        load = number(stage, "load", 0)
        cut = number(stage, "excavation", 0, 0, L)
        f = np.zeros(dof)
        np.add.at(f, edof.ravel(), np.tile(unit * load, n))
        point = number(stage, "forceDepth", 0, 0, L) / h
        if abs(point - round(point)) > 1e-8:
            raise ValueError("Point force must be applied at a node")
        f[round(point) * stride] += force
        springs = stage.get("supports", [])
        if not isinstance(springs, list) or len(springs) + len(supports) > 100:
            raise ValueError("Invalid supports (max 100)")
        for item in springs:
            fields(item, "depth stiffness kind")
            x = number(item, "depth", lo=0, hi=L) / h
            j = min(n - 1, int(x))
            t = x - j
            shape = (
                np.array(
                    [
                        1 - 3 * t * t + 2 * t**3,
                        h * t * (1 - t) ** 2,
                        3 * t * t - 2 * t**3,
                        -h * t * t * (1 - t),
                    ]
                )
                if beam
                else np.array([1 - t, t])
            )
            if item.get("kind") not in ("anchor", "strut", "spring"):
                raise ValueError("Unknown support")
            supports.append(
                (
                    j,
                    shape,
                    number(item, "stiffness", lo=1e-9),
                    shape @ u[edof[j]],
                    item["kind"],
                    x * h,
                )
            )
        # Integrate each nodal tributary region remaining below the cut.
        ks = k * np.maximum(0, np.minimum(z + h / 2, L) - np.maximum(z - h / 2, cut))

        def balance(v):
            x = v[::stride]
            delta = x - gap
            tangent = ks * (delta >= 0) if unilateral else ks.copy()
            resistance = tangent * delta
            tangent[-1] += tip
            resistance[-1] += tip * x[-1]
            reactions = []
            stiff_rows = []
            stiff_cols = []
            values = []
            locations = []
            bearing = np.zeros_like(v)
            bearing[::stride] = resistance
            for j, shape, stiff, ref, typ, depth in supports:
                nodes = edof[j]
                extension = shape @ v[nodes] - ref
                # Anchors extend and struts shorten for positive wall motion.
                kk = stiff if typ == "spring" or extension >= 0 else 0
                bearing[nodes] += shape * (kk * extension)
                if kk:
                    locations.append(depth)
                    stiff_rows.extend(r[j].ravel())
                    stiff_cols.extend(c[j].ravel())
                    values.extend((kk * np.outer(shape, shape)).ravel())
                reactions.append(float(kk * extension))
            extra = coo_matrix(
                (values, (stiff_rows, stiff_cols)), shape=K.shape
            ).tocsc()
            g = K @ v - f + bearing
            return g, tangent, bearing, reactions, extra, locations

        scale = max(1, np.linalg.norm(f, np.inf))
        for it in range(40):
            g, tangent, resistance, reactions, extra, locations = balance(u)
            err = np.linalg.norm(g[:free], np.inf) / scale
            diag = np.zeros(dof)
            diag[::stride] = tangent
            # Start closure search from a full foundation for separated contact.
            if unilateral and it == 0:
                diag[::stride] += ks * ((u[::stride] - gap) < 0)
            J = K + extra + diags(diag, format="csc")
            if (
                not fixed
                and len(set(locations + z[diag[::stride] > 0].tolist())) < stride
            ):
                raise ValueError(f"Stage {idx} unstable member or open contact")
            with warnings.catch_warnings():
                warnings.simplefilter("error", MatrixRankWarning)
                try:
                    correction = spsolve(J[:free, :free], -g[:free])
                except MatrixRankWarning as exc:
                    raise ValueError(f"Stage {idx} singular member") from exc
            if not np.isfinite(correction).all():
                raise ValueError("Nonfinite member solution")
            if err < 1e-7 and (it or not unilateral):
                break
            u[:free] += correction
        else:
            raise ValueError(
                f"Stage {idx} failed mechanical equilibrium, relative residual {err}"
            )
        internal = u[edof] @ e.T - load * unit
        for (j, shape, _, _, _, _), reaction in zip(supports, reactions):
            if np.count_nonzero(shape) > 1:
                internal[j] += reaction * shape

        def ends(a, b):
            return np.r_[a[0], (a[1:] + b[:-1]) / 2, b[-1]].tolist()

        result = dict(
            stage=idx,
            displacement=u[::stride].tolist(),
            supportForce=reactions,
            iterations=it + 1,
            residual=float(err),
        )
        if fixed:
            resistance[free:] -= g[free:]
        result["reaction"] = (-resistance[::stride]).tolist()
        imbalance = float(sum(result["reaction"]) + force + load * L)
        if abs(imbalance) > 1.0e-6 * max(1, abs(force) + abs(load) * L):
            raise ValueError(f"Stage {idx} failed global force balance")
        result["imbalance"] = imbalance
        result["tipForce"] = float(tip * u[-stride])
        if beam:
            moment_imbalance = float(
                -resistance[::2] @ z
                - resistance[1::2].sum()
                + load * L**2 / 2
                + force * point * h
            )
            if abs(moment_imbalance) > 1e-6 * max(1, L * (abs(force) + abs(load) * L)):
                raise ValueError(f"Stage {idx} failed global moment balance")
            result.update(
                momentImbalance=moment_imbalance,
                reactionMoment=(-resistance[1::2]).tolist(),
                rotation=u[1::stride].tolist(),
                moment=ends(-internal[:, 1], internal[:, 3]),
                shear=ends(internal[:, 0], -internal[:, 2]),
            )
            result["peakMoment"] = float(max(abs(np.array(result["moment"]))))
        else:
            axial = ends(-internal[:, 0], internal[:, 1])
            if (
                kind in ("anchor", "geogrid")
                and np.min(np.c_[-internal[:, 0], internal[:, 1]]) < -1e-7 * scale
            ) or (
                kind == "strut"
                and np.max(np.c_[-internal[:, 0], internal[:, 1]]) > 1e-7 * scale
            ):
                raise ValueError("Slack or unsupported axial load direction")
            result["axial"] = axial
        history.append(result)
    return dict(
        depth=z.tolist(),
        history=history,
        formulation="Euler-Bernoulli strip" if beam else "axial bar",
        kind=kind,
    )
