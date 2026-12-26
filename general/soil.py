"""Staged effective stress FEM. Total stresses tension positive, increments in SI."""

import numpy as np

from mechanics.soft import SoftSoil
from mechanics.soil import History, Soil

from .mesh import require
from .nonlinear import Plastic


class SoilFEM(Plastic):
    def __init__(self, m, model):
        def law(mat):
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
            for i, material in enumerate(m.m):
                old = self.hist[k, i]
                key = (material, old, self.sigma[k, i].tobytes(), de[i].tobytes())
                if key not in cache:
                    cache[key] = self.laws[material].update(
                        -self.sigma[k, i], de[i], old, need_tangent
                    )
                sigma, h, dp, C, err = cache[key]
                stress[k, i] = -sigma
                histories[k, i] = h
                plastic[k, i] -= dp
                errors[k, i] = err
                if need_tangent:
                    tangent[i] = C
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
