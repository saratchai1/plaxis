"""Staged effective stress FEM. Total stresses tension positive, increments in SI."""

import numpy as np

from mechanics.soft import SoftSoil
from mechanics.soil import History, Soil

from .mesh import require
from .nonlinear import Plastic


def advance(law, stress, de, old, count, tangent):
    if count == 1:
        return law.update(stress, de, old, tangent)

    def path(delta):
        x, h, ep, err = stress, old, np.zeros(6), 0.0
        for _ in range(count):
            x, h, dep, _, res = law.update(x, delta / count, h, False)
            ep += dep
            err = max(err, res)
        return x, h, ep, err

    x, h, ep, err = path(de)
    C = None
    if tangent:
        # Chain through every return, always from the same committed history.
        C = np.column_stack(
            [(path(de + d)[0] - path(de - d)[0]) / 2e-8 for d in np.eye(6) * 1e-8]
        )
        require(np.isfinite(C).all(), "Nonfinite substep tangent")
    return x, h, ep, C, err


class SoilFEM(Plastic):
    def __init__(self, m, model):
        self.batch = False
        self.substeps = []

        def law(mat):
            mat = dict(mat)
            count = mat.pop("substeps", 1)
            require(type(count) is int and 1 <= count <= 8, "Material substeps 1 to 8")
            self.substeps.append(count)
            kind = model["analysis"]
            if kind == "layered":
                mat = dict(mat)
                kind = mat.pop("law", None)
            return SoftSoil(mat) if kind == "soft_soil" else Soil(kind, mat)

        self.laws = [law(mat) for mat in model["materials"]]
        require(
            len({law.p0 for law in self.laws}) == 1,
            "Require uniform initial confinement",
        )
        elastic = [
            dict(E=law.E, nu=law.nu, **({"rho": mat["rho"]} if "rho" in mat else {}))
            for law, mat in zip(self.laws, model["materials"], strict=True)
        ]
        self.setup(m, model, elastic)
        self.sigma[:, :, :3] = -self.laws[0].p0
        self.initial = self.sigma.copy()
        self.ep = np.zeros_like(self.sigma)
        self.hist = np.full(self.sigma.shape[:2], History(), dtype=object)
        self.errors = np.zeros(self.hist.shape)

    def elastic_batch(self, k, de, stress, tangent):
        """Skip scalar return mapping only in the strict elastic interior."""
        active = np.ones(self.m.ne, bool)
        for index, law in enumerate(self.laws):
            if law.hs or self.substeps[index] != 1:
                continue
            ids = np.flatnonzero(self.m.m == index)
            e = de[ids]
            old = -self.sigma[k, ids]
            mean = old[:, :3].mean(axis=1)
            ev = e[:, :3].sum(axis=1)
            if isinstance(law, SoftSoil):
                p = mean + law.shift
                if np.any(p <= 0) or np.any(abs(ev) > 40 * law.kap):
                    continue
                G = 1.5 * (1 - 2 * law.nu) / (1 + law.nu) * p / law.kap
                pt = p * np.exp(ev / law.kap)
                K = pt / law.kap
                pressure = pt - law.shift
            else:
                G = np.full(len(ids), law.E / (2 * (1 + law.nu)))
                K = np.full(len(ids), law.E / (3 * (1 - 2 * law.nu)))
                pressure = mean + K * ev
            trial = old + G[:, None] * e
            trial[:, :3] = (
                old[:, :3]
                - mean[:, None]
                + 2 * G[:, None] * (e[:, :3] - ev[:, None] / 3)
                + pressure[:, None]
            )
            eig = np.linalg.eigvalsh(trial[:, [[0, 3, 5], [3, 1, 4], [5, 4, 2]]])
            margin = 1e-9 * np.maximum(1, np.abs(eig).max(axis=1))
            f = (1 - law.sf) * eig[:, 2] - (1 + law.sf) * eig[:, 0]
            if isinstance(law, SoftSoil):
                pc = (
                    np.array([law.pc(h.cap_strain) for h in self.hist[k, ids]])
                    + law.shift
                )
                q2 = 1.5 * ((eig - pressure[:, None]) ** 2).sum(axis=1)
                inside = (
                    (pt > 1e-8)
                    & (f + margin < 2 * law.sf * law.shift)
                    & (pt + q2 / (law.M**2 * pt) + margin < pc)
                )
            else:
                inside = f + margin < law.limit
                if law.tension is not None:
                    inside &= eig[:, 0] > -law.tension + margin
            use = ids[inside]
            active[use] = False
            stress[use] = -trial[inside]
            if tangent is not None:
                g = G[inside]
                tangent[use] = g[:, None, None] * np.diag(
                    [2.0, 2.0, 2.0, 1.0, 1.0, 1.0]
                )
                tangent[use, :3, :3] += (K[inside] - 2 * g / 3)[:, None, None]
        return np.flatnonzero(active)

    def station_return(self, k, de, stress, tangent, histories, plastic, errors, cache):
        m = self.m
        need_tangent = tangent is not None
        indices = (
            self.elastic_batch(k, de, stress[k], tangent) if self.batch else range(m.ne)
        )
        if self.batch and getattr(self, "batch_return", False):
            from .mc_batch import update

            indices = update(
                self, k, indices, de, stress[k], tangent, histories, plastic, errors
            )
        for i in indices:
            material = m.m[i]
            old = self.hist[k, i]
            key = (material, old, self.sigma[k, i].tobytes(), de[i].tobytes())
            if key not in cache:
                try:
                    cache[key] = advance(
                        self.laws[material],
                        -self.sigma[k, i],
                        de[i],
                        old,
                        self.substeps[material],
                        need_tangent,
                    )
                except ValueError as exc:
                    law = self.laws[material]
                    if (
                        str(exc).startswith("Mohr-Coulomb return failed")
                        and not law.hs
                        and law.sp == 0
                        and law.sf > 0
                        and self.substeps[material] == 1
                    ):
                        trial_mean = -self.sigma[k, i, :3].mean() + law.E * de[
                            i, :3
                        ].sum() / (3 * (1 - 2 * law.nu))
                        apex = -law.limit / (2 * law.sf)
                        raise ValueError(
                            f"{exc}, cell {i}, point {k}, mean {trial_mean:.6f} Pa, apex {apex:.6f} Pa"
                        ) from exc
                    raise
            sigma, h, dp, C, err = cache[key]
            stress[k, i] = -sigma
            histories[k, i] = h
            plastic[k, i] -= dp
            errors[k, i] = err
            if need_tangent:
                tangent[i] = C

    def evaluate(self, u, need_tangent):
        m = self.m
        du = (u - self.u)[m.dofs][:, :, None]
        stress = np.empty_like(self.sigma)
        histories = self.hist.copy()
        plastic = self.ep.copy()
        errors = np.zeros_like(self.errors)
        internal = np.zeros_like(self.u)
        K = np.zeros((m.ne, m.dofs.shape[1], m.dofs.shape[1])) if need_tangent else None
        cache = {}
        for k, (B, w) in enumerate(self.stations):
            de = -(B @ du)[:, :, 0]
            tangent = np.empty_like(self.s.C) if need_tangent else None
            self.station_return(
                k, de, stress, tangent, histories, plastic, errors, cache
            )
            Bt = B.transpose(0, 2, 1) * w[:, None, None]
            np.add.at(
                internal,
                m.dofs,
                (Bt @ (stress[k] - self.initial[k])[:, :, None])[:, :, 0],
            )
            if need_tangent:
                K += Bt @ tangent @ B
        self.pending = (histories, plastic, errors)
        return internal, stress, histories != self.hist, K

    def accept(self, sigma, u):
        super().accept(sigma, u)
        self.hist, self.ep, self.errors = self.pending

    def plastic_strain(self):
        return np.sum(self.weights[:, :, None] * self.ep, axis=0)

    def state(self, *args):
        state = super().state(*args)

        def average(fn):
            return [
                float(
                    sum(
                        self.weights[k, i] * fn(self.laws[j], h)
                        for k, h in enumerate(self.hist[:, i])
                    )
                )
                for i, j in enumerate(self.m.m)
            ]

        state.update(
            shearHistory=average(lambda law, h: h.gamma),
            constitutiveResidual=float(self.errors.max()),
            initialPressure=self.laws[0].p0,
        )
        if any(hasattr(law, "pc0") for law in self.laws):
            # A layer with no cap has no cap pressure.
            pressures = average(
                lambda law, h: law.pc(h.cap_strain) if hasattr(law, "pc0") else 0.0
            )
            for i, j in enumerate(self.m.m):
                if not hasattr(self.laws[j], "pc0"):
                    pressures[i] = None
            state.update(
                capPressure=pressures,
                capVolumetricStrain=average(lambda law, h: h.cap_strain),
            )
        return state
