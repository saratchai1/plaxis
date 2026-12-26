"""SI finite element model API."""

from importlib import import_module
import hashlib
from datetime import datetime, timezone
import json
import numpy as np
from scipy.sparse import bmat
from .mesh import Mesh, require, array, number, keys
from .system import System, Reduced, residual


# Only analysis families belong in the registry. No user-controlled import paths.
MODULES = {
    "wall_adaptive":"general.adaptive",
    "cu_path":"general.cu",
    "flood_wall":"general.flood",
    "site":"general.site",
    "site_study":"general.study",
    "contact":"general.contact",
    "cavity":"continuum.cavity", "radial_consolidation":"mechanics.radial",
    "shear_motion":"continuum.motion", "layer":"continuum.layers",
    "limit":"mechanics.limit", "groundwater":"continuum.seepage",
    "rayleigh":"continuum.stability", "slope":"continuum.stability",
    "excavation":"mechanics.earthworks","vacuum_column":"mechanics.earthworks",
    "fill":"mechanics.fill", "line":"continuum",
    **dict.fromkeys(("member","material_point","soft_column","unsaturated_flow"),"mechanics")
}

def solve(model):
    """Execute a public model. No benchmark name or path accepted."""
    with np.errstate(divide="raise", invalid="raise", over="raise"):
        require(model["units"] == "SI", "Use SI m N kg s Pa")
        a = model["analysis"]
        if a == "soil_consolidation":
            from .poro import run

            mesh, states = run(model)
            return dict(result(model, mesh, states), designApproval=False)
        if a in MODULES:
            return import_module(MODULES[a]).solve(model)
        if a in ("plasticity", "strength_reduction", "mohr_coulomb", "hardening_soil", "soft_soil"):
            from .nonlinear import run

            mesh, states = run(model)
            output = result(model, mesh, states)
            if a in ("mohr_coulomb", "hardening_soil", "soft_soil"):
                output["designApproval"] = False
            return output
        keys(
            model,
            "units analysis mode geometry materials constraints loads observations stages initial damping"
            + (" ties" if a == "elastic" else ""),
        )
        require(
            a in ("elastic", "consolidation", "dynamic", "seepage"),
            "Unsupported analysis",
        )
        require(
            not (a == "consolidation" and model["mode"] == "plane_stress"),
            "Plane stress coupling unavailable",
        )
        require(
            isinstance(model["materials"], list)
            and 0 < len(model["materials"]) <= 1000,
            "Material count",
        )
        m = Mesh(model["geometry"], model["mode"], len(model["materials"]))
        observations = model.get("observations", [])
        require(len(observations) <= 500, "Too many observations")
        points = [(pt, *m.locate(pt)) for pt in observations]
        stages = model.get("stages", [{}])
        require(type(stages) is list and 0 < len(stages) <= 100, "Stage count")
        initial = model.get("initial", {})
        keys(initial, "pressure" if a in ("seepage", "consolidation") else "")
        p0 = initial.get("pressure", 0)
        p = array(p0, (m.n,)) if isinstance(p0, list) else np.full(m.n, number(p0))
        u = np.zeros(m.width)
        v = np.zeros(m.width)
        acc = np.zeros(m.width)
        if "damping" in model:
            require(a == "dynamic", "Damping requires dynamics")
        t = 0.0
        states = []
        system = None
        previous_fixed = None
        for index, stage in enumerate(stages):
            keys(
                stage,
                "duration steps loads constraints "
                + ("inactive" if a == "elastic" else ""),
            )
            steps = stage.get("steps", 1)
            require(
                type(steps) is int
                and 0 < steps <= 2000
                and (len(states) + steps) * max(m.n, m.ne, len(points)) <= 300000,
                "Invalid or excessive step count",
            )
            dt = number(stage.get("duration", 0)) / steps
            require(dt >= 0 and (dt > 0 or steps == 1), "Invalid duration")
            if a in ("consolidation", "dynamic"):
                require(dt > 0, "Positive duration required")
            if a == "elastic":
                require(steps == 1, "Static steps must equal one")
            if system is None or a == "elastic":
                system = System(m, model, stage.get("inactive", []))
            s = system
            fixed = s.supports(stage.get("constraints", model.get("constraints", [])))
            f, q = s.loads(stage.get("loads", model.get("loads", [])))
            if a == "elastic":
                A = s.K
            elif a == "dynamic":
                damping = array(model.get("damping", [0, 0]), (2,))
                require(
                    np.min(damping) >= 0
                    and all(value == 0 for value in fixed.values()),
                    "Require fixed dynamic supports and nonnegative damping",
                )
                C = s.M * damping[0] + s.K * damping[1]
                A = s.M + C * (dt / 2) + s.K * (dt**2 / 4)
            elif a == "seepage":
                if dt > 0:
                    require(
                        s.S.diagonal().min() > 0, "Transient seepage requires storage"
                    )
                A = s.H if dt == 0 else s.S + dt * s.H
            else:
                A = bmat([[s.K, -s.Q.T], [s.Q, s.S + dt * s.H]], format="csr")
            if "ties" in model:
                from .ties import Tied

                sol = Tied(A, fixed, m, model["ties"])
            else:
                sol = Reduced(A, fixed)
            absA = abs(A)
            if a == "dynamic":
                if index:
                    require(
                        fixed == previous_fixed, "Changing dynamic supports unsupported"
                    )
                previous_fixed = fixed
                acc, _ = Reduced(s.M, fixed).solve(f - C @ v - s.K @ u)

            for _ in range(steps):
                u_old = u
                if a == "elastic":
                    rhs = f
                elif a == "dynamic":
                    u = u + dt * v + dt**2 / 4 * acc
                    v = v + dt / 2 * acc
                    rhs = f - s.K @ u - C @ v
                elif a == "seepage":
                    rhs = q if not dt else s.S @ p + dt * q
                else:
                    rhs = np.r_[f, s.Q @ u + s.S @ p + dt * q]
                x, r = sol.solve(rhs)
                norm = absA @ abs(x) + abs(rhs)
                err = 0
                diag = dict(stage=index, volume=s.totalVolume)
                if "ties" in model:
                    diag["tieForces"] = sol.forces
                if s.mech:
                    if a == "dynamic":
                        acc = x
                        u = u + dt**2 / 4 * acc
                        v = v + dt / 2 * acc
                        diag.update(
                            velocity=v.reshape(m.n, m.d).tolist(),
                            acceleration=acc.reshape(m.n, m.d).tolist(),
                        )
                    else:
                        u = x[: m.width]
                    free = sol.free[: m.width]
                    force = r[: m.width].copy()
                    err = residual(force[free], norm[: m.width])
                    force[free] = 0
                    external = f + force
                    if a == "dynamic":
                        external = external - C @ v - s.M @ acc
                    resultant = external.reshape(m.n, m.d).sum(0)
                    # Radial basis rotates around the axis, only axial balance is a rigid translation.
                    diag["forceBalanceError"] = (
                        [None, float(resultant[1])] if m.axis else resultant.tolist()
                    )
                    diag.update(
                        reactions=force.reshape(m.n, m.d).tolist(), forceResidual=err
                    )
                if s.flow:
                    prev = p
                    p = x[-m.n :]
                    free = sol.free[-m.n :]
                    rate = r[-m.n :] / (dt or 1)
                    fluid = residual(r[-m.n :][free], norm[-m.n :])
                    err = max(err, fluid)
                    reaction = np.where(free, 0, rate)
                    storage = float(s.integratedStorage @ (p - prev)) if dt else 0.0
                    deformation = float((s.Q @ (u - u_old)).sum()) if s.mech else 0.0
                    supplied = float((q + reaction).sum()) * (dt or 1)
                    diag.update(
                        fluidResidual=fluid,
                        fluidReaction=reaction.tolist(),
                        fluidStorageChange=storage,
                        fluidDeformationChange=deformation,
                        fluidInput=supplied,
                        waterBalanceError=storage + deformation - supplied,
                    )
                t += dt
                diag.update(relativeResidual=err)
                states.append(s.state(u, p, t, diag, points))
        return result(model, m, states)


def result(model, m, states):
    raw = json.dumps(
        model, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()
    return dict(
        model=json.loads(raw),
        sha256=hashlib.sha256(raw).hexdigest(),
        converged=True,
        engine="GeoFlow SI 7.0.0-rc.1",
        calculatedAt=datetime.now(timezone.utc).isoformat(),
        mesh=m.summary(),
        states=states,
    )
