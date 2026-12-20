"""Staged wall strip and vertical-drain reductions. SI, depth positive down.

Based on the original GeoFlow field reductions. Only physical parameters,
explicit profiles, stages and FE discretization enter the calculation.
"""
from datetime import datetime, timezone
import hashlib
import json
from math import ceil
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import spsolve
from .checks import fields, number, integer

GAMMA = 9810.0


def _assemble(conn, blocks):
    row, col = np.broadcast_arrays(conn[:, :, None], conn[:, None, :])
    return coo_matrix((blocks.ravel(), (row.ravel(), col.ravel()))).tocsc()


def _profile(model, x, wall):
    layers = model["layers"]
    if not isinstance(layers, list) or not 1 <= len(layers) <= 150:
        raise ValueError("Specify 1..150 soil layers")
    bottoms = np.cumsum([number(m, "thickness", lo=1e-5) for m in layers])
    if bottoms[-1]+1e-9 < model["length"]:
        raise ValueError("Insufficient soil depth")
    index = np.searchsorted(bottoms, np.minimum(x, bottoms[-1]))
    table = number(model, "waterDepth", lo=0)
    stress = np.zeros_like(x)
    limits = ({"K0": (0, 3), "Eur": (1, None), "E50": (1, None),
               "reference": (1, None), "exponent": (0, 2), "nu": (0, .499),
               "phi": (0, 80), "cohesion": (0, None)} if wall else
              {"lambda": (1e-7, 1), "kappa": (1e-7, 1), "ocr": (1, None),
               "pop": (0, None), "kh": (1e-18, None), "kv": (1e-18, None)})
    for top, bottom, m in zip(np.r_[0, bottoms], bottoms, layers):
        fields(m, "thickness gammaDry gammaSat "+" ".join(limits))
        thickness = np.clip(x-top, 0, bottom-top)
        dry = np.minimum(thickness, max(table-top, 0))
        stress += dry*number(m, "gammaDry", lo=1) + (thickness-dry)*number(m, "gammaSat", lo=1)
    if "pressureProfile" in model:
        data = np.asarray(model["pressureProfile"])
        if (data.dtype.kind not in 'ifu' or data.ndim != 2 or data.shape[1] != 2
                or not 2 <= len(data) <= 500 or not np.isfinite(data).all()
                or np.any(data < 0) or np.any(np.diff(data[:, 0]) <= 0)):
            raise ValueError("Expected increasing [depth, pressure] pairs")
        pressure = np.interp(x, data[:, 0], data[:, 1])
    else:
        pressure = GAMMA * np.maximum(x-table, 0)
    effective = stress-pressure
    if (effective < 0).any():
        raise ValueError("Negative initial effective stress")
    props = {k: np.array([number(m,k,lo=lo,hi=hi or np.inf) for m in layers])[index]
             for k,(lo,hi) in limits.items()}
    return props, effective, pressure


def _wall(model, length, step):
    fields(model, "analysis units length maxStep layers pressureProfile waterDepth stages EI confinementFloor")
    EI = number(model, "EI", lo=1)
    floor = number(model, "confinementFloor", lo=1)
    stations = [length]
    cut = 0
    for stage in model["stages"]:
        fields(stage, "cut supports pressureIncrement")
        cut = number(stage, "cut", cut, cut, length)
        if len(stage.get("supports",[])) > 50:
            raise ValueError("Too many supports")
        for support in stage.get("supports", []):
            fields(support, "depth stiffness")
            stations.append(number(support,"depth",lo=0,hi=length))
    # Subdivide complete spans. Avoid arbitrarily short residual elements
    # at the toe, whose L^-3 stiffness magnifies floating point cancellation.
    anchors = np.unique(np.r_[0,stations])
    spans = [(a,b,ceil((b-a)/step)) for a,b in zip(anchors,anchors[1:])]
    if sum(n for _,_,n in spans)>2000:
        raise ValueError("Too many wall elements")
    x = np.concatenate([np.linspace(a,b,n,endpoint=False) for a,b,n in spans]+[[length]])
    h = np.diff(x)
    n = len(h)
    if n > 2000 or min(h) < 1.e-6:
        raise ValueError("Check mesh and support spacing")
    local = np.array([EI/L**3 * np.array([
        [12,6*L,-12,6*L],[6*L,4*L**2,-6*L,2*L**2],
        [-12,-6*L,12,-6*L],[6*L,2*L**2,-6*L,4*L**2]]) for L in h])
    conn = 2*np.arange(n)[:,None]+np.arange(4)
    K = _assemble(conn, local)
    m, eff, water = _profile(model, x, True)
    at_rest = eff*m["K0"]
    multiplier = (np.maximum(floor, at_rest)/m["reference"])**m["exponent"]

    def spring(modulus):
        E = multiplier*modulus
        return E/(4*EI/E)**(1/3)

    back, front = spring(m["Eur"]), spring(m["E50"])
    ka = np.tan(np.deg2rad(45-m["phi"]/2))**2

    def bounds(vertical):
        c = 2*m["cohesion"]
        return np.maximum(0,ka*vertical-c*np.sqrt(ka)), vertical/ka+c/np.sqrt(ka)

    low, high = bounds(eff)
    weights = (np.r_[0,h]+np.r_[h,0])/2
    u = np.zeros(2*(n+1),dtype=np.longdouble)
    # Evaluate the bending force relative to the left endpoint. Element
    # translations are rigid modes. Remove them before the stiff product.
    def bending(v):
        local_u = v[conn].copy()
        local_u[:,2] -= local_u[:,0]
        local_u[:,0] = 0
        forces = np.zeros_like(v)
        np.add.at(forces, conn, np.einsum("ijk,ik->ij",local,local_u))
        return forces
    support = np.zeros_like(u)
    preload = np.zeros_like(u)
    history = []
    pressure = cut = 0.
    for stage in model["stages"]:
        cut = stage.get("cut",cut)
        pressure += number(stage,"pressureIncrement",0)
        for item in stage.get("supports",[]):
            j = 2*int(np.argmin(abs(x-item["depth"])))
            k = number(item,"stiffness",lo=1e-8)
            support[j] += k
            preload[j] += k*u[j]
        remain = np.ones_like(x) if not cut else np.clip((x-cut)/weights+.5,0,1)
        pit = np.minimum(water,GAMMA*np.maximum(0,x-cut)) if cut else water
        vertical = np.maximum(0,eff+water-np.interp(cut,x,eff+water)-pit)
        pmin, pmax = bounds(vertical)
        initial = np.clip(at_rest-m["nu"]/(1-m["nu"])*(eff-vertical),pmin,pmax)

        def equilibrium(v):
            outer = at_rest-back*v[::2]
            inner = initial+front*v[::2]
            net = pressure+water+np.clip(outer,low,high)-remain*(pit+np.clip(inner,pmin,pmax))
            tangent = back*((outer>low)&(outer<high))+remain*front*((inner>pmin)&(inner<pmax))
            f, k = preload.copy(), support.copy()
            f[::2] += weights*net
            k[::2] += weights*tangent
            return f-support*v-bending(v),k,f

        for iteration in range(40):
            r,k,f = equilibrium(u)
            error = np.linalg.norm(r,np.inf)/max(1.,np.linalg.norm(f,np.inf))
            if error <= 1e-7:
                break
            correction = spsolve(K+diags(k.astype(float)),r.astype(float))
            for reduction in range(14):
                trial = u+correction*2**(-reduction)
                if np.linalg.norm(equilibrium(trial)[0]) < np.linalg.norm(r):
                    u = trial
                    break
            else:
                raise ArithmeticError("Wall active set stalled")
        else:
            raise ArithmeticError("Wall did not equilibrate")
        reaction = (preload-support*u)[::2]
        external = (f-support*u)[::2]
        balance = abs(external.sum())/max(1.,abs(external).sum())
        if balance > 1e-6:
            raise ArithmeticError("Global wall balance failed")
        j = int(np.argmax(u[::2]))
        history.append(dict(cut=cut,pressure=pressure,displacement=u[::2].astype(float).tolist(),
            rotation=u[1::2].astype(float).tolist(),supportReaction=reaction.astype(float).tolist(),residual=float(error),
            imbalance=float(balance),iterations=iteration+1,peak=float(u[2*j]),peakDepth=float(x[j])))
    return dict(depth=x.tolist(),history=history,formulation="Hermite wall strip with capped soil springs")


def _column(model,length,step):
    fields(model,"analysis units length maxStep layers pressureProfile waterDepth stages drain observations")
    x = np.linspace(0,length,ceil(length/step)+1)
    h = np.diff(x)
    z = x[:-1]+h/2
    observations = [number({"d":v},"d",lo=0,hi=length) for v in model["observations"]]
    if not 1 <= len(observations) <= 200:
        raise ValueError("Specify 1..200 observation depths")
    props, initial, _ = _profile(model,z,False)
    kap, lam = props["kappa"], props["lambda"]
    if np.any(kap > lam) or np.any(initial <= 0):
        raise ValueError("Invalid compressibility or initial effective stress")
    pc = initial*props["ocr"]+props["pop"]
    radial = np.zeros_like(z)
    if "drain" in model:
        d = model["drain"]
        fields(d,"spacing length diameter smearRatio permeabilityRatio capacity")
        D = np.sqrt(2*np.sqrt(3)/np.pi)*number(d,"spacing",lo=1e-3)
        L = number(d,"length",lo=1e-4,hi=length)
        dia = number(d,"diameter",lo=1e-5,hi=D/2)
        smear = number(d,"smearRatio",lo=1,hi=D/dia)
        F = np.log(D/dia)-.75+(number(d,"permeabilityRatio",lo=1)-1)*np.log(smear)
        mask = z < L
        resistance = F+np.pi*z[mask]*(2*L-z[mask])*props["kh"][mask]/number(d,"capacity",lo=1e-14)
        if np.any(resistance <= 0):
            raise ValueError("Nonpositive radial resistance")
        radial[mask] = 8*props["kh"][mask]/(GAMMA*D**2*resistance)
    conn = np.arange(len(h))[:,None]+np.arange(2)
    K = _assemble(conn,(props["kv"]/GAMMA/h)[:,None,None]*np.array([[1,-1],[-1,1]]))

    def mass(density):
        return _assemble(conn,(h*density/6)[:,None,None]*np.array([[2,1],[1,2]]))

    R = mass(radial)
    unit = np.ones_like(x)
    excess = np.zeros_like(x)
    strain = np.zeros_like(z)
    q = elapsed = suction = 0.
    history, residuals = [], []
    for stage in model["stages"]:
        fields(stage,"seconds steps loadIncrement vacuum")
        dq = number(stage,"loadIncrement",0)
        q += dq
        excess += dq
        suction = number(stage,"vacuum",suction,0,101325)
        steps = integer(stage,"steps",1,1,5000)
        dt = number(stage,"seconds",lo=1e-6)/steps
        if (len(residuals)+steps)*len(x)>1e6 or len(residuals)+steps>10000:
            raise ValueError("Column calculation budget exceeded")
        for _ in range(steps):
            effective = initial+q-(excess[1:]+excess[:-1])/2
            if np.min(effective)<=0:
                raise ArithmeticError("Noncompressive column")
            M = mass(np.where(effective < pc,kap,lam)/effective)
            matrix = M+dt*(K+R)
            rhs = M@excess-dt*suction*(R@unit)
            excess[0] = -suction
            free = rhs[1:]+suction*matrix[1:,0].toarray().ravel()
            excess[1:] = spsolve(matrix[1:,1:],free)
            residual = (matrix@excess-rhs)[1:]
            err = np.linalg.norm(residual,np.inf)/max(1e-16,np.linalg.norm(free,np.inf))
            if not err <= 1e-7:
                raise ArithmeticError("Column flow residual")
            residuals.append(float(err))
            updated = initial+q-(excess[1:]+excess[:-1])/2
            if np.min(updated)<=0:
                raise ArithmeticError("Negative effective stress")
            strain += kap*np.log(updated/effective)+(lam-kap)*np.maximum(0,np.log(updated/pc))
            pc = np.maximum(pc,updated)
            elapsed += dt
        displacement = np.r_[np.cumsum((h*strain)[::-1])[::-1],0.]
        history.append(dict(time=elapsed,load=q,vacuum=suction,pressure=excess.tolist(),
            displacement=displacement.tolist(),effective=updated.tolist(),preconsolidation=pc.tolist(),
            settlement=np.interp(observations,x,displacement).tolist(),residual=max(residuals[-steps:])))
    return dict(depth=x.tolist(),history=history,stepResiduals=residuals,
                formulation="P1 vertical consolidation with lagged storage and triangular PVD cells")


def solve(model):
    if not isinstance(model,dict) or model.get("units")!="SI":
        raise ValueError("Specify SI units")
    if not isinstance(model.get("stages"),list) or not 1 <= len(model["stages"]) <= 200:
        raise ValueError("Specify 1..200 stages")
    length = number(model,"length",lo=.001)
    step = number(model,"maxStep",lo=length/2000,hi=length/2)
    digest = hashlib.sha256(json.dumps(model,allow_nan=False,sort_keys=True,separators=(",",":")).encode()).hexdigest()
    with np.errstate(divide="raise",invalid="raise",over="raise"):
        if model["analysis"] == "excavation":
            result = _wall(model,length,step)
        elif model["analysis"] == "vacuum_column":
            result = _column(model,length,step)
        else:
            raise ValueError("Unknown earthwork analysis")
    result.update(converged=True,units="SI",analysis=model["analysis"],provenance=dict(
        solver="GeoFlow earthworks/1",input_sha256=digest,calculatedUTC=datetime.now(timezone.utc).isoformat()))
    json.dumps(result,allow_nan=False)
    return result
