import json

import numpy as np

from crossv6.pressure56 import ROOT
from crossv6.study55 import certify


def check(k, T):
    name = f"reference{k}_{T:g}"
    p = np.load(ROOT / f"water{k}_{T:g}.npy")[-1, 5:]
    (ROOT / f"{name}.json").write_text(
        json.dumps({"pressure": p.tolist()}, allow_nan=False)
    )
    certify(name, k, root=ROOT)


if __name__ == "__main__":
    import sys

    check(int(sys.argv[1]), float(sys.argv[2]))
