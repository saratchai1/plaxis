"""Sparse static, transient and coupled weak forms in m, Pa, s, N, kg."""

import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu
from .mesh import require, keys, number, indices, array, quadrature


def sparse(vals, rows, cols, n, m):
    a = coo_matrix(
        (
            vals.ravel(),
            (
                np.broadcast_to(rows[:, :, None], vals.shape).ravel(),
                np.broadcast_to(cols[:, None, :], vals.shape).ravel(),
            ),
        ),
        shape=(n, m),
    ).tocsr()
    a.eliminate_zeros()
    return a


def material(m, d, analysis, mode):
    mech = analysis != "seepage"
    flow = analysis in ("seepage", "consolidation")
    keys(
        m,
        ("E nu rho " if mech else "")
        + ("k storage " if flow else "")
        + ("alpha" if analysis == "consolidation" else ""),
    )
    C = np.zeros((6, 6))
    rho = 0
    if mech:
        E = number(m["E"], True)
        nu = number(m["nu"])
        require(-1 < nu < 0.5, "Invalid Poisson ratio")
        G = E / (2 * (1 + nu))
        C[:3, :3] = 2 * G * nu / (1 - 2 * nu)
        C += np.diag([2 * G] * 3 + [G] * 3)
        if mode == "plane_stress":
            C -= np.outer(C[:, 2], C[2]) / C[2, 2]
        if "rho" in m or analysis == "dynamic":
            rho = number(m["rho"], True)
    k = np.zeros(d)
    if flow:
        k = (
            array(m["k"], (d,))
            if isinstance(m["k"], list)
            else np.full(d, number(m["k"], True))
        )
        require(k.min() > 0, "Positive permeability required")
    S = number(m.get("storage", 0))
    alpha = number(m["alpha"]) if analysis == "consolidation" else 0
    require(S >= 0 and 0 <= alpha <= 1, "Invalid storage or coupling")
    return C, rho, k / 9810, S, alpha


class System:
    def __init__(self, mesh, model, inactive):
        a = model["analysis"]
        m = mesh
        self.m = m
        self.analysis = a
        self.mode = model["mode"]
        self.flow = a in ("consolidation", "seepage")
        self.mech = a != "seepage"
        self.active = np.ones(m.ne, bool)
        require(type(inactive) is list, "Expected list of inactive elements")
        if inactive:
            require(
                a == "elastic",
                "Inactive elements only supported for independent elastic stages",
            )
            self.active[indices(inactive, m.ne, (len(inactive),))] = False
        require(np.any(self.active), "No active cells")
        self.orphan = np.ones(m.n, bool)
        self.orphan[m.e[self.active]] = False
        props = [material(mat, m.d, a, model["mode"]) for mat in model["materials"]]
        C, rho, k, S, alpha = [np.asarray(x)[m.m] for x in zip(*props)]
        self.C, self.k, self.rho, self.alpha = C, k, rho, alpha
        nodes_per_cell = m.e.shape[1]
        volumes = np.zeros(m.ne)
        shape_sum = np.zeros((m.ne, nodes_per_cell))
        M = np.zeros((m.ne, nodes_per_cell, nodes_per_cell))
        if self.mech:
            K = np.zeros((m.ne, nodes_per_cell * m.d, nodes_per_cell * m.d))
        if self.flow:
            H = np.zeros_like(M)
        if a == "consolidation":
            Q = np.zeros((m.ne, nodes_per_cell, nodes_per_cell * m.d))
        for N, D, B, w in (m.station(p) for p in quadrature(m.d)):
            w = w * self.active
            volumes += w
            shape_sum += w[:, None] * N
            M += w[:, None, None] * np.outer(N, N)
            if self.mech:
                K += (B.transpose(0, 2, 1) @ C @ B) * w[:, None, None]
            if self.flow:
                H += (D * k[:, None, :]) @ D.transpose(0, 2, 1) * w[:, None, None]
            if a == "consolidation":
                Q += (
                    (alpha * w)[:, None, None]
                    * N[None, :, None]
                    * B[:, :3].sum(1)[:, None, :]
                )
        self.weight = shape_sum * rho[:, None]
        self.totalVolume = float(volumes.sum())
        if self.mech:
            self.K = sparse(K, m.dofs, m.dofs, m.width, m.width)
        if a == "dynamic":
            from scipy.sparse import kron, eye

            self.M = kron(
                sparse(M * rho[:, None, None], m.e, m.e, m.n, m.n),
                eye(m.d),
                format="csr",
            )
        if self.flow:
            self.H = sparse(H, m.e, m.e, m.n, m.n)
            storage = M * S[:, None, None]
            self.integratedStorage = np.zeros(m.n)
            np.add.at(self.integratedStorage, m.e, S[:, None] * shape_sum)
            if a == "consolidation":
                # Stabilized equal order pair. Pressure fluctuations about cell mean
                # have zero integral, preserving the global fluid balance.
                factor = alpha**2 / (2 * C[:, 3, 3])
                storage += factor[:, None, None] * (
                    M
                    - shape_sum[:, :, None]
                    * shape_sum[:, None, :]
                    / volumes[:, None, None]
                )
                self.Q = sparse(Q, m.e, m.dofs, m.n, m.width)
            self.S = sparse(storage, m.e, m.e, m.n, m.n)
        self.centre = m.station(np.zeros(m.d))

    def loads(self, loads):
        m = self.m
        f = np.zeros((m.n, m.d))
        q = np.zeros(m.n)
        for load in loads:
            keys(load, "face facets range traction fluxIn gravity node force")
            if "gravity" in load:
                keys(load, "gravity")
                require(self.mech and self.rho.min() > 0, "Gravity requires density")
                np.add.at(
                    f, m.e, self.weight[:, :, None] * array(load["gravity"], (m.d,))
                )
            elif "node" in load:
                keys(load, "node force")
                require(self.mech, "Mechanical load in flow model")
                f[indices([load["node"]], m.n)[0]] += array(load["force"], (m.d,))
            elif "traction" in load:
                keys(load, "face facets traction range")
                require(self.mech, "Mechanical load in flow model")
                for nodes, N in m.integrate(load, self.active):
                    np.add.at(f, nodes, N[:, :, None] * array(load["traction"], (m.d,)))
            else:
                keys(load, "face facets fluxIn range")
                require(self.flow, "Flux requires flow model")
                for nodes, N in m.integrate(load, self.active):
                    np.add.at(q, nodes, number(load["fluxIn"]) * N)
        require(not np.any(f[self.orphan]), "Load on removed node")
        return f.ravel(), q

    def supports(self, constraints):
        m = self.m
        fixed = {}
        offset = m.width if self.mech else 0
        for c in constraints:
            keys(c, "face axis value" if "face" in c else "nodes axis value")
            nodes = (
                m.boundary(c["face"])
                if "face" in c
                else indices(c["nodes"], m.n, (len(c["nodes"]),))
            )
            axis = c["axis"]
            value = number(c.get("value", 0))
            if axis == "p":
                require(self.flow, "Pressure boundary requires flow model")
                ids = offset + nodes
            else:
                require(self.mech and axis in list("xyz"[: m.d]), "Unsupported axis")
                ids = nodes * m.d + "xyz".index(axis)
            for i in ids:
                require(i not in fixed or fixed[i] == value, "Conflicting supports")
                fixed[i] = value
        for i in np.flatnonzero(self.orphan.repeat(m.d)):
            require(not fixed.get(i), "Prescribed motion of removed node")
            fixed[i] = 0
        if m.axis and self.mech:
            require(
                all(fixed.get(i * m.d) == 0 for i in np.flatnonzero(m.x[:, 0] == 0)),
                "Constrain axial symmetry line x=0",
            )
        return fixed

    def state(self, u, p, time, diagnostics, locations):
        m = self.m
        N, D, B, _ = self.centre
        U = u.reshape(m.n, m.d) if self.mech else None
        stress = strain = total = None
        if self.mech:
            strain = (B @ u[m.dofs][:, :, None])[:, :, 0]
            stress = (self.C @ strain[:, :, None])[:, :, 0]
            if self.mode == "plane_stress":
                # σzz=0 implies εzz = -ν/(1-ν) (εxx+εyy).
                nu = self.C[:, 0, 1] / self.C[:, 0, 0]
                strain[:, 2] = -nu / (1 - nu) * (strain[:, 0] + strain[:, 1])
            stress[~self.active] = 0
            strain[~self.active] = 0
            if self.flow:
                total = stress.copy()
                total[:, :3] -= (self.alpha * (p[m.e] @ N))[:, None]

        flux = (
            -self.k * (D.transpose(0, 2, 1) @ p[m.e][:, :, None])[:, :, 0]
            if self.flow
            else None
        )
        obs = []
        for point, e, w in locations:
            require(self.active[e], "Observation inside deactivated cell")
            obs.append(
                dict(
                    point=point,
                    element=e,
                    u=(w @ U[m.e[e]]).tolist() if self.mech else None,
                    pressure=float(w @ p[m.e[e]]) if self.flow else None,
                    stress=stress[e].tolist() if self.mech else None,
                )
            )
        return dict(
            time=time,
            u=U.tolist() if self.mech else None,
            pressure=p.tolist() if self.flow else None,
            stress=stress.tolist() if self.mech else None,
            strain=strain.tolist() if self.mech else None,
            totalStress=total.tolist() if total is not None else None,
            inactive=np.flatnonzero(~self.active).tolist(),
            flux=flux.tolist() if self.flow else None,
            observations=obs,
            **diagnostics,
        )


class Reduced:
    def __init__(self, A, supports):
        self.A = A.tocsr()
        self.fixed = np.zeros(A.shape[0])
        self.free = np.ones(len(self.fixed), bool)
        for i, v in supports.items():
            self.fixed[i] = v
            self.free[i] = False
        require(len(supports) or np.all(A.diagonal() > 0), "Singular model")
        self.offset = self.A @ self.fixed
        if self.free.any():
            reduced = self.A[self.free, :][:, self.free]
            require(np.all(reduced.diagonal() > 0), "Nonpositive diagonal")
            self.scale = 1 / np.sqrt(reduced.diagonal())
            D = diags(self.scale)
            self.lu = splu((D @ reduced @ D).tocsc())
            piv = abs(self.lu.U.diagonal())
            require(piv.min() > 1e-12 * piv.max(), "Singular or ill-conditioned model")

    def solve(self, f):
        v = self.fixed.copy()
        if self.free.any():
            v[self.free] = self.scale * self.lu.solve(
                self.scale * (f - self.offset)[self.free]
            )
        r = self.A @ v - f
        require(np.isfinite(v).all() and np.isfinite(r).all(), "Nonfinite solution")
        return v, r


def residual(error, scale):
    value = float(
        np.max(np.abs(error), initial=0) / max(1e-20, np.max(np.abs(scale), initial=0))
    )
    require(value <= 1e-7, "Equilibrium residual exceeds tolerance")
    return value
