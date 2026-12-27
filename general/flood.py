"""Plane-strain saturated flood-wall section with a flexible strip footing.

SI, y upward. The footing occupies a rectangular slot. Its two rigid
end faces and flexible underside exchange effective contact forces and
water pressure with the Q4 grid. The loaded cantilever is condensed exactly.
"""

import math
from itertools import pairwise

import numpy as np
from scipy.sparse import block_diag, bmat, csr_matrix, diags, hstack

from mechanics.soil import History

from .mesh import Mesh, keys, number, quadrature, require
from .poro import WATER, Coupled, peak
from .system import Reduced, sparse


def section(model, *, dense_base=False, slit=None, nested=False):
    keys(
        model,
        "units analysis layers wall mesh stages reduction staticCheck hydraulicTransfer failureSearch",
    )
    wall = model["wall"]
    keys(
        wall,
        "width depth height E area inertia baseThickness unitWeight kn kt friction baseEI",
    )
    w = {
        k: number(wall[k], True)
        for k in [
            "width",
            "depth",
            "height",
            "E",
            "area",
            "inertia",
            "baseThickness",
            "unitWeight",
            "kn",
            "kt",
            "friction",
        ]
    }
    width, d = w["width"], w["depth"]
    require(w["baseThickness"] <= d, "Footing thicker than embedment")
    spec = model["mesh"]
    keys(spec, "reach side base vertical extension splits grading")
    reach = number(spec["reach"], True)
    ns, nb, nv = (spec[k] for k in ("side", "base", "vertical"))
    base_limit = 128 if dense_base and "grading" in spec else 64
    require(
        all(type(n) is int and 1 <= n <= 64 for n in (ns, nv))
        and type(nb) is int
        and nb <= base_limit
        and nb >= 2
        and ns >= 2,
        "Invalid mesh",
    )
    layers = model["layers"]
    require(type(layers) is list and 1 <= len(layers) <= 30, "Layer count")
    depths = [0.0, d]
    mats = []
    gamma = []
    for layer in layers:
        keys(layer, "bottom saturatedWeight material")
        bottom = number(layer["bottom"], True)
        require(
            bottom > depths[-1], "Base must lie in first layer and depths must increase"
        )
        depths.append(bottom)
        gamma.append(number(layer["saturatedWeight"], True) - WATER)
        require(gamma[-1] > 0, "Submerged weight must be positive")
        mat = layer["material"]
        require(
            mat["law"] in ("soft_soil", "mohr_coulomb", "hardening_soil")
            and mat["alpha"] == 1
            and mat.get("psi", 0) == 0,
            "Use MC, HS or Soft Soil with alpha=1 and zero dilation",
        )
        if mat["law"] == "hardening_soil":
            require(
                not model.get("reduction") and "failureSearch" not in model,
                "HS wall supports service and static checks only",
            )
        mats.append(mat)
    if any("tensileStrength" in mat for mat in mats):
        require(
            not model.get("staticCheck")
            and not any(stage.get("staticCheck") for stage in model["stages"]),
            "Static envelope does not implement the tensile cutoff",
        )
    if "grading" not in spec:
        require((2 * ns + nb) * nv * (len(layers) + 1) <= 1500, "Wall mesh limit")
    off = reach * np.linspace(0, 1, ns + 1)[1:] ** 2
    if "grading" in spec:
        # Stretch spacing away from both footing corners and the underside.
        grade = spec["grading"]
        keys(grade, "faces below refine")
        faces, below = grade["faces"], grade["below"]
        require(
            all(type(i) is int and 2 <= i <= 64 for i in (faces, below))
            and "extension" not in spec
            and "splits" not in spec,
            "Invalid graded mesh",
        )
        require(
            (2 * ns + nb) * (faces + below + nv * (len(layers) - 1)) <= 9800,
            "Graded mesh limit",
        )
        off = reach * np.expm1(4 * np.arange(1, ns + 1) / ns) / np.expm1(4.0)
    if "extension" in spec:
        extension = number(spec["extension"], True)
        off = np.r_[off, reach + np.linspace(0, extension, 5)[1:]]
        ns += 4
        require((2 * ns + nb) * nv * (len(layers) + 1) <= 1500, "Extended mesh limit")
    z = [0.0]
    for a, b in pairwise(depths):
        local = np.linspace(0, 1, nv + 1)[1:]
        z.extend(a + (b - a) * (local**2 if a == d else local))
    if "grading" in spec:
        z = [
            *np.linspace(0, d, faces + 1),
            *(
                d
                + (depths[2] - d)
                * np.expm1(2.5 * np.arange(1, below + 1) / below)
                / np.expm1(2.5)
            ),
            *z[2 * nv + 1 :],
        ]
        z[faces + below] = depths[2]
        nv = faces
    splits = spec.get("grading", {}).get("refine", spec.get("splits", []))
    require(type(splits) is list and len(splits) <= 6, "Invalid refinement history")
    for step in splits:
        keys(
            step,
            "side rows base faces tip" if "grading" in spec else "side rows base faces",
        )

        def bisect(axis, selected):
            require(
                type(selected) is list
                and len(selected) < len(axis)
                and all(type(i) is int and 0 <= i < len(axis) - 1 for i in selected)
                and len(set(selected)) == len(selected),
                "Invalid split indices",
            )
            return sorted([*axis] + [(axis[i] + axis[i + 1]) / 2 for i in selected])

        require(all(type(step[k]) is bool for k in ("base", "faces")), "Split flags")
        require("extension" not in spec, "Refine without extension")
        off = np.array(bisect([0.0, *off], step["side"])[1:])
        ns = len(off)
        nb *= 2 if step["base"] else 1
        tip = step.get("tip", False)
        require(type(tip) is bool and not (tip and step["faces"]), "Invalid face split")
        # Preserve the old uniform-grid rounding for existing decks. Local
        # refinement must retain the original coordinates of all parent nodes.
        nested = nested or tip
        face = z[: nv + 1]
        if not nested:
            face = list(np.linspace(0, d, nv * (2 if step["faces"] else 1) + 1))
        elif tip or step["faces"]:
            face = bisect(face, [nv - 1] if tip else list(range(nv)))
        z = face[:-1] + bisect(z[nv:], step["rows"])
        nv = len(face) - 1
        require(
            max(ns, nv) <= 64
            and nb <= base_limit
            and (2 * ns + nb) * (len(z) - 1) <= (9800 if "grading" in spec else 1500),
            "Refined mesh limit",
        )
    x = np.r_[-off[::-1], np.linspace(0, width, nb + 1), width + off]
    ids = {}

    def node(i, j):
        return ids.setdefault((i, j), len(ids))

    cells = []
    mids = []
    for j in range(len(z) - 1):
        for i in range(len(x) - 1):
            if j < nv and ns <= i < ns + nb:
                continue
            cells.append(
                [node(i, j + 1), node(i + 1, j + 1), node(i + 1, j), node(i, j)]
            )
            mids.append(int(np.searchsorted(depths[2:], (z[j] + z[j + 1]) / 2)))
    nodes = [[x[i], -z[j]] for i, j in ids]
    if slit is not None:
        from .wall_crack import split

        require(
            type(slit) is tuple
            and len(slit) == 2
            and all(type(v) is int for v in slit)
            and 0 < slit[0] < ns
            and 0 < slit[1] <= nv
            and mats[0]["law"] == "mohr_coulomb",
            "Expected exterior crack column and depth row in MC soil",
        )
        pairs = split(nodes, cells, ids, ns + nb + slit[0], slit[1])
    m = Mesh(
        {
            "nodes": nodes,
            "elements": cells,
            "materialIds": mids,
        },
        "plane_strain",
        len(mats),
    )

    def overburden(depth):
        return sum(
            g * np.clip(depth - a, 0, b - a)
            for g, a, b in zip(gamma, [0] + depths[2:-1], depths[2:])
        )

    engine = Coupled(
        m,
        {
            "mode": "plane_strain",
            "waterLevel": 0.0,
            "law": "layered",
            "materials": mats,
        },
    )
    engine.slit = pairs if slit is not None else None
    soil = engine.soil
    # Balanced K0 reference. The supplied isotropic pc / p0 is used as OCR.
    for k, pt in enumerate(quadrature(2)):
        depth = -(m.X[:, :, 1] @ m.station(pt)[0])
        for i, sv in enumerate(overburden(depth)):
            law = soil.laws[m.m[i]]
            sh = (law.k0 if law.hs else 1 - law.sf) * sv
            if law.hs:
                q = sv - sh
                require(
                    0 <= q < law.failure(sh)
                    and law.radius(np.array([sv, sh, sh])) <= law.pc0,
                    "HS cap or shear surface below K0 state",
                )
                # Inverse hyperbolic shear surface at the prescribed K0 state.
                r = q / law.failure(sh)
                g = (
                    2
                    * q
                    / law.weight(sh)
                    * (1 / (law.ei * (1 - law.rf * r)) - 1 / law.E)
                )
                soil.hist[k, i] = History(g, 0.0)
            soil.sigma[k, i, :3] = [-sh, -sv, -sh]
            if getattr(law, "soft", False):
                p = (sv + 2 * sh) / 3 + law.shift
                eq = p + (sv - sh) ** 2 / (law.M**2 * p)
                cap = (eq - law.shift) * law.pc0 / law.p0 + law.shift
                soil.hist[k, i] = History(
                    0.0, law.hard * math.log(cap / (law.pc0 + law.shift))
                )
    soil.initial = soil.sigma.copy()
    return engine, ids, x, np.array(z), w, gamma[0]


class Footing:
    def __init__(self, model, engine, ids, x, z, w, gamma):
        self.w = w
        self.m = engine.m
        nb = int(np.count_nonzero((x >= 0) & (x <= w["width"]))) - 1
        nv = int(np.searchsorted(z, w["depth"]))
        ns = (len(x) - nb - 1) // 2
        self.b = nb
        self.length = L = w["width"] / nb
        self.size = 3 * (nb + 1)
        self.K = np.zeros((self.size, self.size))
        self.gravity = np.zeros(self.size)
        self.surcharge = 0.0
        self.water = np.zeros(self.size)
        d = w["depth"]
        EI = number(
            model["wall"].get("baseEI", w["E"] * w["baseThickness"] ** 3 / 12), True
        )
        EA = w["E"] * w["baseThickness"]
        self.beam = (
            EI
            / L**3
            * np.array(
                [
                    [12, 6 * L, -12, 6 * L],
                    [6 * L, 4 * L * L, -6 * L, 2 * L * L],
                    [-12, -6 * L, 12, -6 * L],
                    [6 * L, 2 * L * L, -6 * L, 4 * L * L],
                ]
            )
        )
        self.uniform = L / 2 * np.array([1, L / 6, 1, -L / 6])
        # Concrete and soil cover replace the excavated soil. Stem weight
        # above ground acts at the left end of the footing.
        self.net = (w["unitWeight"] - WATER - gamma) * w["baseThickness"]
        self.gravity[1] = -w["area"] * w["unitWeight"] * w["height"]
        for i in range(nb):
            a = np.array([0, 3]) + 3 * i
            b = np.array([1, 2, 4, 5]) + 3 * i
            self.K[np.ix_(a, a)] += EA / L * np.array([[1, -1], [-1, 1]])
            self.K[np.ix_(b, b)] += self.beam
            self.gravity[b] -= self.net * self.uniform
            self.water[b] -= WATER * self.uniform
        self.K = csr_matrix(self.K)
        # Relative motion measured from plate to soil, positive closure.
        normals = []
        tangents = []
        weights = []
        nodes = []
        initial = []

        def pair(node, i, y, normal, weight, n0):
            for rows, (a, b) in (
                (normals, normal),
                (tangents, (-normal[1], normal[0])),
            ):
                r = np.zeros(self.m.width + self.size)
                r[2 * node : 2 * node + 2] = a, b
                j = self.m.width + 3 * i
                r[j : j + 3] = [-a, -b, a * y]
                rows.append(r)
            weights.append(weight)
            nodes.append(node)
            initial.append(n0)

        for i in range(nb + 1):
            pair(
                ids[ns + i, nv],
                i,
                0,
                (0, 1),
                L * (0.5 if i in (0, nb) else 1),
                gamma * d,
            )
        self.face_lengths = np.diff(z[: nv + 1])
        face_weights = (
            np.r_[0.0, self.face_lengths] + np.r_[self.face_lengths, 0.0]
        ) / 2
        if not any(
            step.get("tip")
            for step in model["mesh"].get("grading", {}).get("refine", [])
        ):
            self.face_lengths[:] = d / nv
            face_weights[:] = d / nv
            face_weights[[0, -1]] *= 0.5
        for i, n in [(0, 1), (nb, -1)]:
            for j in range(nv + 1):
                pair(
                    ids[ns + i, j],
                    i,
                    d - z[j],
                    (n, 0),
                    face_weights[j],
                    (
                        engine.soil.laws[0].k0
                        if engine.soil.laws[0].hs
                        else 1 - engine.soil.laws[0].sf
                    )
                    * gamma
                    * z[j],
                )
        self.N, self.T = csr_matrix(normals), csr_matrix(tangents)
        self.wt = np.array(weights)
        self.initial = np.array(initial)
        self.slip = np.zeros_like(self.initial)
        self.H = csr_matrix(
            (self.wt, (nodes, np.arange(len(nodes)))), shape=(self.m.n, len(nodes))
        )
        self.nodes = np.asarray(nodes)
        extra = 4 if "extension" in model["mesh"] else 0
        self.top = [ids[i, 0] for i in range(ns + nb, len(x) - extra)]
        self.left = [ids[i, 0] for i in range(extra, ns + 1)]

        def surface(nodes):
            result = np.zeros(self.m.width)
            for a, b in pairwise(nodes):
                result[[2 * a + 1, 2 * b + 1]] -= (
                    WATER * (self.m.x[b, 0] - self.m.x[a, 0]) / 2
                )
            return result

        self.surface = surface(self.top)
        self.inside = surface(self.left)
        self.transfer = model.get("hydraulicTransfer", "lumped")
        require(self.transfer in ("consistent", "lumped"), "Unknown hydraulic transfer")
        self.U = self.H @ self.N
        if self.transfer == "consistent":
            self.U = self.pressure_work(nv)

    def pressure_work(self, nv):
        # Integrate pressure times relative normal displacement. P1 soil and
        # pressure traces, cubic Hermite plate, rigid vertical end faces.
        rows, cols, vals = [], [], []
        points, weights = np.polynomial.legendre.leggauss(3)
        for start, count, L in [
            (0, self.b, self.length),
            (self.b + 1, nv, self.w["depth"] / nv),
            (self.b + nv + 2, nv, self.w["depth"] / nv),
        ]:
            for j in range(count):
                if start:
                    L = self.face_lengths[j]
                i = start + j
                trace = self.N[i : i + 2].toarray()
                for t, wt in zip((points + 1) / 2, weights * L / 2, strict=True):
                    shape = np.array([1 - t, t])
                    row = shape @ trace
                    if start == 0:
                        k = self.m.width + 3 * j
                        row[k + 1 : k + 6] = [
                            -((1 - t) ** 2) * (1 + 2 * t),
                            -L * t * (1 - t) ** 2,
                            0.0,
                            -t * t * (3 - 2 * t),
                            L * t * t * (1 - t),
                        ]
                    use = np.flatnonzero(row)
                    for node, v in zip(self.nodes[i : i + 2], shape, strict=True):
                        rows.extend([node] * len(use))
                        cols.extend(use)
                        vals.extend(row[use] * v * wt)
        return csr_matrix(
            (vals, (rows, cols)), shape=(self.m.n, self.m.width + self.size)
        )

    def relative(self, a):
        """Keep rigid coordinates at node zero and store deformation elsewhere."""
        q = a.reshape(-1, 3).copy()
        q[1:] -= q[0]
        q[1:, 1] -= self.length * np.arange(1, self.b + 1) * a[2]
        return q.ravel()

    def physical(self, q):
        a = q.reshape(-1, 3).copy()
        a[1:] += a[0]
        a[1:, 1] += self.length * np.arange(1, self.b + 1) * q[2]
        return a.ravel()

    def stem(self, h):
        d = self.w["depth"]
        H = d + self.w["height"]
        V = WATER * h**2 / 2
        M = V * (d + h / 3)
        flex = V * (H * d * (d + h / 3) - (H + d + h / 3) * d * d / 2 + d**3 / 3)
        flex += WATER / 6 * ((H - d - h) * h**4 / 4 + h**5 / 5)
        return np.array([V, M, flex])

    def load(self, h, g, inside=0.0):
        V, M, _ = self.stem(h) - self.stem(inside)
        # The heel and its cover are on the exterior (right) side.
        f = g * self.gravity + (h + self.surcharge / WATER) * self.water
        f[0] -= V
        f[2] += M
        return np.r_[
            (h + self.surcharge / WATER) * self.surface + inside * self.inside, f
        ]

    def contact(self, u, tangent, factor=1.0, *, lag_capacity=False):
        w = self.w
        kn, kt, mu = w["kn"], w["kt"], w["friction"] / factor
        raw = self.initial + kn * (self.N @ u)
        normal = np.maximum(0, raw)
        rel = self.T @ u
        trial = kt * (rel - self.slip)
        shear = np.clip(trial, -mu * normal, mu * normal)
        force = self.N.T @ (self.wt * (normal - self.initial)) + self.T.T @ (
            self.wt * shear
        )
        K = None
        if tangent:
            slide = np.abs(trial) > mu * normal
            D = diags(self.wt * kn * (raw > 0)) @ self.N
            K = self.N.T @ D + self.T.T @ (
                diags((0.0 if lag_capacity else mu) * np.sign(trial) * slide) @ D
                + diags(self.wt * kt * (~slide) * (raw > 0)) @ self.T
            )
        return force, K, rel - shear / kt, normal, shear

    def outputs(self, u, h, g, inside=0.0, pressure=None):
        a = u[-self.size :]
        d = self.w["depth"]
        H = d + self.w["height"]
        V, M, flex = self.stem(h) - self.stem(inside)
        ux = a[0] - H * a[2] - flex / (self.w["E"] * self.w["inertia"])
        end = []
        for i in range(self.b):
            b = np.array([1, 2, 4, 5]) + 3 * i
            forces = (
                self.beam @ a[b]
                + (g * self.net + h * WATER + self.surcharge) * self.uniform
            )
            if pressure is not None and self.transfer == "consistent":
                # Consistent upward load from the linear underside pressure.
                L = self.length
                pl, pr = pressure[self.nodes[i : i + 2]]
                forces -= (
                    L
                    / 60
                    * np.array(
                        [
                            21 * pl + 9 * pr,
                            L * (3 * pl + 2 * pr),
                            9 * pl + 21 * pr,
                            -L * (2 * pl + 3 * pr),
                        ]
                    )
                )
            end.append(forces)
        return {
            "crestUx": float(ux),
            "stemMoment": float(M),
            "stemShear": float(V),
            "baseEndForces": np.array(end).tolist(),
            "baseDisplacements": a.reshape(-1, 3).tolist(),
        }


def darcy(m, k, p):
    grad = m.station(np.zeros(2))[1]
    return -k * np.einsum("eni,en->ei", grad, p[m.e])


class WallSystem:
    def __init__(self, model, *, relative_beam=False, slit=None, nested=False):
        engine, *args = section(
            model, dense_base=relative_beam, slit=slit, nested=nested
        )
        self.base = Footing(model, engine, *args)
        self.m, self.soil, self.s = engine.m, engine.soil, engine.flow
        self.n = self.m.width + self.base.size
        self.crack = None
        if slit is not None:
            from .wall_crack import FloodCrack

            self.crack = FloodCrack(self, engine.slit, args[-1])
            # The tributary half-span to the right loads the duplicate node.
            a, b = engine.slit[0]
            next_node = self.base.top[self.base.top.index(a) + 1]
            half = WATER * (self.m.x[next_node, 0] - self.m.x[a, 0]) / 2
            self.base.surface[2 * a + 1] += half
            self.base.surface[2 * b + 1] -= half
        self.u = np.zeros(self.n)
        self.beam_state = np.zeros(self.base.size) if relative_beam else None
        self.p = np.zeros(self.m.n)
        self.Q = (
            hstack([self.s.Q, csr_matrix((self.m.n, self.base.size))]) - self.base.U
        )
        self.Q = self.Q.tocsr()
        self.fixed = self.s.supports(
            [
                {"face": "left", "axis": "x"},
                {"face": "right", "axis": "x"},
                {"face": "bottom", "axis": "y"},
            ]
        )
        self.water = 0.0
        self.input = 0.0
        self.jump = None  # Optional offline displacement-gradient stabilization.

    def step(
        self,
        h,
        g,
        dt,
        factor=1.0,
        inside=0.0,
        stability=False,
        aquifer=None,
        *,
        robust=False,
        subdivide=False,
        window=1,
        max_iterations=None,
    ):
        m, s, soil, n, b = self.m, self.s, self.soil, self.n, self.base
        force = b.load(h, g, inside)
        bc = self.fixed.copy()
        bottom = np.flatnonzero(m.x[:, 1] == m.x[:, 1].min())
        if dt and aquifer is not None:
            bc.update({n + i: aquifer * WATER for i in bottom})
        if dt:
            bc.update({n + i: inside * WATER for i in b.left})
            bc.update({n + i: h * WATER for i in b.top})
        else:
            bc.update({n + i: v for i, v in enumerate(self.p)})
        crack = self.crack
        if crack:
            require(np.isfinite(h) and 0 <= h <= b.w["height"], "Invalid crack head")
            if dt:
                bc.update({n + i: h * WATER for i in crack.nodes})
            else:
                require(
                    np.allclose(self.p[crack.nodes], h * WATER, rtol=0, atol=1e-8),
                    "Frozen crack head mismatch",
                )
        x = np.r_[self.u, self.p]
        free = np.ones(len(x), bool)
        for i, v in bc.items():
            x[i], free[i] = v, False
        D = s.S + dt * s.H

        beam = slice(m.width, n)
        relative = self.beam_state is not None
        if relative:
            x[beam] = self.beam_state

        def residual(y, tangent):
            u, p = y[:n], y[n:]
            elastic = u[beam]
            if relative:
                # Keep the linear solve in physical DOFs. Accumulate increments
                # separately to avoid subtracting large rigid translations.
                u = u.copy()
                u[beam] = b.physical(elastic)
                elastic = elastic.copy()
                elastic[:3] = 0.0
            f, stress, yielded, K = soil.evaluate(u[: m.width], tangent)
            c, k, slip, normal, shear = b.contact(u, tangent, factor)
            if crack:
                extra, C = crack.contact(u, h, tangent)
                c += extra
                if tangent:
                    k = k + C
            ru = np.r_[f, b.K @ elastic] + c - self.Q.T @ p - force
            if self.jump is not None:
                ru[: m.width] += self.jump @ u[: m.width]
            rp = self.Q @ (u - self.u) + s.S @ (p - self.p) + dt * (s.H @ p)
            A = None
            if tangent:
                mat = sparse(K, m.dofs, m.dofs, m.width, m.width)
                if self.jump is not None:
                    mat = mat + self.jump
                A = bmat(
                    [[block_diag((mat, b.K)) + k, -self.Q.T], [self.Q, D]], format="csr"
                )
            require(
                np.isfinite(ru).all() and np.isfinite(rp).all(),
                "Nonfinite wall residual",
            )
            return np.r_[ru, rp], A, stress, yielded, slip, normal, shear

        require(type(window) is int and 1 <= window <= 8, "Invalid residual window")
        path = []
        attempts = []
        cap = max_iterations if max_iterations is not None else (60 if robust else 40)
        require(type(cap) is int and 1 <= cap <= 120, "Invalid Newton iteration limit")
        for it in range(cap):
            r, A, stress, yielded, slip, normal, shear = residual(x, True)
            if it == 0:
                F = max(1.0, peak(force), peak(r[:n]))
                W = max(
                    1e-9,
                    F * b.w["width"] / soil.laws[0].E,
                    peak(r[n:]),
                    peak(self.Q @ self.u),
                    peak(s.S @ self.p),
                )

            def norm(v, F=F, W=W):
                return max(peak(v[:n][free[:n]]) / F, peak(v[n:][free[n:]]) / W)

            error = norm(r)
            path.append(error)
            if error <= 1e-8:
                break
            if subdivide and len(path) >= 5 and error >= 0.95 * path[-5]:
                raise ValueError(f"Slow wall correction at {error:g}")
            if (
                window > 1
                and len(path) >= 2 * window
                and min(path[-window:]) >= 0.995 * min(path[-2 * window : -window])
            ):
                raise ValueError(f"Window stagnation at {error:g}")
            if window == 1 and robust and len(path) >= 9 and error >= 0.99 * path[-9]:
                raise ValueError(f"Wall stagnation over eight iterations at {error:g}")
            # A zero tensile tangent can lose pivots on trial iterates.
            # Shift the soil search direction only, never the balance equations.
            shifts = (0.0, 1e-7, 1e-5, 1e-3, 0.01, 0.1) if robust else (0.0,)
            if window > 1 or subdivide:
                shifts = (0.0, 0.001)
            for shift in shifts:
                matrix = A
                if shift:
                    diag = np.zeros(len(x))
                    diag[: m.width] = shift * soil.laws[0].E
                    matrix = A + diags(diag)
                try:
                    delta, _ = Reduced(matrix, dict.fromkeys(bc, 0.0)).solve(-r)
                except (ValueError, RuntimeError) as exc:
                    if not robust:
                        raise
                    attempts.append(
                        {"iteration": it, "shift": shift, "reason": str(exc)}
                    )
                    continue
                if relative:
                    delta[beam] = b.relative(delta[beam])
                for j in range(6 if subdivide or window > 1 else 15):
                    trial = x + delta * (0.5**j)
                    try:
                        new = norm(residual(trial, False)[0])
                    except (ValueError, FloatingPointError):
                        continue
                    if new < max(path[-window:]):
                        if shift:
                            attempts.append(
                                {
                                    "iteration": it,
                                    "shift": shift,
                                    "improved": float(new),
                                }
                            )
                        x = trial
                        break
                else:
                    attempts.append(
                        {"iteration": it, "shift": shift, "reason": "line search"}
                    )
                    continue
                break
            else:
                raise ValueError(f"Wall line search failed at {error:g}")
        else:
            raise ValueError(f"Wall iteration limit at {error:g}")
        u, p = x[:n], x[n:]
        if relative:
            q = u[beam].copy()
            u[beam] = b.physical(q)
        details = crack.describe(u, self.u, h) if crack else None
        ledger = None
        if dt:
            change = float(
                (self.Q @ (u - self.u)).sum() + s.integratedStorage @ (p - self.p)
            )
            out = -float(r[n:][b.left].sum())
            inlet = float(r[n:][b.top].sum())
            if crack:
                # Count the duplicate top node with the slit, original with the surface.
                extra = float(r[n:][np.setdiff1d(crack.nodes, b.top)].sum())
                inlet += extra
            deep = float(r[n:][bottom].sum()) if aquifer is not None else 0.0
            require(
                abs(change - inlet + out - deep) <= 1e-8 * m.n * W, "Wall water balance"
            )
            self.water += change
            self.input += inlet - out + deep
            ledger = {
                "change": change,
                "rightIn": inlet,
                "leftOut": out,
                "error": change - inlet + out - deep,
                "bottomIn": deep,
                "cumulativeError": self.water - self.input,
            }
            if crack:
                ledger["rightIn"] -= extra
                ledger["slitIn"] = extra
                ledger["reservoirNet"] = inlet + deep - out + details["storageChange"]
        if stability:
            from .wall_search import work_mode

            mask = free[:n]
            # Project onto the same normalized mode before committing slip.
            contact = b.contact(u, True, factor)[1]
            plate = block_diag((csr_matrix((m.width, m.width)), b.K), format="csr")
            self.work = work_mode(
                A[:n, :n][mask][:, mask],
                parts=(contact[mask][:, mask], plate[mask][:, mask]),
            )
        soil.accept(stress, u[: m.width])
        b.slip = slip
        self.u, self.p = u, p
        if relative:
            self.beam_state = q
        return dict(
            **b.outputs(u, h, g, inside, p),
            insideHead=inside,
            bottomHead=aquifer,
            surcharge=b.surcharge,
            settlement=float(-u[m.width + 1 :: 3].mean()),
            flux=darcy(m, s.k, p).tolist(),
            plasticShear=np.hypot(soil.ep[:, :, 0] - soil.ep[:, :, 1], soil.ep[:, :, 3])
            .max(axis=0)
            .tolist(),
            baseUplift=float(-np.sum((b.U.T @ p)[m.width + 1 :: 3])),
            head=h,
            gravityFactor=g,
            iterations=path,
            **({"searchRetries": attempts} if robust else {}),
            water=ledger,
            **({"crack": details} if crack else {}),
            contactNormal=normal.tolist(),
            reaction=np.where(free[: m.width], 0.0, r[: m.width])
            .reshape(-1, 2)
            .tolist(),
            equilibriumResidual=float(peak(r[:n][free[:n]])),
            hydraulicResidual=float(peak(r[n:][free[n:]])),
            contactOpening=np.maximum(0, -(b.N @ u) - b.initial / b.w["kn"]).tolist(),
            contactPressure=(
                b.trace @ p[b.nodes] if hasattr(b, "trace") else p[b.nodes]
            ).tolist(),
            contactShear=shear.tolist(),
            contactSlip=slip.tolist(),
            excessPressure=p.tolist(),
            displacement=u[: m.width].reshape(-1, 2).tolist(),
            yieldingPoints=int(yielded.sum()),
            constitutiveResidual=float(soil.errors.max()),
            effectiveStress=np.sum(soil.weights[:, :, None] * stress, axis=0).tolist(),
        )


def weaken(trial, system, factor):
    for law, ref in zip(trial.soil.laws, system.soil.laws, strict=True):
        a = math.asin(ref.sf)
        law.sf = math.sin(math.atan(math.tan(a) / factor))
        if not getattr(law, "soft", False):
            law.limit = ref.limit * math.cos(math.asin(law.sf)) / (factor * math.cos(a))
            law.sp = 0.0


def reduction(system, h, factors, inside=0.0):
    # Frozen-pressure strength continuation on a private history copy.
    import copy

    trial = copy.deepcopy(system)
    rows = []
    for factor in factors:
        weaken(trial, system, factor)
        try:
            r = trial.step(h, 1.0, 0.0, factor, inside)
        except (ValueError, RuntimeError, FloatingPointError) as exc:
            rows.append({"factor": factor, "converged": False, "error": str(exc)})
            break
        rows.append(
            {
                "factor": factor,
                "converged": True,
                "crestUx": r["crestUx"],
                "yieldingPoints": r["yieldingPoints"],
                "residual": r["iterations"][-1],
            }
        )
    return rows


def solve(model):
    from . import result

    sys = WallSystem(model)
    stages = model["stages"]
    require(type(stages) is list and 1 <= len(stages) <= 50, "Invalid stages")
    factors = model.get("reduction", [])
    require(type(factors) is list and len(factors) <= 60, "Invalid reduction factors")
    prev = 1.0
    for factor in factors:
        require(
            number(factor) > prev, "Increasing reduction factors above one required"
        )
        prev = factor
    search = model.get("failureSearch")
    if "failureSearch" in model:
        from .wall_search import validate

        validate(search)
        require(sys.n <= 4800, "Search limited to 4800 mechanical DOFs")
    check = model.get("staticCheck", False)
    require(type(check) is bool, "Invalid staticCheck")
    old = old_inside = 0.0
    previous_bottom = None
    previous_load = 0.0
    time = 0.0
    states = []
    budget = 150000 if "grading" in model["mesh"] else 100000
    for i, stage in enumerate(stages):
        keys(
            stage,
            "duration steps head insideHead ramp staticCheck bottomHead surcharge",
        )
        load = number(stage.get("surcharge", 0.0))
        require(
            0 <= load <= 1e6 and (i or load == 0),
            "Apply positive surcharge after construction",
        )
        aq = stage.get("bottomHead")
        if aq is not None:
            aq = number(aq)
            require(
                -aq < model["layers"][-1]["bottom"] and aq <= sys.base.w["height"],
                "Invalid basal head",
            )
        steps = stage["steps"]
        h = number(stage["head"])
        inside = number(stage.get("insideHead", 0.0))
        require(
            0 <= inside <= sys.base.w["height"] and (i or inside == 0),
            "Invalid inside water depth",
        )
        ramp = stage.get("ramp", False)
        require(
            type(ramp) is bool
            and type(steps) is int
            and steps > 0
            and (len(states) + steps) * sys.m.ne <= budget
            and len(states) + steps <= 500,
            "Step limit",
        )
        require(
            0 <= h <= sys.base.w["height"] and (i or h == 0),
            "Begin with construction at zero head. Avoid overtopping",
        )
        dt = number(stage["duration"], True) / steps
        for j in range(1, steps + 1):
            left = old_inside + (inside - old_inside) * j / steps if ramp else inside
            head = old + (h - old) * j / steps if ramp else h
            require(
                np.isfinite(time + dt) and time + dt > time, "Invalid wall time step"
            )
            time += dt
            try:
                sys.base.surcharge = (
                    previous_load + (load - previous_load) * j / steps if ramp else load
                )
                state = sys.step(
                    head,
                    1.0 if i else j / steps,
                    dt,
                    inside=left,
                    aquifer=(
                        previous_bottom + (aq - previous_bottom) * j / steps
                        if ramp and previous_bottom is not None and aq is not None
                        else aq
                    ),
                    stability=search is not None
                    and i == len(stages) - 1
                    and j == steps,
                )
            except (ValueError, RuntimeError, FloatingPointError) as exc:
                raise ValueError(
                    f"Wall stage {i}, step {j}, t={time:g}: {exc}"
                ) from exc
            states.append(dict(state, time=time, stage=i))
        here = stage.get("staticCheck", check and i == len(stages) - 1)
        require(type(here) is bool, "Invalid stage staticCheck")
        if here and (h > 0 or inside > 0):
            from .wall_limit import bracket

            states[-1]["staticReduction"] = bracket(sys, h, inside)
        old, old_inside = h, inside
        previous_load = load
        previous_bottom = aq
    extra = {}
    if search is not None:
        from .wall_search import trace

        extra["failureSearch"] = trace(sys, old, old_inside, states[-1], search)
    return dict(
        result(model, sys.m, states),
        **extra,
        interface={
            "nodes": sys.base.nodes.tolist(),
            "weights": sys.base.wt.tolist(),
            "initialNormal": sys.base.initial.tolist(),
        },
        designApproval=False,
        strengthPath=reduction(sys, old, factors, old_inside) if factors else [],
        globalFS=None,
    )
