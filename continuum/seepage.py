"""Steady hydraulic FEM templates, total heads in m. Signed unit-width discharge."""

from datetime import datetime, timezone
import hashlib
import json

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve

from general.mesh import array, keys, number, require


def _strip(g, n, k, heads):
    """P1 nonlinear unconfined flow over a flat impervious horizontal base."""
    keys(g, "length height")
    length = number(g["length"], True)
    ceiling = number(g["height"], True)
    require(min(heads) > 0 and max(heads) <= ceiling, "Water depth outside strip")
    x = np.linspace(0, length, n + 1)
    a = k / np.diff(x)
    edges = np.column_stack((np.arange(n), np.arange(1, n + 1)))
    i, j = edges.T
    u = np.linspace(*heads, n + 1)
    scale = k * max(heads) ** 2 / length

    def assemble(h):
        # Element average saturated depth gives the exact integral of h grad h.
        out = np.zeros_like(h)
        transfer = a * (h[i] + h[j]) * (h[i] - h[j]) / 2
        out[:-1] += transfer
        out[1:] -= transfer
        return out, transfer

    history = []
    for _ in range(40):
        r, flows = assemble(u)
        norm = float(np.linalg.norm(r[1:-1], np.inf))
        history.append(norm / scale)
        if norm <= 1e-11 * scale:
            break
        # Derivative of transfer with respect to each adjacent unknown head.
        d = a * u[i]
        e = a * u[j]
        jac = coo_matrix((np.r_[d, -e, -d, e], (np.r_[i, i, j, j], np.r_[i, j, i, j])),
                         shape=(n + 1, n + 1)).tocsc()
        du = spsolve(jac[1:-1, 1:-1], -r[1:-1])
        for exponent in range(20):
            trial = u.copy()
            trial[1:-1] += du * 0.5**exponent
            if trial.min() > 0 and np.linalg.norm(assemble(trial)[0][1:-1], np.inf) < norm:
                u = trial
                break
        else:
            raise ArithmeticError("Hydraulic Newton line search failed")
    else:
        raise ArithmeticError("Unconfined flow did not converge")
    return dict(
        mesh=dict(type="P1", nodes=x[:, None].tolist(), elements=edges.tolist()),
        head=u.tolist(), sectionFlow=flows.tolist(), inlet=float(r[0]), outlet=float(-r[-1]),
        residualHistory=history,
        formulation="Depth-integrated unconfined P1, zero recharge. Exit face elevation unresolved.",
    )


def _cutoff(g, n, heads):
    """Domain to the right of a thin impermeable barrier. Ground is y=0."""
    keys(g, "thickness penetration extent")
    H = number(g["thickness"], True)
    p = number(g["penetration"], True)
    W = number(g["extent"], True)
    require(0 < p < H, "Cutoff must terminate within the layer")
    # Graded Cartesian axes resolve the mixed-boundary singularity at the toe.
    x = W * np.linspace(0, 1, 2*n + 1) ** 2
    s = np.linspace(0, 1, n + 1)
    y = np.r_[-p - (H-p)*(1-s)**2, -p + p*s[1:]**2]
    grid = np.arange(len(x)*len(y)).reshape(len(y), len(x))
    return (dict(axes=[x.tolist(),y.tolist()]), grid[:n+1, 0], grid[-1],
            np.array([np.mean(heads),heads[1]]), 1,
            "Confined Q4 half-domain. Mean head on symmetry plane below cutoff. No flux at base, wall and far side.")


def _drain(g, n, heads):
    """Body-fitted right half domain. Origin at centre of circular drain."""
    keys(g, "radius depth extent")
    R = number(g["radius"], True)
    D = number(g["depth"], True)
    W = number(g["extent"], True)
    require(R < min(D, W), "Drain intersects outer boundary")
    # Multiple angular sectors ensure exact rectangular corners. Geometric
    # radial intervals put small elements next to the drained circumference.
    corners = [-np.pi/2, -np.pi/4, np.arctan2(D, W), np.pi/2]
    angle = np.r_[np.concatenate([np.linspace(a,b,n,endpoint=False)
                                   for a,b in zip(corners,corners[1:])]), corners[-1]]
    c, s = np.cos(angle), np.sin(angle)
    far = np.r_[-W/s[:n], W/c[n:2*n], D/s[2*n:]]
    r = np.geomspace(np.full_like(far, R), far, n + 1)
    x, y = r*c, r*s
    x[:, 0] = x[:, -1] = 0
    x[-1, n:2*n+1] = W
    y[-1, :n+1] = -W
    y[-1, 2*n:] = D
    xy = np.stack([x,y],axis=-1).reshape(-1,2)
    grid = np.arange(r.size).reshape(r.shape)
    elements = np.stack([grid[:-1,:-1],grid[1:,:-1],grid[1:,1:],grid[:-1,1:]],axis=-1)
    return (dict(nodes=xy.tolist(),elements=elements.reshape(-1,4).tolist()),
            grid[-1, 2*n:],grid[0],heads,2,
            "Confined Q4 right half-domain. Constant surface and wall heads. No flow on distant sides, base and symmetry cuts.")


def _plane(kind, g, n, k, heads):
    # Reuse the public Q4 transport assembly, Dirichlet elimination, reactions
    # and residual checks. No benchmark-specific boundary integration.
    from general import solve as continuum_solve
    # Refer prescribed hydraulic potentials to the outlet. Gradients then
    # remain well conditioned even for large survey datums or zero flow.
    datum = float(heads[1])
    geometry, first, second, values, mult, formulation = (
        _cutoff if kind == "vertical_cutoff" else _drain
    )(g, n, heads - datum)
    constraints = [
        dict(nodes=ids.tolist(),axis="p",value=float(h*9810))
        for ids,h in zip([first,second],values)
    ]
    r = continuum_solve(dict(units="SI",analysis="seepage",mode="plane_strain",
                             geometry=geometry,materials=[dict(k=k)],constraints=constraints))
    require(r["converged"], "Q4 solve did not converge")
    state = r["states"][-1]
    q = np.array(state["fluidReaction"])
    return dict(
        mesh=r["mesh"], head=(np.asarray(state["pressure"])/9810 + datum).tolist(),
        headDatum=datum,
        constraints=constraints, symmetryMultiplier=mult, flux=state["flux"],
        reaction=q.tolist(), inlet=float(mult*q[first].sum()), outlet=float(-mult*q[second].sum()),
        residualHistory=[state["fluidResidual"]],
        formulation=formulation, continuumHash=r["sha256"],
    )


def solve(model):
    """Steady head-driven flow across a strip, around a cutoff, or to a drain."""
    keys(model, "units analysis kind geometry k heads divisions")
    require(model.get("units") == "SI" and model.get("analysis") == "groundwater",
            "Expected SI groundwater analysis")
    kind = model.get("kind")
    require(kind in ("unconfined_strip","vertical_cutoff","buried_drain"), "Unsupported groundwater formulation")
    n = model["divisions"]
    require(type(n) is int and 4 <= n <= (2000 if kind == "unconfined_strip" else 50),
            "Invalid resolution or resource limit")
    k = number(model["k"], True)
    heads = array(model["heads"],(2,))
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        g = model["geometry"]
        result = (_strip(g,n,k,heads) if kind=="unconfined_strip"
                  else _plane(kind,g,n,k,heads))
        q = result["outlet"]
        scale = max(abs(q),abs(result["inlet"]))
        difference = result["inlet"]-q
        require(abs(difference) <= 1e-7*scale, "Unbalanced hydraulic reactions")
        require(heads[0] == heads[1] or np.sign(q) == np.sign(heads[0]-heads[1]),
                "Unresolved hydraulic gradient")
    raw = json.dumps(model,sort_keys=True,separators=(",",":"),allow_nan=False).encode()
    result.update(
        model=json.loads(raw), sha256=hashlib.sha256(raw).hexdigest(),
        converged=True, engine="GeoFlow SI 7.0.0-rc.1", calculatedAt=datetime.now(timezone.utc).isoformat(),
        discharge=q, dischargeUnit="m3/s/m", massBalanceError=difference,
        elements=len(result["mesh"]["elements"]), dofs=len(result["head"]),
    )
    json.dumps(result,allow_nan=False)
    return result
