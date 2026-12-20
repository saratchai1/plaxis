"""Equal displacement elimination for static linear elasticity."""

import numpy as np
from scipy.sparse import csr_matrix
from .mesh import indices, keys, require
from .system import Reduced


class Tied:
    """Solve Tᵀ K T v = Tᵀ f and expand u = T v.

    One column of T is shared by every DOF in an equal-displacement
    group. Tied DOFs remain unconstrained in any orthogonal direction.
    """

    def __init__(self, K, fixed, mesh, groups):
        require(
            isinstance(groups, list) and 1 <= len(groups) <= mesh.width // 2,
            "Expected nonempty tie groups",
        )
        mapping = np.arange(mesh.width)
        self.K = K
        self.groups = []
        occupied = set(fixed)
        for group in groups:
            keys(group, "axis nodes")
            axis = group.get("axis")
            require(axis in list("xyz"[: mesh.d]), "Unsupported tie axis")
            nodes = group.get("nodes")
            require(
                isinstance(nodes, list) and 2 <= len(nodes) <= mesh.n,
                "Tie requires distinct nodes",
            )
            dofs = indices(nodes, mesh.n, (len(nodes),)) * mesh.d + "xyz".index(axis)
            require(
                len(set(dofs)) == len(dofs) and occupied.isdisjoint(dofs),
                "Tied DOFs must be unique, active and free of prescribed displacement",
            )
            occupied.update(dofs)
            mapping[dofs] = dofs[0]
            self.groups.append(dofs)
        _, columns = np.unique(mapping, return_inverse=True)
        self.T = csr_matrix((np.ones(mesh.width), (np.arange(mesh.width), columns)))
        self.solver = Reduced(
            self.T.T @ K @ self.T, {columns[k]: v for k, v in fixed.items()}
        )
        self.free = self.solver.free[columns]

    def solve(self, f):
        v, _ = self.solver.solve(self.T.T @ f)
        u = self.T @ v
        r = self.K @ u - f
        require(np.isfinite(r).all(), "Nonfinite group force")
        self.forces = []
        for dofs in self.groups:
            self.forces.append(r[dofs].tolist())
            # Group resultant is the work-conjugate residual of its single unknown.
            r[dofs[0]] = np.sum(r[dofs])
            r[dofs[1:]] = 0.0
        return u, r
