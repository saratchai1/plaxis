"""Drained, associated perfectly plastic Drucker-Prager, small strains."""

import numpy as np
from .mesh import Mesh, keys, number, require, quadrature
from .system import System, Reduced, sparse

IDENTITY = np.array([1.0, 1.0, 1.0, 0.0, 0.0, 0.0])


def return_map(trial, C, beta, cohesion):
    """Batched return with engineering shear strains, actual shear stresses."""
    G = C[:, 3, 3]
    K = C[:, 0, :3].sum(1) / 3
    mean = trial[:, :3].mean(1)
    dev = trial - mean[:, None] * IDENTITY
    q = np.sqrt(1.5 * ((dev**2) @ np.array([1.0, 1.0, 1.0, 2.0, 2.0, 2.0])))
    f = q + beta * mean - cohesion
    plastic = f > 0
    den = 3 * G + K * beta**2
    dl = np.maximum(f, 0) / den
    apex = plastic & (q <= 3 * G * dl) & (beta > 0)
    scale = np.where(q > 0, q, 1.0)
    r = 1 - 3 * G * dl / scale
    sigma = r[:, None] * dev + (mean - K * beta * dl)[:, None] * IDENTITY
    sigma[apex] = (cohesion[apex] / beta[apex])[:, None] * IDENTITY

    vol = K[:, None, None] * np.outer(IDENTITY, IDENTITY)
    dq = (3 * G / scale)[:, None] * dev
    normal = dq + (K * beta)[:, None] * IDENTITY
    tangent = vol + r[:, None, None] * (C - vol)
    tangent -= normal[:, :, None] * normal[:, None, :] / den[:, None, None]
    tangent += (dl / scale)[:, None, None] * dq[:, :, None] * dq[:, None, :]
    tangent[~plastic] = C[~plastic]
    tangent[apex] = 0
    require(
        np.isfinite(sigma).all() and np.isfinite(tangent).all(),
        "Invalid constitutive state",
    )
    return sigma, tangent, plastic


class Plastic:
    def __init__(self, m, model, factor):
        materials = []
        coefficients = []
        for mat in model["materials"]:
            keys(mat, "E nu rho c phi")
            c = number(mat["c"]) / factor
            phi = number(mat["phi"])
            require(
                c >= 0 and 0 <= phi < 90 and (c > 0 or phi > 0),
                "Require positive friction or cohesion",
            )
            angle = np.arctan(np.tan(np.deg2rad(phi)) / factor)
            coefficients.append(
                [
                    6 * np.sin(angle) / (3 - np.sin(angle)),
                    6 * c * np.cos(angle) / (3 - np.sin(angle)),
                ]
            )
            materials.append({k: v for k, v in mat.items() if k not in ("c", "phi")})
        self.beta, self.cohesion = np.asarray(coefficients)[m.m].T
        self.setup(m, model, materials)

    def setup(self, m, model, materials):
        self.s = System(m, {**model, "analysis": "elastic", "materials": materials}, [])
        self.m = m
        self.stations = [m.station(p)[2:] for p in quadrature(m.d)]
        self.sigma = np.zeros((len(self.stations), m.ne, 6))
        self.u = np.zeros(m.width)
        self.weights = np.stack([w for B, w in self.stations])
        self.weights /= self.weights.sum(0)
        self.inverseC = np.linalg.inv(self.s.C)

    def evaluate(self, u, need_tangent):
        """Trial update always starts at the last committed state."""
        m = self.m
        du = (u - self.u)[m.dofs][:, :, None]
        stress = np.empty_like(self.sigma)
        yielded = np.zeros((len(self.stations), m.ne), bool)
        internal = np.zeros_like(self.u)
        K = np.zeros((m.ne, m.dofs.shape[1], m.dofs.shape[1])) if need_tangent else None
        for k, (B, w) in enumerate(self.stations):
            trial = self.sigma[k] + (self.s.C @ B @ du)[:, :, 0]
            stress[k], C, yielded[k] = return_map(
                trial, self.s.C, self.beta, self.cohesion
            )
            Bt = B.transpose(0, 2, 1) * w[:, None, None]
            np.add.at(internal, m.dofs, (Bt @ stress[k, :, :, None])[:, :, 0])
            if need_tangent:
                K += Bt @ C @ B
        return internal, stress, yielded, K

    def accept(self, sigma, u):
        self.sigma = sigma
        self.u = u

    def increment(self, force, bc):
        m = self.m
        trial = self.u.copy()
        for i, value in bc.items():
            trial[i] = value
        fixed = dict.fromkeys(bc, 0.0)
        free = np.ones(m.width, bool)
        free[list(bc)] = False
        history = []
        for iteration in range(40):
            internal, sigma, yielded, K = self.evaluate(trial, True)
            residual = internal - force
            norm = np.linalg.norm(residual[free])
            scale = max(1, np.linalg.norm(force), np.linalg.norm(internal))
            history.append(float(norm / scale))
            if history[-1] <= 1e-8:
                self.accept(sigma, trial)
                residual[free] = 0
                return residual, yielded, history
            stiffness = sparse(K, m.dofs, m.dofs, m.width, m.width)
            step, _ = Reduced(stiffness, fixed).solve(-residual)
            for k in range(12):
                candidate = trial + step * (0.5**k)
                r = self.evaluate(candidate, False)[0] - force
                if np.linalg.norm(r[free]) < norm:
                    trial = candidate
                    break
            else:
                raise ValueError(
                    f"Plastic line search failed at iteration {iteration}, residual {history[-1]}"
                )
        raise ValueError(f"Plastic iteration limit, residual {history[-1]}")

    def plastic_strain(self):
        m = self.m
        plastic = np.zeros_like(self.sigma[0])
        for k, (B, w) in enumerate(self.stations):
            eps = (
                B @ self.u[m.dofs][:, :, None]
                - self.inverseC @ self.sigma[k, :, :, None]
            )[:, :, 0]
            plastic += self.weights[k, :, None] * eps
        return plastic

    def state(self, force, reaction, yielded, history, t, stage, points, factor):
        m = self.m
        mean = np.sum(self.weights[:, :, None] * self.sigma, axis=0)
        plastic = self.plastic_strain()
        resultant = (force + reaction).reshape(m.n, m.d).sum(0)
        diag = dict(
            stage=stage,
            volume=self.s.totalVolume,
            relativeResidual=history[-1],
            forceResidual=history[-1],
            reactions=reaction.reshape(m.n, m.d).tolist(),
            iterations=history,
            forceBalanceError=[None, float(resultant[1])]
            if m.axis
            else resultant.tolist(),
            plasticStrain=plastic.tolist(),
            yieldingPoints=yielded.sum(0).tolist(),
            strengthFactor=factor,
            stressExtraction="Gauss volume mean",
        )
        state = self.s.state(self.u, None, t, diag, points)
        state["stress"] = mean.tolist()
        for point in state["observations"]:
            point["stress"] = state["stress"][point["element"]]
        return state


def run(model):
    reduction = model["analysis"] == "strength_reduction"
    keys(
        model,
        "units analysis mode geometry materials constraints loads observations stages "
        + ("factor" if reduction else ""),
    )
    factor = number(model["factor"], True) if reduction else 1.0
    require(
        factor >= 1 and model["mode"] != "plane_stress",
        "Require reduction factor >= 1 and constrained transverse strain or full 3D",
    )
    require(
        isinstance(model["materials"], list) and 0 < len(model["materials"]) <= 1000,
        "Material count",
    )
    m = Mesh(model["geometry"], model["mode"], len(model["materials"]))
    require(m.ne <= 1500, "Nonlinear mesh limit")
    if model["analysis"] in ("mohr_coulomb", "hardening_soil", "soft_soil"):
        from .soil import SoilFEM

        P = SoilFEM(m, model)
    else:
        P = Plastic(m, model, factor)
    points = model.get("observations", [])
    require(len(points) <= 500, "Too many observations")
    points = [(x, *m.locate(x)) for x in points]
    stages = model.get("stages", [{}])
    require(type(stages) is list and 0 < len(stages) <= 100, "Stage count")
    previous = np.zeros(m.width)
    supports = None
    t = 0.0
    states = []
    for index, stage in enumerate(stages):
        keys(stage, "loads constraints steps duration")
        end = P.s.supports(stage.get("constraints", model.get("constraints", [])))
        if supports is None:
            supports = dict.fromkeys(end, 0.0)
            Reduced(P.s.K, supports)
        require(
            end.keys() == supports.keys(), "Changing plastic supports is unsupported"
        )
        target, _ = P.s.loads(stage.get("loads", model.get("loads", [])))
        steps = stage.get("steps", 1)
        require(
            type(steps) is int
            and 0 < steps <= 500
            and (len(states) + steps) * max(m.n, m.ne, len(points)) <= 100000,
            "Nonlinear step limit",
        )
        dt = number(stage.get("duration", 0)) / steps
        require(dt >= 0, "Invalid duration")
        for step in range(1, steps + 1):
            r = step / steps
            f = previous * (1 - r) + target * r
            bc = {i: supports[i] * (1 - r) + r * v for i, v in end.items()}
            try:
                reaction, yielded, history = P.increment(f, bc)
            except (RuntimeError, ValueError) as exc:
                raise ValueError(
                    f"Nonconvergence at stage {index}, increment {step}: {exc}"
                ) from exc
            t += dt
            states.append(
                P.state(f, reaction, yielded, history, t, index, points, factor)
            )
        supports = end
        previous = target
    return m, states
