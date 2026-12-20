"""Expand a pinned public acceleration record deck outside the solver."""

import hashlib
import io
from pathlib import Path
import re
import numpy as np


def prepare(deck, public):
    root = Path(public) / "environment" / "data"
    records = deck["records"]

    def read(item):
        filename = item["name"]
        if not re.fullmatch(r"[A-Za-z0-9_-]+\.(txt|json)", filename):
            raise ValueError("Invalid record name")
        path = root / filename
        if path.is_symlink() or path.stat().st_size > 2000000:
            raise ValueError("Invalid public data source")
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != item["sha256"]:
            raise ValueError("Unexpected record revision")
        return data

    # Layer properties are already converted into the SI deck. Check source revision.
    read(records["profile"])
    motions = []
    for item in records["files"]:
        signal = np.loadtxt(io.BytesIO(read(item)))
        if signal.shape != (records["samples"],) or not np.isfinite(signal).all():
            raise ValueError("Malformed motion")
        motions.append(
            dict(
                acceleration=(9.80665 * signal).tolist(),
                dt=records["dt"],
                substeps=records["substeps"],
            )
        )
    return {**deck["model"], "motions": motions}
