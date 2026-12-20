"""Independent closed-form checks for synthetic verification only."""

import json, sys, math


def grade(case, received):
    if case["family"] == "confined":
        nu = case["nu"]
        expected = (
            case["q"]
            * case["height"]
            * (1 + nu)
            * (1 - 2 * nu)
            / (case["E"] * (1 - nu))
        )
    elif case["family"] == "darcy":
        expected = case["k"] * case["head"] / case["length"]
    else:
        raise ValueError("Unknown reference")
    relative = abs(received - expected) / abs(expected)
    if not math.isfinite(relative):
        raise ValueError("Non-finite grade")
    return dict(
        relativeError=relative,
        absoluteError=abs(received - expected),
        score=int(relative <= 1e-6),
    )


def official(materials, answer):
    from pathlib import Path
    import tempfile, subprocess

    with tempfile.TemporaryDirectory() as tmp:
        for k in ("grade.py", "reference.json"):
            (Path(tmp) / k).write_text(materials[k])
        (Path(tmp) / "answer.json").write_text(json.dumps(answer, allow_nan=False))
        raw = subprocess.check_output(
            [
                sys.executable,
                "-I",
                "grade.py",
                "--reference",
                "reference.json",
                "--answer",
                "answer.json",
                "--no-judge",
            ],
            cwd=tmp,
            timeout=25,
        )
        data = json.loads(raw)
        if data["task"] != answer["task"]:
            raise ValueError("Grade contract")
        return dict(score=data["numeric"])


if __name__ == "__main__":
    packet = json.loads(sys.stdin.readline())
    print(
        json.dumps(
            (official if "materials" in packet else grade)(**packet), allow_nan=False
        )
    )
