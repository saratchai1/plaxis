"""Check the evidence of two public development runs before publishing summaries."""
import argparse
from collections import Counter
from hashlib import sha256
import json
import math
from pathlib import Path
import re

from bench import run
from tracks.run import snapshot

ROOT = run.ROOT
DIGEST = re.compile(r"[0-9a-f]{64}")


def read(path):
    return json.loads(path.read_text())


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_track(report, track, catalog):
    rows = report["tasks"]
    expected = {t["id"]: t["tier"] for t in catalog}
    require(len(rows) == len(expected) == 54 and {t["id"]: t["tier"] for t in rows} == expected,
            "Missing, duplicate or misclassified task")
    require(report["commit"] == run.PIN and report["version"] == run.VERSION, "Benchmark pin")
    mode = {"A": "development", "B": "B · general model decks, public development"}[track]
    require(report["mode"] == mode, "Wrong evaluation mode")
    if track == "A":
        folder = ROOT / "numerical"
        files = [*folder.glob("*.py"), folder / "inputs.json", folder / "requirements.txt"]
        source = {p.name: sha256(p.read_bytes()).hexdigest() for p in files if not p.name.startswith("test")}
        adapter = "solve.py"
    else:
        source = snapshot()
        adapter = "tracks/decks.py"
    require(report["source_sha256"] == source and report["adapter_sha256"] == source[adapter],
            "Solver sources changed, rerun the public benchmark")
    for row in rows:
        score = row["score"]
        require(row["status"] == "GRADED" and row["converged"] is True and row["exit_code"] == 0
                and row["timeout"] is False and type(score) in (float, int) and 0 <= score <= 1
                and math.isfinite(row["runtime_s"]) and row["runtime_s"] >= 0
                and DIGEST.fullmatch(row["submission_sha256"]), f"Invalid submission {row['id']}")
        if track == "B":
            require(row.get("extractionVerified") is True and DIGEST.fullmatch(row["fields_sha256"])
                    and DIGEST.fullmatch(row["input_sha256"]), f"Missing extraction replay {row['id']}")
    require(report["scores"] == run.summarize(rows), "Grade totals differ from task records")


def check_synthetic(report, catalog):
    rows = report["results"]
    require(report["version"] == catalog["version"] and len(rows) == 80 and
            len(set(r["id"] for r in rows)) == len(catalog["cases"]) == 80 and
            {r["id"]: r["solver"] for r in rows} == {r["id"]: r["solver"] for r in catalog["cases"]},
            "Synthetic coverage")
    for row in rows:
        require(row["classification"] == "SYNTHETIC" and row["status"] == "complete"
                and DIGEST.fullmatch(row["inputHash"]), f"Invalid synthetic case {row['id']}")
    return dict(count=len(rows), classification="SYNTHETIC", solvers=dict(Counter(r["solver"] for r in rows)),
                node=report["nodeVersion"], firstStarted=min(r["calculatedAt"] for r in rows),
                inputs={r["id"]: r["inputHash"] for r in rows})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--teamg", type=Path, default=ROOT / "runs/v7/reports/teamg-results.json")
    args = parser.parse_args()
    synthetic = check_synthetic(read(args.teamg), read(ROOT / "reports/teamg-catalog.json"))
    catalog = run.catalog(run.REPO)
    a, b = read(ROOT / "runs/v7/track-a.json"), read(ROOT / "runs/v7-track-b.json")
    check_track(a, "A", catalog)
    check_track(b, "B", catalog)
    result = dict(release=read(ROOT / "package.json")["version"], trackA=a, trackB=b,
                  trackC=None, teamg=synthetic, designApproval=False)
    path = ROOT / "runs/v7/development.json"
    path.write_text(json.dumps(result, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n")
    print(path, a["scores"], b["scores"], synthetic["solvers"])


if __name__ == "__main__":
    main()
