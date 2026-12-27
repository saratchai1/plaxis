"""Small-strain Q4/H8 elasticity with frictionless nodal Signorini constraints."""

import numpy as np

from . import result
from .mesh import Mesh, indices, keys, number, require
from .system import Reduced, System, residual


def _obstacle(mesh, spec, supports):
    keys(spec, "face gap nodes")
    face = spec.get("face")
    require(face in mesh.names, "Contact needs a coordinate face")
    # Explicit meshes can have isolated extreme nodes outside an actual facet.
    mesh.boundary(face)
    boundary = np.unique(
        np.concatenate(
            [
                mesh.e[cells][:, mesh.sides[side]].ravel()
                for side, cells in mesh.facets[face]
            ]
        )
    )
    nodes = boundary
    if "nodes" in spec:
        ids = spec["nodes"]
        require(
            type(ids) is list and 0 < len(ids) <= len(boundary), "Contact node count"
        )
        nodes = indices(ids, mesh.n, (len(ids),))
        require(len(np.unique(nodes)) == len(nodes), "Duplicate contact node")
        require(np.isin(nodes, boundary).all(), "Contact node outside selected face")
    direction = mesh.names.index(face)
    axis = direction // 2
    sign = 2 * (direction % 2) - 1
    dofs = mesh.d * nodes + axis
    require(set(supports).isdisjoint(dofs), "Contact normal already prescribed")
    initial = number(spec.get("gap", 0))
    require(initial >= 0, "Negative initial gap")
    projection = sign * mesh.x[:, axis]
    clearance = (projection.max() - projection[nodes]) + initial
    return nodes, dofs, axis, sign, clearance


def _equilibrium(K, fixed, open_solver, force, dofs, sign, bound, limit):
    """Primal feasible active set. Normals point out of the elastic body."""
    unconstrained, open_reactions = open_solver.solve(force)
    u = unconstrained.copy()
    active = sign * u[dofs] > bound
    u[dofs[active]] = sign * bound[active]
    history = []
    for iteration in range(1, limit + 1):
        if active.any():
            supports = fixed.copy()
            supports.update(zip(dofs[active], sign * bound[active]))
            solver = Reduced(K, supports)
            target, reaction = solver.solve(force)
        else:
            solver = open_solver
            target, reaction = unconstrained, open_reactions
        slack = bound - sign * target[dofs]
        multiplier = np.where(active, -sign * reaction[dofs], 0.0)
        history.append(
            dict(
                active=int(active.sum()),
                trialPenetration=float(max(0, -slack.min())),
                trialTension=float(max(0, -multiplier.min())),
            )
        )
        blocked = np.flatnonzero(~active & (slack < -1e-11))
        if len(blocked):
            # The minimizer on this active set crosses an open constraint.
            # Take only the feasible part of the step and close the first gap.
            gap = np.maximum(0, bound[blocked] - sign * u[dofs[blocked]])
            fraction = gap / (gap - slack[blocked])
            first = np.argmin(fraction)
            u += fraction[first] * (target - u)
            i = blocked[first]
            active[i] = True
            u[dofs[i]] = sign * bound[i]
            continue
        if multiplier.min() < -1e-8:
            # An adhesive force would be needed to maintain this constraint.
            active[multiplier.argmin()] = False
            u = target.copy()
            continue
        return target, reaction, solver.free, active, slack, multiplier, history
    raise ValueError(
        f"Contact failed to converge after {limit} active-set trials. Last trial {history[-1]}"
    )


def _balance(mesh, force, reactions):
    """Check force and moment closure for the actual applied and support loads."""
    external = (force + reactions).reshape(mesh.n, mesh.d)
    balance = external.sum(axis=0)
    x = mesh.x - mesh.x.mean(0)
    if mesh.d == 2:
        moment = np.array([x[:, 0] @ external[:, 1] - x[:, 1] @ external[:, 0]])
    else:
        moment = np.cross(x, external).sum(axis=0)
    scale = np.abs(force).sum() + np.abs(reactions).sum()
    tolerance = 1e-7 + 1e-8 * scale
    require(np.abs(balance).max() <= tolerance, "Contact force imbalance")
    require(
        np.abs(moment).max() <= tolerance * np.ptp(mesh.x, axis=0).max(),
        "Contact moment imbalance",
    )
    return balance.tolist(), moment.tolist()


def _solve(model):
    keys(
        model,
        "units analysis mode geometry materials constraints loads contact "
        "observations stages maxIterations",
    )
    require(
        model.get("units") == "SI" and model.get("analysis") == "contact",
        "Expected SI contact model",
    )
    require(
        model.get("mode") in ("plane_strain", "plane_stress", "3d"),
        "Contact supports plane strain, plane stress or 3d",
    )
    mats = model.get("materials")
    require(type(mats) is list and 0 < len(mats) <= 1000, "Material count")
    mesh = Mesh(model["geometry"], model["mode"], len(mats))
    stages = model.get("stages", [{}])
    obs = model.get("observations", [])
    limit = model.get("maxIterations", 128)
    require(type(obs) is list and len(obs) <= 500, "Observation count")
    require(type(limit) is int and 1 <= limit <= 200, "Contact iteration limit")
    require(
        type(stages) is list
        and 0 < len(stages) <= 100
        and len(stages) * max(mesh.n, mesh.ne, len(obs)) <= 300000,
        "Contact stage budget",
    )
    locations = [(pt, *mesh.locate(pt)) for pt in obs]
    system = System(mesh, model, [])
    supports = model.get("constraints")
    require(type(supports) is list and supports, "Open body requires supports")
    fixed = system.supports(supports)
    nodes, dofs, axis, sign, clearance = _obstacle(mesh, model.get("contact"), fixed)
    normal = np.zeros(mesh.d)
    normal[axis] = sign
    # Every stage must be well-posed even when the indenter lifts off.
    try:
        open_solver = Reduced(system.K, fixed)
    except (RuntimeError, ValueError) as exc:
        raise ValueError("Singular or ill-conditioned open contact model") from exc
    base = model.get("loads", [])
    require(type(base) is list, "Contact loads must be a list")
    base_force, _ = system.loads(base)
    states = []
    budget = 512
    for i, stage in enumerate(stages):
        keys(stage, "advance loads")
        advance = number(stage.get("advance", 0))
        force = base_force
        if "loads" in stage:
            require(type(stage["loads"]) is list, "Stage loads must be a list")
            force, _ = system.loads(stage["loads"])
        require(budget > 0, "Contact trial budget exhausted")
        u, r, free, active, gap, compression, history = _equilibrium(
            system.K,
            fixed,
            open_solver,
            force,
            dofs,
            sign,
            clearance - advance,
            min(limit, budget),
        )
        budget -= len(history)
        stationarity = residual(r[free], abs(system.K) @ abs(u) + abs(force))
        r[free] = 0.0
        imbalance, moment = _balance(mesh, force, r)
        penetration = float(max(0, -gap.min()))
        tension = float(max(0, -compression.min()))
        complementarity = float(np.max(abs(compression * gap)))
        require(
            penetration <= 1e-11 and tension <= 1e-8 and complementarity <= 1e-10,
            "Contact admissibility failed",
        )
        contact = dict(
            nodes=nodes.tolist(),
            normal=normal.tolist(),
            advance=advance,
            active=active.tolist(),
            gap=gap.tolist(),
            compression=compression.tolist(),
            resultant=float(compression.sum()),
            iterations=len(history),
            history=history,
            maxPenetration=penetration,
            maxTension=tension,
            maxComplementarityError=complementarity,
        )
        diag = dict(
            stage=i,
            volume=system.totalVolume,
            contact=contact,
            forceBalanceError=imbalance,
            momentBalanceError=moment,
            reactions=r.reshape(mesh.n, mesh.d).tolist(),
            relativeResidual=stationarity,
            forceResidual=stationarity,
        )
        states.append(system.state(u, None, 0.0, diag, locations))
    return result(model, mesh, states)


def solve(model):
    """Return a full set of admissible static stages, or reject the model."""
    try:
        return _solve(model)
    except KeyError as exc:
        raise ValueError(f"Missing contact model field {exc}") from exc
    except (TypeError, OverflowError, FloatingPointError) as exc:
        raise ValueError(f"Invalid contact input or arithmetic: {exc}") from exc
