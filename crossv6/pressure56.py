"""Replay the coupled pressure history for one-way updated geometry checks."""

from pathlib import Path

import numpy as np

from crossv6.wall54 import setup
from crossv6.wall55 import channel

ROOT = Path("runs/round56")


def pressure(level, T):
    deck, s = setup(level, 3, 1.0, 1.3 / 1024)
    channel(s, T)
    values = []
    for i, a in enumerate(deck["stages"]):
        for j in range(a["steps"]):
            t = (j + 1) / a["steps"]
            h = a["head"] * (t if a.get("ramp") else 1.0)
            g = t if i == 0 else 1.0
            dt = a["duration"] / a["steps"]
            state = s.step(h, g, dt, robust=True)
            values.append(
                np.r_[
                    dt, g, h, state["crestUx"], state["water"]["cumulativeError"], s.p
                ]
            )
    ROOT.mkdir(exist_ok=True, parents=True)
    np.save(ROOT / f"water{level}_{T:g}.npy", np.array(values))


if __name__ == "__main__":
    import sys

    pressure(int(sys.argv[1]), float(sys.argv[2]))
