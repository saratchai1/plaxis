"""Independent scikit-fem assembly for a quarter square punch, SI units."""

import numpy as np
from scipy.sparse.linalg import splu, spsolve
from skfem import Basis, ElementHex1, ElementHex2, ElementVector, MeshHex, asm
from skfem.models.elasticity import lame_parameters, linear_elasticity


def reference(x, y, stick, shear=None, quadratic=False, coulomb=False):
    mesh = MeshHex.init_tensor(x, y, x)
    element = ElementHex2() if quadratic else ElementHex1()
    basis = Basis(mesh, ElementVector(element), intorder=4 if quadratic else 2)
    K = asm(linear_elasticity(*lame_parameters(20e6, 0.25)), basis)
    dx, dy, dz = basis.split_indices()
    a, b, c = basis.doflocs[:, dx]
    patch = (b == 2) & (a <= 0.5) & (c <= 0.5)
    fixed = np.r_[
        dx[(a == 0) | (a == x[-1])], dz[(c == 0) | (c == x[-1])], dy[b == 0], dy[patch]
    ]
    if stick:
        fixed = np.r_[fixed, dx[patch], dz[patch]]
    free = np.setdiff1d(np.arange(basis.N), fixed)
    u = np.zeros(basis.N)
    u[dy[patch]] = -0.003
    force = np.zeros(basis.N)
    # Sort geometrically by z then x, independent of scikit-fem node numbering.
    ids = np.flatnonzero(patch)
    ids = ids[np.lexsort((a[ids], c[ids]))]
    if shear is not None:
        force[dx[ids]], force[dz[ids]] = shear.T
    if coulomb:
        if stick or shear is not None:
            raise ValueError("Choose exactly one shear boundary condition")
        # Solve for shear directly on the reference mesh, with no production loads.
        lu = splu(K[free][:, free].tocsc(), permc_spec="MMD_AT_PLUS_A")
        offsets = (K @ u)[free]
        tangents = np.column_stack((dx[ids], dz[ids]))
        scale = 0.2 * K.diagonal()[tangents].min(axis=1)
        for _ in range(1500):
            u[free] = lu.solve(force[free] - offsets)
            cap = 0.1 * np.maximum(0, -(K @ u)[dy[ids]])
            shear = force[tangents]
            trial = shear - scale[:, None] * u[tangents]
            norm = np.linalg.norm(trial, axis=1)
            new = trial * (cap / np.maximum(np.maximum(cap, norm), 1e-30))[:, None]
            if np.max(abs(new - shear) / scale[:, None]) <= 1e-12:
                break
            force[tangents] = new
        else:
            raise ValueError("Reference friction did not converge")
    else:
        u[free] = spsolve(K[free][:, free].tocsc(), (force - K @ u)[free])
    r = K @ u - force
    load = -r[dy[patch]]
    if (
        not np.isfinite(r).all()
        or load.min() <= 0
        or abs(r[free]).max() > 1e-10 * load.sum()
        or abs(load.sum() - r[dy[b == 0]].sum()) > 1e-9 * load.sum()
    ):
        raise ValueError("Invalid bilateral square reference")
    if shear is not None:
        slip = np.column_stack((u[dx[ids]], u[dz[ids]]))
        # Independent maximum dissipation check on each node.
        cap = -0.1 * r[dy[ids]]
        work = (shear * slip).sum(axis=1)
        if np.any(np.linalg.norm(shear, axis=1) > cap + 1e-6) or np.any(
            abs(work + cap * np.linalg.norm(slip, axis=1)) > cap * 1e-10
        ):
            raise ValueError("Independent Coulomb replay failed")
    return float(4 * load.sum())


def full_stiffness(x, y):
    """Independent H8 internal forces, reordered by (z, y, x, component)."""
    mesh = MeshHex.init_tensor(np.array(x), np.array(y), np.array(x))
    basis = Basis(mesh, ElementVector(ElementHex1()), intorder=2)
    K = asm(linear_elasticity(*lame_parameters(20e6, 0.25)), basis)
    ids = basis.nodal_dofs[:, np.lexsort(mesh.p)].T.ravel()
    return K[ids][:, ids]


def tilted_smooth(x, y, slope, depth=0.0015):
    """Independent frictionless contact via successive Dirichlet active sets."""
    K = full_stiffness(x, y)
    z, b, a = (field.ravel() for field in np.meshgrid(x, y, x, indexing="ij"))
    fixed = np.column_stack((abs(a) == 2, b == 0, abs(z) == 2)).ravel()
    patch = (b == 2) & (abs(a) <= 0.5) & (abs(z) <= 0.5)
    normal = np.flatnonzero(patch) * 3 + 1
    ceiling = -depth - slope * a[patch]
    closed = ceiling < 0
    for _ in range(40):
        free = ~fixed
        free[normal[closed]] = False
        u = np.zeros(K.shape[0])
        u[normal[closed]] = ceiling[closed]
        u[free] = spsolve(K[free][:, free].tocsc(), -(K @ u)[free])
        r = K @ u
        gap = ceiling - u[normal]
        force = -r[normal]
        if not np.isfinite(r).all() or abs(r[free]).max() > 1e-6:
            raise ValueError("Invalid independent equilibrium")
        updated = (closed & (force >= -1e-7)) | (gap < -1e-11)
        if np.array_equal(closed, updated):
            return force, gap
        closed = updated
    raise ValueError("Independent tilted contact did not converge")
