"""Generate small numerical diagnostics with python -m mechanics.evidence."""

import json
from pathlib import Path
from mechanics import solve
from mechanics.test_unsaturated import diffusion_error
from mechanics.test_models import derivative, POINT, CAM, pile_error, wave_error


def evidence():
    de = [0.002, -0.003, 0.001, 0.006, 0.001, 0.0]
    result = dict(
        scope="Synthetic reduced models and constitutive paths in SI",
        relativePileHeadError={n: float(pile_error(n)) for n in [8, 16, 32, 64, 128]},
        absoluteDegreeOfConsolidationError={
            n: float(wave_error(n)) for n in [10, 20, 40, 80]
        },
        relativeEffectiveTangentError=dict(
            perturbation=1.0e-8,
            increment=de,
            MohrCoulomb=derivative({**POINT, "psi": 5, "hardening": 2e5}, de),
            CamClay=derivative(CAM, de),
        ),
        saturatedDiffusionMaxHeadErrorM={
            n: float(diffusion_error(n, n * n // 5)) for n in [10, 20, 40]
        },
        examples={},
    )
    for file in sorted(Path(__file__).with_name("examples").glob("*.json")):
        r = solve(json.loads(file.read_text()))
        rows = r["history"]
        e = dict(
            hash=r["provenance"]["input_sha256"],
            stepCount=len(rows),
            maximumResidual=max(i["residual"] for i in rows),
        )
        if "displacement" in rows[-1]:
            e["headDisplacementM"] = rows[-1]["displacement"][0]
            e["absoluteImbalanceMax"] = max(abs(i["imbalance"]) for i in rows)
        if "radialDrainage" in rows[-1]:
            e["cumulativeWaterDefectM"] = e["headDisplacementM"] - sum(
                i["radialDrainage"] + i["surfaceDrainage"] for i in rows
            )
        if "stored" in rows[-1]:
            e["netWaterStoredM"] = sum(i["stored"] for i in rows)
            e["cumulativeWaterDefectM"] = sum(i["imbalance"] for i in rows)
            e["rejectedSteps"] = len(r["rejected"])
        result["examples"][file.name] = e
    return result


if __name__ == "__main__":
    print(json.dumps(evidence(), indent=2, allow_nan=False))
