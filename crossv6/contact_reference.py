"""Independent rigid strip footing reference in SI. No GeoFlow assembly or solver imports.

A smooth rigid strip of half-width b is pressed by w into the top of an elastic plane
strain layer. The base is on rollers (u_y = 0) and both sides on rollers (u_x = 0). Under
the strip u_y = -w and u_x is free, which is the frictionless bilateral idealisation.
The footing resultant is the sum of vertical reactions over all constrained footing DOFs
of quadratic triangles (scikit-fem ElementTriP2) on a power-graded tensor mesh.
"""

import numpy as np
from scipy.sparse.linalg import spsolve
from skfem import Basis, ElementTriP2, ElementVector, MeshTri, asm
from skfem.models.elasticity import lame_parameters, linear_elasticity


def _segment(a, b, n, beta, toward):
    s = (np.arange(n + 1) / n) ** beta
    return a + (b - a) * s if toward == "a" else b - (b - a) * s[::-1]


def axes(width, height, centre, half, n, beta):
    """Coordinates graded by (i/n)**beta toward both footing edges and the surface."""
    left, right = centre - half, centre + half
    if not (0 <= left < right <= width and half > 0):
        raise ValueError("Footing must lie inside the layer")
    parts = [
        _segment(left, centre, n, beta, "a"),
        _segment(centre, right, n, beta, "b"),
    ]
    if left > 0:
        parts.insert(0, _segment(0, left, n, beta, "b"))
    if right < width:
        parts.append(_segment(right, width, n, beta, "a"))
    x = np.concatenate(parts)
    return np.unique(np.round(x, 15)), _segment(0, height, n, beta, "b")


def footing(width, height, centre, half, E, nu, w, n, beta=2.0):
    """Return the resultant (N per metre) and diagnostics for one P2 mesh."""
    x, y = axes(width, height, centre, half, n, beta)
    mesh = MeshTri.init_tensor(x, y)
    basis = Basis(mesh, ElementVector(ElementTriP2()))
    K = asm(linear_elasticity(*lame_parameters(E, nu)), basis)
    tol = 1e-12 * max(width, height)
    bottom = basis.get_dofs(lambda p: np.abs(p[1]) < tol)
    sides = basis.get_dofs(lambda p: (np.abs(p[0]) < tol) | (np.abs(p[0] - width) < tol))
    under = basis.get_dofs(
        lambda p: (np.abs(p[1] - height) < tol)
        & (p[0] > centre - half - tol)
        & (p[0] < centre + half + tol)
    )
    uy_bottom = bottom.nodal["u^2"].tolist() + bottom.facet["u^2"].tolist()
    ux_sides = sides.nodal["u^1"].tolist() + sides.facet["u^1"].tolist()
    uy_under = under.nodal["u^2"].tolist() + under.facet["u^2"].tolist()
    fixed = np.unique(np.r_[uy_bottom, ux_sides, uy_under]).astype(int)
    u = np.zeros(basis.N)
    u[uy_under] = -w
    free = np.setdiff1d(np.arange(basis.N), fixed)
    rhs = -K[free][:, fixed] @ u[fixed]
    u[free] = spsolve(K[free][:, free].tocsc(), rhs)
    r = K @ u
    residual = np.abs(r[free]).max() / max(np.abs(K).dot(np.abs(u)).max(), 1e-20)
    load = -r[uy_under]
    return dict(
        resultant=float(load.sum()),
        elements=int(mesh.t.shape[1]),
        dofs=int(basis.N),
        relativeResidual=float(residual),
        verticalBalance=float(r[uy_bottom].sum() + r[uy_under].sum()),
    )
