"""Saturated small-strain Biot steps about a balanced hydrostatic reference."""

import numpy as np
from scipy.sparse import bmat

from .mesh import Mesh, keys, number, quadrature, require
from .soil import SoilFEM
from .system import Reduced, System, sparse

WATER = 9810.0  # N/m³


def peak(x):
    return float(np.max(np.abs(x), initial=0))


class Coupled:
    def __init__(self, m, model):
        self.m = m
        self.level = number(model["waterLevel"])
        self.p = np.zeros(m.n)
        hydraulic = {"k", "storage", "alpha"}
        solid = [
            {k: v for k, v in mat.items() if k not in hydraulic}
            for mat in model["materials"]
        ]
        self.soil = SoilFEM(m, dict(model, analysis=model["law"], materials=solid))
        mats = [
            dict(
                E=law.E,
                nu=law.nu,
                **{k: v for k, v in mat.items() if k in hydraulic or k == "rho"},
            )
            for law, mat in zip(self.soil.laws, model["materials"], strict=True)
        ]
        self.flow = System(m, dict(model, analysis="consolidation", materials=mats), [])
        # Same volume weights as the effective stress, including radial Jacobian.
        self.mean = self.soil.weights.T @ np.stack(
            [m.station(x)[0] for x in quadrature(m.d)]
        )
        self.cumulative = np.zeros(3)

    def supports(self, constraints):
        converted = []
        for c in constraints:
            if c["axis"] == "head":
                c = dict(c, axis="p", value=WATER * (number(c["value"]) - self.level))
            converted.append(c)
        return self.flow.supports(converted)

    def step(self, f, q, bc, dt, t, stage, points):
        m, s, soil = self.m, self.flow, self.soil
        n = m.width
        x = np.r_[soil.u, self.p]
        free = np.ones(len(x), bool)
        for i, v in bc.items():
            x[i], free[i] = v, False
        fu, fp = free[:n], free[n:]
        if fp.all():
            # Interior shape functions integrate to zero divergence up to roundoff.
            uniform = s.Q.T @ np.ones(m.n)
            require(
                s.integratedStorage.sum() > 0
                or peak(uniform[fu]) > 1e-12 * peak(s.Q.data),
                "Sealed column needs storage or a free volume mode",
            )
        D = s.S + dt * s.H

        def evaluate(y, tangent):
            u, p = y[:n], y[n:]
            internal, stress, yielded, K = soil.evaluate(u, tangent)
            ru = internal - s.Q.T @ p - f
            rp = s.Q @ (u - soil.u) + s.S @ (p - self.p) + dt * (s.H @ p - q)
            require(
                np.isfinite(ru).all() and np.isfinite(rp).all(), "Nonfinite residual"
            )
            return ru, rp, stress, yielded, K

        history, fluid = [], []
        for iteration in range(36):
            ru, rp, stress, yielded, K = evaluate(x, True)
            if iteration == 0:
                force_scale = max(1.0, peak(f), peak(ru), peak(s.Q.T @ self.p))
                volume_scale = max(
                    1e-10 * s.totalVolume,
                    peak(rp),
                    dt * peak(q),
                    peak(s.Q @ soil.u),
                    peak(s.S @ self.p),
                )
            history.append(peak(ru[fu]) / force_scale)
            fluid.append(peak(rp[fp]) / volume_scale)
            error = max(history[-1], fluid[-1])
            if error <= 1e-8:
                break
            A = bmat(
                [[sparse(K, m.dofs, m.dofs, n, n), -s.Q.T], [s.Q, D]], format="csr"
            )
            delta, _ = Reduced(A, dict.fromkeys(bc, 0.0)).solve(-np.r_[ru, rp])
            for j in range(14):
                trial = x + (0.5**j) * delta
                try:
                    a, b, *_ = evaluate(trial, False)
                except (ValueError, FloatingPointError):
                    continue
                if max(peak(a[fu]) / force_scale, peak(b[fp]) / volume_scale) < error:
                    x = trial
                    break
            else:
                raise ValueError(f"Coupled line search stalled at {error:g}")
        else:
            raise ValueError(f"Coupled iteration limit at {error:g}")

        u, p = x[:n], x[n:]
        change = float((s.Q @ (u - soil.u)).sum() + s.integratedStorage @ (p - self.p))
        applied = float(dt * q.sum())
        boundary = float(rp[~fp].sum())
        balance = change - applied - boundary
        require(abs(balance) <= 1e-8 * m.n * volume_scale, "Water balance failed")
        self.cumulative += [change, applied, boundary]
        self.p = p
        soil.accept(stress, u)
        state = soil.state(
            f, np.where(fu, 0, ru), yielded, history, t, stage, points, 1.0
        )
        pore = p + WATER * (self.level - m.x[:, 1])
        head = self.level + p / WATER
        total = np.array(state["stress"])
        total[:, :3] -= (s.alpha * (self.mean * pore[m.e]).sum(1))[:, None]
        grad = s.centre[1].transpose(0, 2, 1) @ p[m.e][:, :, None]
        flux = -s.k * grad[:, :, 0]
        state.update(
            pressure=p.tolist(),
            porePressure=pore.tolist(),
            head=head.tolist(),
            flux=flux.tolist(),
            totalStress=total.tolist(),
            fluidIterations=fluid,
            relativeResidual=error,
            fluidResidual=fluid[-1],
            water={
                "contentChange": change,
                "fluxIn": applied,
                "prescribedIn": boundary,
                "nodalPrescribedIn": np.where(fp, 0, rp).tolist(),
                "error": balance,
                "cumulativeChange": float(self.cumulative[0]),
                "cumulativeIn": float(self.cumulative[1:].sum()),
            },
        )
        for obs, (_, e, w) in zip(state["observations"], points, strict=True):
            obs.update(
                pressure=float(w @ p[m.e[e]]),
                porePressure=float(w @ pore[m.e[e]]),
                head=float(w @ head[m.e[e]]),
                flux=state["flux"][e],
                totalStress=state["totalStress"][e],
            )
        return state


def run(model):
    keys(
        model,
        "units analysis law mode geometry materials constraints loads observations stages waterLevel",
    )
    require(model["law"] in ("mohr_coulomb", "hardening_soil", "soft_soil", "layered"), "Unsupported soil law")
    require(model["mode"] != "plane_stress", "Plane stress unsupported")
    mats = model["materials"]
    require(type(mats) is list and 0 < len(mats) <= 1000, "Material count")
    m = Mesh(model["geometry"], model["mode"], len(mats))
    require(m.ne <= 1500, "Nonlinear mesh limit")
    solver = Coupled(m, model)
    points = model.get("observations", [])
    require(len(points) <= 500, "Too many observations")
    points = [(x, *m.locate(x)) for x in points]
    stages = model["stages"]
    require(type(stages) is list and 0 < len(stages) <= 100, "Stage count")
    states = []
    previous = np.zeros(m.width)
    supports = None
    t = 0.0
    for index, stage in enumerate(stages):
        keys(stage, "loads constraints steps duration ramp")
        steps = stage.get("steps", 1)
        ramp = stage.get("ramp", False)
        require(
            type(ramp) is bool
            and type(steps) is int
            and 0 < steps <= 500
            and (len(states) + steps) * max(m.n, m.ne, len(points)) <= 100000,
            "Invalid steps or ramp",
        )
        dt = number(stage["duration"], True) / steps
        end = solver.supports(stage.get("constraints", model.get("constraints", [])))
        fixed = {i: v for i, v in end.items() if i < m.width}
        if supports is None:
            Reduced(solver.flow.K, fixed)
            supports = dict.fromkeys(fixed, 0.0)
        require(
            fixed.keys() == supports.keys(), "Changing mechanical supports unsupported"
        )
        start = {i: supports[i] if i < m.width else solver.p[i - m.width] for i in end}
        target, q = solver.flow.loads(stage.get("loads", model.get("loads", [])))
        for step in range(1, steps + 1):
            r = step / steps if ramp else 1.0
            f = previous * (1 - r) + target * r
            bc = {i: start[i] * (1 - r) + r * v for i, v in end.items()}
            require(t + dt > t and np.isfinite(t + dt), "Invalid time step")
            t += dt
            try:
                states.append(solver.step(f, q, bc, dt, t, index, points))
            except (RuntimeError, ValueError, FloatingPointError) as exc:
                raise ValueError(
                    f"Stage {index}, step {step}, t={t:g} s: {exc}"
                ) from exc
        supports, previous = fixed, target
    return m, states
