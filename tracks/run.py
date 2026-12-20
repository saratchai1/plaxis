"""Track B grading and independent extraction replay at the trusted coordinator."""

import sys, json, hashlib, subprocess, uuid
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from bench import run as bench
from tracks.decks import load, take


def snapshot():
    paths = [
        p
        for name in ["general", "continuum", "mechanics", "tracks"]
        for p in (root / name).glob("*")
        if p.suffix in (".py", ".json") and not p.name.startswith("test_")
    ]
    return {
        str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(paths)
    }


def replay(path, row, deck):
    import math

    answer, evidence = bench.submission(
        path, dict(id=row["id"], quantities=deck["extract"])
    )
    raw = (path / "fields.json").read_bytes()
    if hashlib.sha256(raw).hexdigest() != evidence["fieldsSha256"]:
        raise ValueError("Changed solution")
    data = json.loads(raw)
    if data.get("converged") is not True:
        raise ValueError("Unconverged")
    if "model" in data and data["model"] != evidence["model"]:
        raise ValueError("Model mismatch")
    for key, (p, scale) in deck["extract"].items():
        if not math.isclose(
            take(data, p, scale), answer["quantities"][key], rel_tol=1e-14, abs_tol=0
        ):
            raise ValueError("Extraction mismatch")
    row.update(
        analysis=evidence["model"]["analysis"],
        extractionVerified=True,
        fields_sha256=evidence["fieldsSha256"],
        input_sha256=hashlib.sha256(
            json.dumps(
                evidence["model"], sort_keys=True, separators=(",", ":")
            ).encode()
        ).hexdigest(),
    )


def main():
    files = snapshot()
    decks = load()
    upstream = bench.catalog(bench.REPO)
    if decks.keys() != {t["id"] for t in upstream}:
        raise ValueError("Deck coverage")
    for task in upstream:
        if deck_keys := deck_difference(task, decks[task["id"]]):
            raise ValueError(deck_keys)
    out = root / "runs" / ("general-" + uuid.uuid4().hex + ".json")
    proc = subprocess.run(
        [
            sys.executable,
            "-m",
            "bench.run",
            "all",
            "--solver",
            "tracks/decks.py",
            "--report-file",
            out,
        ],
        cwd=root,
    )
    if not out.is_file():
        raise RuntimeError("Benchmark did not start")
    report = json.loads(out.read_text())
    directory = (
        root
        / "runs"
        / "bench"
        / bench.datetime.fromisoformat(report["timestamp"]).strftime(
            "%Y%m%dT%H%M%S.%fZ"
        )
    )
    if files != snapshot():
        raise RuntimeError(
            "Solver sources changed during execution. Retain unqualified history and rerun."
        )
    report.update(
        source_sha256=files,
        mode="B · general model decks, public development",
        scope="Pre-authored SI inputs. Includes reduced mechanisms, homogeneous specimens and hybrid stability checks.",
    )
    for row in report["tasks"]:
        if row["status"] == "GRADED":
            replay(directory / row["id"] / "output", row, decks[row["id"]])
    bench.save(directory / "track-b.json", report)
    bench.save(root / "reports/v6-track-b.json", report)
    print(
        "Extraction replay",
        sum(bool(x.get("extractionVerified")) for x in report["tasks"]),
        len(report["tasks"]),
    )
    return proc.returncode


def deck_difference(task, deck):
    return set(deck["extract"]) ^ set(task["quantities"])


if __name__ == "__main__":
    sys.exit(main())
