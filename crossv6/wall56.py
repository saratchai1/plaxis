"""One-way pressure replay with a finite-rotation footing and a moving Q4 grid."""

import json
from copy import deepcopy

import numpy as np
from scipy.sparse import block_diag, csr_matrix
from scipy.sparse.linalg import splu

from crossv6.pressure56 import ROOT
from crossv6.wall54 import setup
from general.flood import weaken
from general.mesh import require
from general.rotating import Contact
from general.updated import Updated


class Wall:
    def __init__(self, level):
        _, s = setup(level, 3, 1.0, 1.3 / 1024)
        self.s = s
        s.soil.batch_return = True
        self.body = Updated(s.soil)
        self.contact = Contact(s.base)
        self.u = np.zeros(s.m.width + 3)
        self.free = np.ones(len(self.u), bool)
        self.free[list(s.fixed)] = False
        b = s.base
        self.map = np.tile(np.eye(3), (b.b + 1, 1))
        self.map[1::3, 2] = np.arange(b.b + 1) * b.length
        self.ref = deepcopy(s)
        self.factor = 1.0
        self.initial = self.evaluate(self.u, s.p, 1.0, False)[0]

    def evaluate(self, u, p, f, tangent):
        a, K, state, q = self.body.evaluate(u[:-3], p, tangent)
        c, C, slip = self.contact.evaluate(u, p, f, tangent)
        a += self.s.jump @ u[:-3]
        A = None
        if tangent:
            A = block_diag([K + self.s.jump, csr_matrix((3, 3))], format="csr") + C
        return np.r_[a, 0.0, 0.0, 0.0] + c, A, state, slip, q

    def step(self, p, h, g, f):
        b = self.s.base
        require(
            p.shape == self.s.p.shape
            and np.isfinite(p).all()
            and np.isfinite([h, g, f]).all()
            and f >= 1,
            "Invalid pressure or load",
        )
        weaken(self.s, self.ref, f)
        try:
            row = self._solve(b, p, h, g, f)
        except Exception:
            weaken(self.s, self.ref, self.factor)
            raise
        self.factor = f
        return row

    def _solve(self, b, p, h, g, f):
        force = b.load(h, g)
        load = np.r_[force[: -b.size], self.map.T @ force[-b.size :]]
        rhs = load + self.initial
        scale = max(1.0, np.max(abs(load)))
        u = self.u.copy()
        path = []
        guards = 0
        for _ in range(32):
            r, A, state, slip, q = self.evaluate(u, p, f, True)
            r = (r - rhs)[self.free]
            err = np.max(abs(r)) / scale
            path.append(err)
            if err <= 1e-8:
                break
            if len(path) > 6 and err > 0.995 * path[-7]:
                raise ValueError(f"Stagnation at {err:g}")
            delta = splu(A[self.free][:, self.free].tocsc()).solve(-r)
            for j in range(10):
                x = u.copy()
                x[self.free] += delta * 0.5**j
                try:
                    y = self.evaluate(x, p, f, False)[0]
                except (ValueError, FloatingPointError):
                    guards += 1
                    continue
                if np.max(abs((y - rhs)[self.free])) < err * scale:
                    u = x
                    break
            else:
                raise ValueError(
                    f"Line search at {err:g}, rejected geometry or material {guards}"
                )
        else:
            raise ValueError(f"Iteration limit at {err:g}")
        row = self.contact.describe(slip, f)
        H = b.w["depth"] + b.w["height"]
        row.update(
            factor=f,
            crestUx=u[-3] - H * np.sin(u[-1]),
            rotation=u[-1],
            toeUx=u[-3],
            settlement=-u[-2] - 0.65 * np.sin(u[-1]),
            minJ=q[0],
            minScaled=q[1],
            residual=err,
            iterations=len(path),
            guards=guards,
        )
        self.body.accept(u[:-3], state)
        self.contact.slip = slip[0]
        self.u = u
        return row


def study(level, T, half=False):
    name = ("half" if half else "wall") + f"{level}_{T:g}"
    w = Wall(level)
    data = np.load(ROOT / f"water{level}_{T:g}.npy", allow_pickle=False)
    r = {
        "level": level,
        "T": T,
        "history": [],
        "failed": [],
        "globalFS": None,
        "designApproval": False,
    }

    def save(stop=None):
        r["stop"] = stop
        (ROOT / f"{name}.json").write_text(json.dumps(r, allow_nan=False))
        if stop:
            np.savez_compressed(
                ROOT / f"{name}.npz",
                initial=w.s.m.x,
                updated=w.body.x,
                cells=w.s.m.e,
                u=w.u,
                stress=w.s.soil.sigma,
                plastic=w.s.soil.ep,
            )
        return r

    old = np.zeros(data.shape[1] - 1)
    f = 1.0
    day = 0.0
    for line in data:
        dt = line[0]
        end = line[1:]
        left = 0.0
        target = 0.5 if half else 1.0
        while left < 1:
            g, h, _, _, *p = old + target * (end - old)
            try:
                row = w.step(np.array(p), h, g, f)
            except (RuntimeError, ValueError, FloatingPointError) as e:
                r["failed"].append({"day": day + target * dt / 86400, "reason": str(e)})
                if target - left <= 1 / 32:
                    return save("service")
                target = (left + target) / 2
                save()
                continue
            row.update(
                day=day + target * dt / 86400,
                smallBeamCrest=line[3] if target == 1 else None,
            )
            r["history"].append(row)
            save()
            left, target = target, min(1.0, 2 * target - left)
        day += dt / 86400
        old = end
    P = data[-1, 5:]
    width = 16 if half else 8
    while f < (2.5 if half else 4):
        target = (int(f * width) + 1) / width
        while True:
            try:
                row = w.step(P, 1.4, 1.0, target)
                break
            except (RuntimeError, ValueError, FloatingPointError) as e:
                r["failed"].append({"factor": target, "reason": str(e)})
                if target - f <= 1 / 128:
                    return save("reduction")
                target = (target + f) / 2
                save()
        f = target
        r["history"].append(row)
        save()
        if abs(row["crestUx"]) > 0.26:
            return save("drift")
    return save("budget")


if __name__ == "__main__":
    import sys

    print(study(int(sys.argv[1]), float(sys.argv[2]), "--half" in sys.argv)["stop"])
