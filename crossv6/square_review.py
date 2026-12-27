"""Build an offline, read-only review of the synthetic H27 benchmark."""

import json
from pathlib import Path

import numpy as np

from .square_bounds import bounds
from .square_faces import audit, face_map
from .square_newton import surface
from .square_resolution import pressure, regions


def record(mesh, steps, tilt, mu=0.1, *, subdivisions=1, adaptive=False):
    x, _, z = mesh
    _, faces = face_map(x, z)
    areas = np.zeros(len(x))
    for face in faces:
        # Integral of each tensor Bernstein shape function is one ninth of face area.
        areas[face] += np.ptp(x[face]) * np.ptp(z[face]) / 9
    side = np.ptp(x)
    if areas.min() <= 0 or not np.isclose(areas.sum(), side**2 / 2):
        raise ValueError("Invalid half-patch area")
    bands = regions(x, z, faces)
    frames = []
    edge = np.maximum(abs(x), abs(z)) >= 0.4 * side - 1e-12
    previous = np.zeros((len(x), 2))
    last_x = 0.0
    loss = np.zeros(len(x))
    distance = np.zeros(len(x))
    partial = 0

    def capture(name, end, gap, f, position):
        nonlocal previous, last_x, partial
        slip = position[:, 1:] - previous - [end[1] - last_x, 0.0]
        loss[:] += -2 * np.sum(f[:, 1:] * slip, axis=1)
        active = f[:, 0] > 1e-6
        distance[:] += np.where(active, np.linalg.norm(slip, axis=1) * 1000, 0)

        last_x = end[1]
        previous = position[:, 1:].copy()
        partial += 1

    def finish(name, end, gap, f, accepted):
        nonlocal partial
        if partial != accepted:
            raise ValueError("Lost substep")

        def zone(mask):
            return {
                "work_J": float(loss[mask].sum()),
                "area_m2": float(2 * areas[mask].sum()),
                "peak_mm": float(distance[mask].max(initial=0)),
                "mean_mm": float(np.average(distance[mask], weights=areas[mask])),
            }

        values = [
            f[:, 0] / areas / 1000,
            distance,
            gap * 1000,
            loss * 1000,
            np.linalg.norm(f[:, 1:], axis=1) / areas / 1000,
        ]
        frames.append(
            {
                "stage": name,
                "substeps": accepted,
                "regions": pressure(bands, f[:, 0]),
                "slope": float(end[2]),
                "x_mm": float(end[1] * 1000),
                "normal_kN": float(2 * f[:, 0].sum() / 1000),
                "moment_kNm": float(2 * x @ f[:, 0] / 1000),
                "shear_kN": float(2 * f[:, 1].sum() / 1000),
                "work_J": float(loss.sum()),
                "active": int((f[:, 0] > 1e-6).sum()),
                "edge": zone(edge),
                "core": zone(~edge),
                "values": np.maximum(values, 0).round(8).tolist(),
            }
        )
        loss.fill(0)
        distance.fill(0)
        partial = 0

    report = audit(
        mesh,
        steps,
        tilt=tilt,
        capture=capture,
        mu=mu,
        subdivisions=subdivisions,
        finish=finish,
        split=2 if adaptive else 0,
        split_reverse=adaptive,
    )
    if (
        partial
        or abs(sum(f["work_J"] for f in frames) - report["dissipation_J"]) > 1e-8
    ):
        raise ValueError("Frame work does not match energy ledger")
    return frames, report


def study():
    cases = []
    for n in (2, 3, 4, 5):
        mesh = surface(n, coordinates=True)
        frames, report = record(mesh, 32, 0.006)
        phases = [sum(f["work_J"] for f in frames[i : i + 32]) for i in (0, 32, 64)]
        cases.append(
            {
                "n": n,
                "work_J": phases,
                "total_J": report["dissipation_J"],
                "bounds": bounds(mesh, (1, 2, 4, 8) if n == 5 else (1, 2, 4)),
            }
        )
        print(n, phases, flush=True)
    travel, _ = record(mesh, 8, 0.0)
    return {
        "cases": cases,
        "rock": frames,
        "travel": travel,
        "xz": np.column_stack((mesh[0], mesh[2])).round(10).tolist(),
    }


def write(result, folder):
    folder.mkdir(exist_ok=True, parents=True)
    data = json.dumps(result, allow_nan=False, separators=(",", ":"))
    page = (Path(__file__).parents[1] / "web" / "contact.html").read_text(
        encoding="utf-8"
    )
    if page.count("/*offline*/null") != 1:
        raise ValueError("Missing data placeholder")
    (folder / "v7-square-review.json").write_text(data)
    (folder / "v7-square-review.html").write_text(
        page.replace("/*offline*/null", data.replace("<", "\\u003c")), encoding="utf-8"
    )


if __name__ == "__main__":
    write(study(), Path("runs"))
    print("runs/v7-square-review.html PASS")
