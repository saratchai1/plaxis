"""One-at-a-time public-input sensitivity. No grade or reference dependency."""

import json, sys, shutil, os
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path("numerical").resolve()))
import field, waves

public = Path(os.environ.get("GEOFEM_BENCH", "../GeoFEM-Bench")) / "tasks"
results = {}
for slug, solve in [
    ("embankment-muar", field.muar),
    ("vacuum-pvd-sbia", field.vacuum),
    ("gvda-site-response", None),
]:
    src = public / slug / "environment/data"
    rows = []
    for var in (
        ["base", "Vs", "dt"] if solve is None else ["base", "k", "lambda_s", "kappa_s"]
    ):
        for factor in [1] if var == "base" else ([0.5] if var == "dt" else [0.9, 1.1]):
            t = {}
            if solve:
                model = json.loads((src / "problem.json").read_text())
                for m in model["materials"]:
                    if "soft_soil" not in m:
                        continue
                    if var == "k":
                        for k in ("k_h", "k_v"):
                            m[k] *= factor
                    elif var != "base":
                        m["soft_soil"][var] *= factor
                values = solve(model, 2, t)
            else:
                with TemporaryDirectory() as d:
                    p = Path(d)
                    for f in src.glob("gvda*.txt"):
                        shutil.copyfile(f, p / f.name)
                    m = json.loads((src / "profile.json").read_text())
                    if var == "Vs":
                        for layer in m["layers"]:
                            layer["vs"] *= factor
                    (p / "profile.json").write_text(json.dumps(m))
                    values = waves.analyse(
                        slug, 2, t, p, time_level=4 if var == "dt" else 2
                    )
            if t["relativeResidual"] > 1e-5:
                raise ArithmeticError("unconverged trial")
            rows.append(
                dict(
                    parameter=var,
                    factor=factor,
                    outputs=values,
                    residual=t["relativeResidual"],
                )
            )
            print(slug, var, factor, values, flush=True)
    results[slug] = rows
Path("reports/field-trials.json").write_text(
    json.dumps(results, indent=2, allow_nan=False, default=float) + "\n"
)
