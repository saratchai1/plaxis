"""Compare a fresh v5 archive after running all five baseline commands with committed v5 evidence."""

from pathlib import Path
import json, re, sys, subprocess, collections

BASE = "ebf61dcdfea8dc2ae34c4bef0207790899b35da0"
root, log = map(Path, sys.argv[1:])


def pair(file):
    path = f"reports/{file}.json"
    return json.loads(
        subprocess.check_output(["git", "show", BASE + ":" + path])
    ), json.loads((root / path).read_text())


def classify(slug):
    if slug.startswith("infinite-slope") or slug == "embankment-muar":
        return "HYBRID_METHOD"
    if slug.startswith(
        (
            "strip-footing",
            "cphi-strip",
            "prandtl",
            "circular-footing",
            "strip-load",
            "circular-load",
            "rigid-circular",
            "rectangular",
            "rankine",
            "rayleigh",
            "sheet-pile",
            "tunnel-inflow",
            "slope-griffiths",
        )
    ):
        return "TASK_SPECIFIC_FEM"
    return "REDUCED_ORDER_MODEL"


forms = dict(
    column="Tet10/Tet4 confined Biot",
    beam="Winkler beam",
    flow="Tet4 transient flow",
    bishop="Bishop limit equilibrium",
    ring="annular elasticity",
    drain="P1 radial drainage",
)
old, new = pair("benchmark-summary")


def compare(a, b, key, ignore):
    assert len(a[key]) == len(b[key])
    for x, y in zip(a[key], b[key], strict=True):
        assert {k: v for k, v in x.items() if k not in ignore} == {
            k: v for k, v in y.items() if k not in ignore
        }, x["id"]


compare(old, new, "tasks", {"peak_rss_kib", "runtime_s"})
assert old["commit"] == new["commit"] and old["source_sha256"] == new["source_sha256"]
_, team = pair("teamg-results")
compare(*pair("teamg-results"), "results", {"calculatedAt", "elapsedMs"})
test = (log / "v5-tests.log").read_text()


def count(key):
    return int(re.search(r"ℹ " + key + r" (\d+)", test)[1])


assert not count("fail") and "FAILED" not in test
python = sum(map(int, re.findall(r"Ran (\d+) tests", test)))
cross = (log / "v5-cross.log").read_text()
cross = json.loads(cross[cross.index("{") :])
rows = []
for row in new["tasks"]:
    key = row["id"]
    ev = json.loads(
        next(root.glob(f"runs/bench/*/{key}/output/evidence.json")).read_text()
    )
    rows.append(
        dict(
            id=key,
            method=classify(key),
            formulation=ev["formulation"],
            score=row["score"],
            matchedSubmission=row["submission_sha256"],
        )
    )
result = dict(
    base=BASE,
    officialPin=new["commit"],
    environment=new["environment"],
    run=new["timestamp"],
    tests=dict(
        node=count("pass"),
        python=python,
        failed=count("fail"),
        skipped=count("skipped"),
    ),
    developmentScores=new["scores"],
    matchingAnswers=len(rows),
    classification=collections.Counter(r["method"] for r in rows),
    tasks=rows,
    teamg=[
        dict(
            id=t["id"],
            scope=forms[t["solver"]],
            matchedInput=t["inputHash"],
            classification=t["classification"],
        )
        for t in team["results"]
    ],
    cross={k: cross[k] for k in ["maxAbsoluteDifference_m", "finalRelativeDifference"]},
)
print(result["classification"], result["tests"])
Path("reports/v5-reproduction.json").write_text(
    json.dumps(result, indent=2, ensure_ascii=False) + "\n"
)
