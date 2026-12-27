"""Hold hydraulic conductance at its initial geometry, keep both coupling blocks."""

import json

import numpy as np

from crossv6.wall57 import ROOT, Coupled, model


class FixedFlow(Coupled):
    def conductivity(self):
        if not hasattr(self, "frozen"):
            self.frozen = super().conductivity()
        return self.frozen


def control(t):
    w = FixedFlow(6, t)
    path = []
    for i, a in enumerate(model(6)["stages"]):
        for j in range(a["steps"]):
            part = (j + 1) / a["steps"]
            path.append(
                w.service(
                    a["duration"] / a["steps"],
                    a["head"] * (part if a.get("ramp") else 1.0),
                    part if i == 0 else 1.0,
                )
            )
    with np.load(ROOT / f"L6T{t:g}-service.npz") as z:
        delta = w.p - z["p"]
    result = {
        "path": path,
        "peakPressureDifferencePa": abs(delta).max(),
        "rmsPressureDifferencePa": np.sqrt(np.mean(delta**2)),
    }
    (ROOT / f"fixed{t:g}.json").write_text(json.dumps(result, allow_nan=False))
    return result


if __name__ == "__main__":
    import sys

    control(float(sys.argv[1]))
