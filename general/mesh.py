"""Q4/H8 shape functions, boundary topology and point evaluation."""

from collections import defaultdict
from itertools import product
from math import prod
import numpy as np


def require(condition, text):
    if not condition:
        raise ValueError(text)


def keys(o, allowed):
    require(isinstance(o, dict), "Expected object")
    extra = set(o) - set(allowed.split())
    require(not extra, f"Unknown fields {sorted(extra)}")


def no_bool(arg):
    if isinstance(arg, (list, tuple)):
        return all(no_bool(v) for v in arg)
    return not isinstance(arg, (bool, np.bool_))


def array(arg, shape):
    require(no_bool(arg), "Boolean is not numeric")
    a = np.asarray(arg)
    require(
        a.shape == shape and a.dtype.kind in "if" and np.isfinite(a).all(),
        f"Expected finite numbers of shape {shape}",
    )
    return a.astype(float)


def number(arg, positive=False):
    require(
        type(arg) in (float, int) and np.isfinite(arg) and (not positive or arg > 0),
        "Invalid scalar",
    )
    return float(arg)


def indices(arg, n, shape=None):
    require(no_bool(arg), "Boolean index")
    a = np.asarray(arg)
    require(
        a.dtype.kind == "i"
        and a.size
        and (shape is None or a.shape == shape)
        and a.min() >= 0
        and a.max() < n,
        "Invalid indices",
    )
    return a


def signs(d):
    return (
        np.array([[-1, -1], [1, -1], [1, 1], [-1, 1]])
        if d == 2
        else np.array([[x, y, z] for z in (-1, 1) for x, y in signs(2)])
    )


def shape(local, sign):
    a = (1 + sign * local) / 2
    return a.prod(1), np.stack(
        [
            sign[:, i] / 2 * np.delete(a, i, axis=1).prod(1)
            for i in range(sign.shape[1])
        ],
        axis=1,
    )


def quadrature(d):
    return product([-1 / np.sqrt(3), 1 / np.sqrt(3)], repeat=d)


class Mesh:
    def __init__(self, spec, mode, count):
        require(
            mode in ("3d", "plane_stress", "plane_strain", "axisymmetric"),
            "Unsupported mode",
        )
        d = self.d = 3 if mode == "3d" else 2
        self.axis = mode == "axisymmetric"
        self.sign = sign = signs(d)
        names = ["left", "right", "bottom", "top", "front", "back"][: 2 * d]
        self.facets = defaultdict(list)
        self.faces = {}
        element_limit = 10000 if d == 2 else 3000
        if "size" in spec or "axes" in spec:
            if "axes" in spec:
                keys(spec, "axes layerIds")
                source = spec["axes"]
                require(
                    isinstance(source, list)
                    and len(source) == d
                    and all(
                        isinstance(axis, list) and 2 <= len(axis) <= 5001
                        for axis in source
                    ),
                    "Expected one coordinate vector per dimension",
                )
                axes = [array(axis, (len(axis),)) for axis in source]
                spacing = [np.diff(axis) for axis in axes]
                require(
                    all(np.isfinite(ds).all() and ds.min() > 0 for ds in spacing),
                    "Coordinate axes must increase strictly",
                )
                cells = np.array([len(ds) for ds in spacing])
            else:
                keys(spec, "size cells origin top layerIds")
                size = array(spec["size"], (d,))
                low = array(spec.get("origin", [0] * d), (d,))
                cells = indices(spec["cells"], 5001, (d,))
                require(size.min() > 0, "Check mesh dimensions")
                axes = [
                    np.linspace(a, a + s, n + 1) for a, s, n in zip(low, size, cells)
                ]
            require(
                cells.min() >= 1
                and prod(map(int, cells)) <= element_limit
                and prod(int(i) + 1 for i in cells) * d <= 40000,
                "Check mesh dimensions",
            )
            x = np.array([idx[::-1] for idx in product(*axes[::-1])])
            idx = np.indices(tuple(cells[::-1] + 1))[::-1].reshape(d, -1).T
            if "top" in spec:
                top = array(spec["top"], (cells[0] + 1,))
                require(np.min(top) > low[1], "Surface must be above base")
                x[:, 1] = low[1] + (top[idx[:, 0]] - low[1]) * idx[:, 1] / cells[1]
            stride = np.cumprod(np.r_[1, cells[:-1] + 1])
            base = idx[(idx < cells).all(1)]
            conn = base @ stride
            conn = conn[:, None] + ((1 + sign) // 2 @ stride)
            layers = indices(spec.get("layerIds", [0] * cells[1]), count, (cells[1],))
            mids = layers[base[:, 1]]
            for i, name in enumerate(names):
                axis = i // 2
                self.faces[name] = np.flatnonzero(idx[:, axis] == cells[axis] * (i % 2))
        else:
            keys(spec, "nodes elements materialIds")
            n = len(spec["nodes"])
            ne = len(spec["elements"])
            require(
                0 < n * d <= 40000 and 0 < ne <= element_limit, "Mesh resource limit"
            )
            x = array(spec["nodes"], (n, d))
            conn = indices(spec["elements"], n, (ne, 2**d))
            mids = indices(spec.get("materialIds", [0] * ne), count, (ne,))
            for i, name in enumerate(names):
                xx = x[:, i // 2]
                self.faces[name] = np.flatnonzero(
                    xx == (xx.max() if i % 2 else xx.min())
                )
        require(
            len(conn) <= (10000 if d == 2 else 3000) and len(x) * d <= 40000,
            "Mesh resource limit",
        )
        require(
            np.all(np.diff(np.sort(conn, axis=1), axis=1) > 0), "Repeated node in cell"
        )
        require(
            len(np.unique(conn)) == len(x)
            and len(np.unique(np.sort(conn, 1), axis=0)) == len(conn),
            "Detached nodes or duplicate elements",
        )
        require(not self.axis or x[:, 0].min() >= 0, "Negative radius")
        self.x, self.e, self.m = x, conn, mids
        self.X = x[conn]
        self.n = len(x)
        self.ne = len(conn)
        self.width = d * len(x)
        self.dofs = (conn[:, :, None] * d + np.arange(d)).reshape(self.ne, -1)
        self.names = names
        self.sides = {}
        for i, side in enumerate(names):
            slots = np.flatnonzero(sign[:, i // 2] == 2 * (i % 2) - 1)
            self.sides[side] = slots
            for name, nodes in self.faces.items():
                matched = np.flatnonzero(np.isin(conn[:, slots], nodes).all(1))
                if len(matched):
                    self.facets[name].append((side, matched))
        # Reject folded corners even when integration stations have positive Jacobians.
        for s in sign:
            self.jacobian(s)

    def jacobian(self, point):
        N, D = shape(point, self.sign)
        J = self.X.transpose(0, 2, 1) @ D
        det = np.linalg.det(J)
        require(
            np.all(det > 1e-12 * np.linalg.norm(J, axis=(1, 2)) ** self.d),
            "Inverted or degenerate cell",
        )
        return N, D, J, det

    def station(self, point):
        N, D, J, det = self.jacobian(point)
        grad = D @ np.linalg.inv(J)
        B = np.zeros((self.ne, 6, self.d * len(N)))
        for i in range(self.d):
            B[:, i, i :: self.d] = grad[:, :, i]
        for k, (i, j) in enumerate([(0, 1), (1, 2), (0, 2)], 3):
            if j < self.d:
                B[:, k, i :: self.d] = grad[:, :, j]
                B[:, k, j :: self.d] = grad[:, :, i]
        if self.axis:
            r = self.X[:, :, 0] @ N
            det *= 2 * np.pi * r
            B[:, 2, ::2] = N / r[:, None]
        return N, grad, B, det

    def boundary(self, face):
        require(face in self.faces and self.facets[face], "Unknown or empty boundary")
        return self.faces[face]

    def integrate(self, load, active):
        if "facets" in load:
            require(
                "face" not in load and "range" not in load,
                "Specify either facets or face",
            )
            facets = load["facets"]
            require(
                isinstance(facets, list)
                and 0 < len(facets) <= self.ne * len(self.names),
                "Invalid facet count",
            )
            selected = defaultdict(list)
            used = set()
            for item in facets:
                keys(item, "element side")
                side = item["side"]
                e = item["element"]
                require(
                    side in self.sides and type(e) is int and 0 <= e < self.ne,
                    "Invalid facet",
                )
                require((e, side) not in used, "Duplicate facet")
                used.add((e, side))
                selected[side].append(e)
            batches = [(side, np.array(ids)) for side, ids in selected.items()]
        else:
            face = load["face"]
            self.boundary(face)
            batches = self.facets[face]
        found = False
        for side, eids in batches:
            i = self.names.index(side)
            axis = i // 2
            if "range" in load:
                low, high = array(load["range"], (2,))
                require(
                    high > low and face in ("top", "bottom"),
                    "Range applies to top and bottom only",
                )
                midpoint = self.X[eids][:, self.sides[side], 0].mean(1)
                eids = eids[(midpoint >= low) & (midpoint <= high)]
                if not eids.size:
                    continue
            require(active[eids].all(), "Load on a deactivated facet")
            found = True
            for pt in quadrature(self.d - 1):
                N, D, J, _ = self.jacobian(np.insert(pt, axis, 2 * (i % 2) - 1))
                tangent = np.delete(J[eids], axis, axis=2)
                area = np.sqrt(np.linalg.det(tangent.transpose(0, 2, 1) @ tangent))
                if self.axis:
                    area *= 2 * np.pi * (self.X[eids, :, 0] @ N)
                yield self.e[eids], area[:, None] * N
        require(found, "No selected facets")

    def locate(self, point):
        x = array(point, (self.d,))
        candidates = np.flatnonzero(
            ((self.X.min(1) - 1e-10 <= x) & (x <= self.X.max(1) + 1e-10)).all(1)
        )
        for e in candidates:
            local = np.zeros(self.d)
            for _ in range(20):
                N, D = shape(local, self.sign)
                diff = x - N @ self.X[e]
                if np.linalg.norm(diff) < 1e-10 and np.abs(local).max() <= 1 + 1e-9:
                    return int(e), N
                local += np.linalg.solve(self.X[e].T @ D, diff)
                if np.abs(local).max() > 1.1:
                    break
        raise ValueError("Observation not inside model")

    def summary(self):
        return dict(
            nodes=self.x.tolist(),
            elements=self.e.tolist(),
            materialIds=self.m.tolist(),
            type="Q4" if self.d == 2 else "H8",
        )
