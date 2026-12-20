"""Independent weak forms for the fixed fixtures. No GeoFlow implementation imports."""

import numpy as np
from scipy.linalg import eigh
from scipy.sparse import diags
from scipy.sparse.linalg import splu
from skfem import (
    Basis,
    FacetBasis,
    ElementLineHermite,
    ElementLineP2,
    ElementTriP2,
    ElementTetP1,
    ElementVector,
    MeshLine,
    MeshTri,
    MeshTet,
    LinearForm,
    BilinearForm,
    asm,
)
from skfem.helpers import dd
from skfem.models.elasticity import linear_elasticity, lame_parameters
from skfem.models.poisson import laplace, mass, unit_load


class Solver:
    """Record checks on independent linear systems including constrained-value lifting."""

    def __init__(self):
        self.max_error = 0.0

    def check(self, r, scale):
        err = float(
            np.linalg.norm(r, np.inf) / max(1e-30, np.linalg.norm(scale, np.inf))
        )
        if not err < 1e-7:
            raise ArithmeticError(f"Reference equilibrium error {err}")
        self.max_error = max(self.max_error, err)

    def system(self, A, values=None):
        values = values or {}
        x = np.zeros(A.shape[0])
        free = np.ones(len(x), bool)
        for i, val in values.items():
            free[i] = False
            x[i] = val
        offset = A @ x
        B = A.tocsr()[free, :][:, free].tocsc()
        factor = splu(B)

        def solve(f):
            rhs = (f - offset)[free]
            x[free] = factor.solve(rhs)
            self.check((A @ x - f)[free], rhs)
            return x.copy()

        return solve


def static(m, s):
    """Vector P2 triangles or P1 tetrahedra with roller constraints."""
    g = m["geometry"]
    dim = len(g["size"])
    axes = [np.linspace(0, L, n + 1) for L, n in zip(g["size"], g["cells"])]
    if dim == 2:
        mesh = MeshTri.init_tensor(*axes)
        if "top" in g:
            mesh.p[1] *= np.interp(mesh.p[0], axes[0], g["top"]) / g["size"][1]
        element = ElementVector(ElementTriP2())
    else:
        mesh = MeshTet.init_tensor(*axes)
        element = ElementVector(ElementTetP1())
    basis = Basis(mesh, element)
    mat = m["materials"][0]
    K = asm(linear_elasticity(*lame_parameters(mat["E"], mat["nu"])), basis)
    D = {}
    for i, L in enumerate(g["size"]):
        c = basis.doflocs[i]
        on_face = np.isclose(c, 0)
        if i != 1:
            on_face |= np.isclose(c, L)
        for j in basis.split_indices()[i]:
            if on_face[j]:
                D[j] = 0.0
    f = np.zeros(basis.N)
    for load in m["loads"]:
        if "gravity" in load:
            f += (
                load["gravity"][1]
                * mat["rho"]
                * asm(LinearForm(lambda v, w: v[1]), basis)
            )
        else:
            a, b = load.get("range", [0, g["size"][0]])
            facets = mesh.facets_satisfying(
                lambda x: np.isclose(x[1], g["size"][1]) & (x[0] >= a) & (x[0] <= b),
                boundaries_only=True,
            )
            top = FacetBasis(mesh, element, facets=facets)
            f += load["traction"][1] * asm(LinearForm(lambda v, w: v[1]), top)
    u = s.system(K, D)(f)
    vertical, component = basis.split(u)[1]
    at = component.probes(np.array(m["observations"]).T) @ vertical
    return [at[0]], basis.N, ("T6" if dim == 2 else "Tet4")


def member(m, s):
    """Continuous Winkler integral with an independent consistent foundation matrix."""
    beam = m["kind"] == "plate"
    mesh = MeshLine(np.linspace(0, m["length"], m["segments"] + 1))
    basis = Basis(mesh, ElementLineHermite() if beam else ElementLineP2(), intorder=6)
    if beam:
        K = (
            m["E"]
            * m["I"]
            * asm(BilinearForm(lambda u, v, w: dd(u)[0, 0] * dd(v)[0, 0]), basis)
        )
    else:
        K = m["E"] * m["A"] * asm(laplace, basis)
    nodes = basis.nodal_dofs[0]
    springs = np.zeros(basis.N)
    springs[nodes[-1]] = m["tip"]
    installed = np.zeros(basis.N)
    u = np.zeros(basis.N)
    result = []
    for step in m["stages"]:
        cut = step.get("excavation", 0)
        soil = asm(BilinearForm(lambda u, v, w: u * v * (w.x[0] > cut)), basis)
        for support in step.get("supports", []):
            if support["kind"] != "spring":
                raise ValueError("Only bilateral restraint")
            i = nodes[np.argmin(abs(mesh.p[0] - support["depth"]))]
            springs[i] += support["stiffness"]
            installed[i] += support["stiffness"] * u[i]
        f = installed + step.get("load", 0) * asm(unit_load, basis)
        f[nodes[0]] += step.get("force", 0)
        u = s.system(K + m["soil"] * soil + diags(springs))(f)
        result.append(u[nodes[0]])
    return result, basis.N, ("Hermite" if beam else "P2 bar")


def column(m, s):
    """Exact reduction by symmetry, then quadratic FE over depth or horizontal extent."""
    case = m["analysis"]
    mat = m["materials"][0]
    direction = 0 if case == "seepage" else 1
    length = m["geometry"]["size"][direction]
    count = m["geometry"]["cells"][direction]
    basis = Basis(
        MeshLine(np.linspace(0, length, count + 1)), ElementLineP2(), intorder=5
    )
    K = asm(laplace, basis)
    M = asm(mass, basis)
    b = asm(unit_load, basis)
    i0, i1 = basis.nodal_dofs[0][[0, -1]]
    step = m.get("stages", [dict(duration=0, steps=1)])[0]
    nt = step["steps"]
    dt = step["duration"] / nt
    if case != "seepage":
        lam, mu = lame_parameters(mat["E"], mat["nu"])
        C = lam + 2 * mu
    if case == "dynamic":
        # Solve generalized eigenproblem and integrate constant load exactly in modal time.
        A = (C * K).toarray()[1:, 1:]
        B = (mat["rho"] * M).toarray()[1:, 1:]
        w2, V = eigh(A, B)
        if np.min(w2) <= 0:
            raise ArithmeticError("Unstable reference mode")
        s.check(A @ V - (B @ V) * w2, A @ V)
        g = mat["rho"] * m["loads"][0]["gravity"][1]
        t = dt * np.arange(1, nt + 1)
        result = (V[i1 - 1] * (V.T @ (g * b[1:])) / w2) @ (
            1 - np.cos(np.outer(np.sqrt(w2), t))
        )
        return result, basis.N, "P2 modal"
    p = np.full(basis.N, float(m.get("initial", {}).get("pressure", 0)))
    if case == "seepage":
        k = mat["k"][0]
        constraints = {
            i0: m["constraints"][0]["value"],
            i1: m["constraints"][1]["value"],
        }
        probe = basis.probes(np.array([[m["observations"][0][0]]]))
        storage = mat["storage"]
    else:
        k = mat["k"]
        alpha = mat["alpha"]
        q = m["loads"][0]["traction"][1]
        storage = mat["storage"] + alpha**2 / C
        p[:] = -alpha * q / (C * storage)
        constraints = {i1: 0}
    H = (k / 9810) * K
    solve = s.system(H if dt == 0 else storage * M + dt * H, constraints)
    result = []
    for _ in range(nt):
        p = solve(storage * (M @ p) if dt else np.zeros_like(p))
        result.append(
            (probe @ p)[0] if case == "seepage" else (length * q + alpha * (b @ p)) / C
        )
    return result, basis.N, "P2 diffusion"


def reference(m):
    s = Solver()
    fn = {"elastic": static, "member": member}.get(m["analysis"], column)
    values, dofs, form = fn(m, s)
    return np.asarray(values), int(dofs), form, s.max_error
