"""Mixed finite element limit analysis, compression positive, depth down."""

import numpy as np
import scipy.sparse as sp
from core import capture

# material c, phi, gamma, surcharge, rough contact, horizontal force
STRIPS = {
    "prandtl-strip-footing": (50, 0, 0, 0, False, 0),
    "cphi-strip-footing": (10, 20, 0, 10, False, 0),
    "strip-footing-inclined-undrained": (50, 0, 0, 0, True, 50),
    "strip-footing-surcharge-undrained": (30, 0, 0, 20, False, 0),
    "strip-footing-ngamma-rough": (0, 30, 18, 0, True, 0),
    "strip-footing-ngamma-smooth": (0, 35, 18, 0, False, 0),
}


def grid(x, y):
    # Four linear triangles per rectangle, common centre allows isochoric modes.
    nx = len(x)
    corner = np.stack(np.meshgrid(x, y), axis=-1).reshape(-1, 2)
    left = np.arange(len(corner)).reshape(-1, nx)[:-1, :-1].ravel()
    box = left[:, None] + [0, 1, nx + 1, nx]
    centre = len(corner) + np.arange(len(box))
    tri = np.vstack(
        [np.stack((box[:, i], box[:, (i + 1) % 4], centre), axis=1) for i in range(4)]
    )
    return np.vstack((corner, corner[box].mean(1))), tri


def limit(level, c, phi, gamma, q, rough, H, axis=False, wall=0, extent=12):
    import clarabel as cb

    if axis and phi != 0 or H and not rough:
        raise ValueError("Unsupported combination of contact and flow law")
    # Gravity-only frictional capacities are sensitive to the contact-edge fan.
    n = (18 if gamma and not wall else 8 if axis else 5) * level
    if wall:
        x = np.linspace(0, 20, 4 * n + 1)
        y = np.linspace(0, 5, n + 1)
    else:
        edge = np.expm1(np.linspace(0, np.log1p(extent * 3), 3 * n + 1)) / 3
        x = np.r_[1 - np.linspace(1, 0, n + 1) ** 1.3, 1 + edge[1:]]
        if H:
            x = np.r_[-x[:0:-1], x]
        y = edge
    points, conn = grid(x, y)
    coords = points[conn]
    basis = np.concatenate([np.ones((*conn.shape, 1)), coords], axis=2)
    area = np.linalg.det(basis) / 2
    assert np.all(area > 0)
    grad = np.linalg.inv(basis)[:, 1:, :]
    ne = len(conn)
    nd = 4 if axis else 3
    r = coords[:, :, 0].mean(axis=1)
    volume = area * r if axis else area
    # Each cell carries mean stress, half difference, shear, optional hoop.
    b = np.zeros((ne, 6, nd))
    dx, dy = grad[:, 0], grad[:, 1]
    b[:, 0::2, 0] = dx
    b[:, 0::2, 1] = dx
    b[:, 0::2, 2] = dy
    b[:, 1::2, 0] = dy
    b[:, 1::2, 1] = -dy
    b[:, 1::2, 2] = dx
    if axis:
        b[:, 0::2, 3] = 1 / (3 * r[:, None])
    nodes = (conn[:, :, None] * 2 + [0, 1]).reshape(-1, 6)
    eq = sp.coo_matrix(
        (
            (b * volume[:, None, None]).ravel(),
            (
                np.repeat(nodes.ravel(), nd),
                np.broadcast_to(np.arange(ne * nd).reshape(ne, 1, nd), b.shape).ravel(),
            ),
        ),
        shape=(2 * len(points), ne * nd),
    ).tocsr()
    rhs = np.zeros(eq.shape[0])
    np.add.at(rhs, 2 * conn.ravel() + 1, -gamma * np.repeat(volume / 3, 3))
    X, Y = points.T
    free = np.ones(rhs.size, bool)
    free[::2] = (X != x[0]) & (X != x[-1])
    free[1::2] = Y != y[-1]
    if wall:
        contact = 2 * np.flatnonzero(X == 0)
    else:
        ends = np.flatnonzero(np.abs((x[1:] + x[:-1]) / 2) > 1)
        for off in (0, 1):
            rhs[2 * (ends + off) + 1] -= q * np.diff(x)[ends] / 2
        contact = 2 * np.flatnonzero((Y == 0) & (abs(X) <= 1)) + 1
        free[contact] = False
        if rough:
            free[contact - 1] = False
    A = eq[free]
    target = rhs[free]
    if axis:
        # Shared mean pressure mode across the four triangles.
        I = sp.eye(ne * nd, format="csr")[::nd]
        nc = ne // 4
        A = sp.vstack((A, *(I[:nc] - I[i * nc : (i + 1) * nc] for i in [1, 2, 3])))
        target = np.r_[target, np.zeros(3 * nc)]
    if H:  # rigid translation, resultant prescribed
        A = sp.vstack((A, sp.csr_matrix(eq[contact - 1].sum(axis=0))))
        target = np.r_[target, -H]
    # Compression reactions on contact, allow separation.
    objective = np.asarray(eq[contact].sum(axis=0)).ravel()
    sign = wall or 1
    blocks = [A, eq[contact]]
    bounds = [target, rhs[contact]]
    cones = [cb.ZeroConeT(len(target)), cb.NonnegativeConeT(len(contact))]
    angle = np.radians(phi)
    cone = np.zeros((3, nd))
    cone[0, 0] = np.sin(angle)
    cone[1, 1] = cone[2, 2] = 1

    def yield_constraint(mat, strength):
        blocks.append(sp.kron(sp.eye(ne), -mat))
        bounds.append(np.tile([strength, 0, 0], ne))
        cones.extend(cb.SecondOrderConeT(3) for _ in range(ne))

    yield_constraint(cone, c * np.cos(angle))
    if axis:
        for s in [1, -1]:
            cone[0] = [s, 0, 0, -s]
            yield_constraint(cone, 2 * c)
    settings = cb.DefaultSettings()
    settings.verbose = False
    settings.max_threads = 1
    mat = sp.vstack(blocks, format="csc")
    sol = cb.DefaultSolver(
        sp.csc_matrix((ne * nd, ne * nd)),
        sign * objective,
        mat,
        np.concatenate(bounds),
        cones,
        settings,
    ).solve()
    stress = np.array(sol.x)
    residual = max(
        abs(sol.obj_val - sol.obj_val_dual) / max(1, abs(sol.obj_val)),
        np.max(eq[contact] @ stress - rhs[contact]) / max(1, abs(sol.obj_val)),
        sol.r_prim,
        sol.r_dual,
        np.max(abs(A @ stress - target)) / max(1, np.max(abs(target))),
    )
    if sol.status != cb.SolverStatus.Solved or not residual < 1e-5:
        raise ArithmeticError(
            f"Limit analysis rejected {sol.status}, residual {residual}"
        )
    load = rhs[contact].sum() - objective @ stress
    tag = "wall" + str(wall) if wall else ("rough" if rough else "smooth")
    capture(tag + "_stress", stress.reshape(-1, nd))
    capture("xy", points)
    capture("triangles", conn)
    capture(tag + "_mechanism", np.asarray(sol.z)[: free.sum()])
    return load * (2 if axis else 1), dict(
        elements=ne,
        dofs=ne * nd,
        relativeResidual=float(residual),
        iterations=sol.iterations,
        mesh=[len(x) - 1, len(y) - 1],
        domain=[float(x[0]), float(x[-1]), float(y[-1])],
        rough=rough,
        capacityUnits="kN/m" if H or wall else "kPa",
        dualGap=abs(sol.obj_val - sol.obj_val_dual),
    )


def analyse(task, level, trace):
    if task in STRIPS:
        results = [limit(level, *STRIPS[task])]
    elif task == "rankine-wall":
        results = [limit(level, 0, 30, 18, 0, False, 0, wall=w) for w in [-1, 1]]
    elif task == "circular-footing-undrained":
        results = [limit(level, 40, 0, 0, 0, t, 0, axis=True) for t in (False, True)]
    else:
        return None
    trace.update(results[-1][1])
    trace.update(
        relativeResidual=max(m["relativeResidual"] for _, m in results),
        cases=[meta for _, meta in results],
        formulation="Mixed crossed linear triangles, piecewise constant stress, associated Mohr-Coulomb cone limit analysis. Extremal integrated contact thrust under weak equilibrium. Rigid-plastic collapse only, no elastic history. Shared mean pressure on four-triangle axisymmetric macroelements, hoop at centroid for circular footing. Compression positive and depth down.",
    )
    return [v for v, _ in results]
