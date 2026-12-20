"""Trusted offline coordinator. Fresh containers, no mounts, MCP responses only."""

import argparse, base64, hashlib, itertools, json, math, os, random, re, signal
import statistics, subprocess, sys, tempfile, time, uuid
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from bench import run as bench
from tracks.decks import take
from tracks.provenance import inspect_fields


def encode(data):
    return json.dumps(data, allow_nan=False, separators=(",", ":")).encode()


def command(image, name, cfg):
    if not re.fullmatch("sha256:[0-9a-f]{64}", image):
        raise ValueError("Require immutable image")
    return [
        "docker",
        "run",
        "-i",
        "--name",
        name,
        "--rm",
        "--network=none",
        "--pull=never",
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--user=65534:65534",
        "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=32m",
        "--pids-limit=64",
        "--log-driver=none",
        f"--memory={cfg['memoryMiB']}m",
        f"--memory-swap={cfg['memoryMiB']}m",
        f"--cpus={cfg['cpus']}",
        image,
    ]


@contextmanager
def box(image, cfg):
    name = "geoflow-" + uuid.uuid4().hex
    with subprocess.Popen(
        command(image, name, cfg),
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    ) as proc:
        try:
            yield proc
        finally:
            proc.stdin.close()
            try:
                proc.wait(timeout=1)
            except subprocess.TimeoutExpired:
                subprocess.run(
                    ["docker", "rm", "-f", name], timeout=8, capture_output=True
                )
                proc.kill()


def send(proc, data):
    proc.stdin.write(encode(data) + b"\n")
    proc.stdin.flush()


def read(proc, limit):
    line = proc.stdout.readline(limit + 1)
    if not line or len(line) > limit:
        raise ValueError("Missing or oversized message")

    def unique(pairs):
        if len(dict(pairs)) != len(pairs):
            raise ValueError("Duplicate key")
        return dict(pairs)

    msg = json.loads(line, object_pairs_hook=unique)
    if not isinstance(msg, dict):
        raise ValueError("JSON object required")
    encode(msg)
    return msg


def cases(count):
    """Generate after freeze. The reference implementation is confined to the grading image."""
    rng = random.SystemRandom()
    for i in range(count):
        if i % 2:
            c = dict(
                family="darcy",
                length=round(rng.uniform(2, 19), 3),
                k=float("%.7g" % 10 ** rng.uniform(-8, -4)),
                head=round(rng.uniform(1, 8), 4),
            )
            text = "Steady horizontal seepage. Homogeneous unit-area column length={length} m, k={k} m/s, upstream head={head} m, downstream zero. Report positive specific discharge in m/s.".format(
                **c
            )
        else:
            c = dict(
                family="confined",
                width=round(rng.uniform(1, 9), 3),
                height=round(rng.uniform(2, 20), 3),
                E=rng.randint(7, 70) * 1000000,
                nu=round(rng.uniform(0.13, 0.38), 4),
                q=rng.randint(10, 100) * 1000,
            )
            text = "Plane strain, confined dry homogeneous elastic layer. width={width} m, height={height} m, E={E} Pa, nu={nu}, uniform surcharge q={q} Pa. Smooth rigid walls and base, zero self-weight. Report positive top settlement in m.".format(
                **c
            )
        yield dict(statement=text, inputs={}, keys=["value"]), c


def public(repo, slug):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)
        manifest = bench.prepare(repo, slug, path)
        return dict(
            statement=(path / "instruction.md").read_text(),
            inputs={
                k: base64.b64encode((path / k).read_bytes()).decode()
                for k in manifest
                if k != "instruction.md"
            },
        )


def extract(message, history, keys, case):
    if set(message) != {"submit", "outputs"} or type(message["submit"]) != int:
        raise ValueError("Submit only extraction paths")
    data = history[message["submit"]]
    if set(message["outputs"]) != set(keys) or not data.get("converged"):
        raise ValueError("Incomplete or unconverged")
    answers = {}
    for key, (path, scale) in message["outputs"].items():
        # Only allow scalar data from solved fields, without model metadata.
        allowed = set(
            (
                "states history frequencyHz cases observations strain stress u pressure displacement settlement "
                "discharge velocity factor lastEquilibratedFactor peakAccelerationG amplification "
                "contraction degree firstYieldPressure forcePerLength hoopX hoopY meanWallDisplacement "
                "peakMoment plasticRadius q thrust tipForce volumeStrain peak peakDepth screenBracket "
                "normalDisplacement shearDisplacement flux reactions"
            ).split()
        )
        if (
            not isinstance(path, list)
            or not 1 <= len(path) <= 10
            or type(path[0]) != str
            or any(
                type(part) != int and (type(part) != str or part not in allowed)
                for part in path
            )
        ):
            raise ValueError("Not a calculated field")
        if case.get("family") == "confined":
            if (
                path != ["states", -1, "observations", 0, "u", 1]
                or scale != -1
                or data["model"]["analysis"] != "elastic"
            ):
                raise ValueError("Expected elastic settlement")
        elif case.get("family") == "darcy":
            if (
                path != ["states", 0, "discharge", 0]
                or scale != 1
                or data["model"]["physics"] != "flow"
            ):
                raise ValueError("Expected line flux")
        answers[key] = take(data, path, scale)
    return answers


def validate_rpc(msg, seen):
    if not (
        set(msg) == {"jsonrpc", "id", "method", "params"}
        and msg["jsonrpc"] == "2.0"
        and type(msg["id"]) == int
        and msg["id"] > 0
        and msg["id"] not in seen
        and msg["method"] == "tools/call"
    ):
        raise ValueError("Only fresh tool call ids")
    params = msg["params"]
    if (
        set(params) != {"name", "arguments"}
        or params["name"] != "solve_model"
        or set(params["arguments"]) != {"model"}
    ):
        raise ValueError("Only solve_model")
    seen.add(msg["id"])


def trial(cfg, image, job, case, log, repo):
    start = time.monotonic()
    stats = dict(
        calls=0,
        solverFailures=0,
        score=0,
        status="INVALID",
        inputDigest=hashlib.sha256(encode(job)).hexdigest(),
    )
    history = {}
    seen = set()

    def event(label, m):
        log.write(encode([label, m]) + b"\n")
        log.flush()

    def timeout(*args):
        raise TimeoutError()

    signal.signal(signal.SIGALRM, timeout)
    signal.alarm(cfg["seconds"])
    try:
        with box(cfg["solver"], cfg) as solver, box(image, cfg) as agent:

            def rpc(request):
                event("request", request)
                send(solver, request)
                if "id" in request:
                    reply = read(solver, 24 * 2**20)
                    event("response", reply)
                    if reply.get("id") != request["id"] or "result" not in reply:
                        raise ValueError("MCP response")
                    return reply

            rpc(
                dict(
                    jsonrpc="2.0",
                    id=-2,
                    method="initialize",
                    params=dict(
                        protocolVersion="2025-06-18",
                        capabilities={},
                        clientInfo=dict(name="assessor", version="1"),
                    ),
                )
            )
            rpc(dict(jsonrpc="2.0", method="notifications/initialized"))
            tools = rpc(dict(jsonrpc="2.0", id=-1, method="tools/list", params={}))[
                "result"
            ]["tools"]
            if [t["name"] for t in tools] != ["solve_model"]:
                raise ValueError("Tool inventory")
            event("job", job)
            send(agent, dict(**job, tools=tools, documentation=cfg["documentation"]))
            while True:
                msg = read(agent, 2 * 2**20)
                event("agent", msg)
                if "submit" in msg:
                    answers = extract(msg, history, job["keys"], case)
                    stats["provenance"] = inspect_fields(case, history[msg["submit"]])
                    break
                validate_rpc(msg, seen)
                if len(seen) > cfg["calls"]:
                    raise ValueError("Tool call budget")
                stats["calls"] += 1
                reply = rpc(msg)
                result = reply["result"]
                if result.get("isError"):
                    stats["solverFailures"] += 1
                else:
                    data = result["structuredContent"]["data"]
                    if data.get("converged") is True:
                        history[msg["id"]] = data
                send(agent, reply)
            stats.update(runtime=round(time.monotonic() - start, 4), status="GRADING")
        signal.alarm(35)
        # Worker and solver have exited before any official grade assets are requested.
        with box(cfg["grader"], cfg) as grader:
            if "slug" in case:
                materials = {
                    k: bench.blob(
                        repo, "tasks/" + case["slug"] + "/tests/" + k
                    ).decode()
                    for k in ("reference.json", "grade.py")
                }
                send(
                    grader,
                    dict(
                        materials=materials,
                        answer=dict(
                            software="GeoFlow MCP",
                            task=case["slug"],
                            quantities=answers,
                        ),
                    ),
                )
            else:
                send(grader, dict(case=case, received=answers["value"]))
            result = read(grader, 16384)
            if not 0 <= result["score"] <= 1:
                raise ValueError("Invalid grade")
            stats.update(**result, status="GRADED")
    except (
        TypeError,
        KeyError,
        IndexError,
        ValueError,
        RuntimeError,
        AttributeError,
        ArithmeticError,
        OSError,
        subprocess.SubprocessError,
    ) as exc:
        if stats["status"] == "GRADING":
            stats["status"] = "GRADER_FAILURE"
        if isinstance(exc, TimeoutError):
            stats["status"] = "TIMEOUT"
        stats.update(reason=type(exc).__name__, detail=str(exc)[:160])
    finally:
        signal.alarm(0)
    stats.setdefault("runtime", round(time.monotonic() - start, 4))
    return stats


def summarize(rows):
    result = {}
    for name in sorted({r["agent"] for r in rows}):
        for tier in ["overall", *sorted({r["tier"] for r in rows})]:
            batch = [
                r
                for r in rows
                if r["agent"] == name and (r["tier"] == tier or tier == "overall")
            ]
            n = len(batch)
            if not n:
                continue
            done = sum(r["status"] == "GRADED" for r in batch)
            calls = sum(r["calls"] for r in batch)
            by_task = {}
            for r in batch:
                by_task.setdefault(r["inputDigest"], []).append(r["score"])
            scores = [statistics.mean(x) for x in by_task.values()]
            rng = random.Random(90)
            bs = (
                sorted(
                    statistics.mean(rng.choices(scores, k=len(scores)))
                    for _ in range(1000)
                )
                if len(scores) >= 2 and done == n
                else []
            )
            result[name + "/" + tier] = dict(
                bootstrap95=[bs[24], bs[974]] if bs else None,
                n=n,
                completion=done / n,
                invalid=sum(r["status"] == "INVALID" for r in batch) / n,
                score=sum(r["score"] for r in batch) / n if done else None,
                solverFailureRate=sum(r["solverFailures"] for r in batch) / calls
                if calls
                else None,
                toolCalls=calls,
                seconds=sum(r["runtime"] for r in batch),
            )
    # Pair on identical inputs, clustering repeated runs of the same task.
    paired = {}
    for a, b in itertools.combinations(sorted({r["agent"] for r in rows}), 2):

        def mean(name, digest):
            return statistics.mean(
                r["score"]
                for r in rows
                if r["agent"] == name and r["inputDigest"] == digest
            )

        diffs = [
            mean(a, d) - mean(b, d) for d in sorted({r["inputDigest"] for r in rows})
        ]
        rng = random.Random(49)
        samples = sorted(
            statistics.mean(rng.choices(diffs, k=len(diffs))) for _ in range(2000)
        )
        paired[a + " minus " + b] = dict(
            mean=statistics.mean(diffs),
            inputs=len(diffs),
            ci95=[samples[49], samples[1949]] if len(diffs) > 1 else None,
        )
    return dict(byAgent=result, paired=paired)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("freeze", type=Path)
    p.add_argument("--repo", type=Path, default=bench.REPO)
    p.add_argument("--official", action="store_true")
    p.add_argument("--count", type=int, default=6)
    p.add_argument("--repeat", type=int, default=1)
    p.add_argument(
        "--out", type=Path, default=ROOT / "runs" / ("trial-" + uuid.uuid4().hex)
    )
    args = p.parse_args()
    cfg = json.loads(args.freeze.read_text())
    if not (
        1 <= args.repeat <= 100
        and 1 <= args.count <= 1000
        and 1 <= cfg["calls"] <= 50
        and 1 <= cfg["seconds"] <= 7200
    ):
        raise ValueError("Budget")
    agents = cfg["agents"]
    if not agents or set(agents) != set(cfg["models"]):
        raise ValueError("Missing model manifest")
    if cfg["coordinator"] != hashlib.sha256(Path(__file__).read_bytes()).hexdigest():
        raise ValueError("Coordinator changed after freeze")
    if args.official and "rules" in agents:
        raise ValueError("Fixture is holdout only. Supply a separate frozen agent.")
    for image in [cfg["solver"], cfg["grader"], *agents.values()]:
        command(image, "preflight", cfg)
        subprocess.run(
            ["docker", "image", "inspect", image], check=True, stdout=subprocess.DEVNULL
        )
    args.out.mkdir(parents=True, exist_ok=False)
    digest = hashlib.sha256(args.freeze.read_bytes()).hexdigest()
    (args.out / "frozen.json").write_bytes(args.freeze.read_bytes())
    jobs = (
        (
            (
                dict(**public(args.repo, t["id"]), keys=list(t["quantities"])),
                dict(slug=t["id"], tier=t["tier"]),
            )
            for t in bench.catalog(args.repo)
        )
        if args.official
        else cases(args.count)
    )
    rows = []
    for i, (job, case) in enumerate(jobs):
        bench.save(args.out / f"input-{i}.json", job)
        for rep in range(args.repeat):
            for j, (agent, image) in enumerate(agents.items()):
                path = args.out / f"{i}-{rep}-{j}.jsonl"
                with path.open("xb") as log:
                    row = trial(cfg, image, job, case, log, args.repo)
                row.update(
                    agent=agent,
                    model=cfg["models"][agent],
                    tier=case.get("tier", "holdout"),
                    family=case.get("family", case.get("slug")),
                    repeat=rep,
                    transcript=hashlib.sha256(path.read_bytes()).hexdigest(),
                )
                rows.append(row)
                print(row, flush=True)
                bench.save(args.out / "history.json", rows)
    bench.save(
        args.out / "report.json",
        dict(
            mode="offline public" if args.official else "synthetic protocol trial",
            freeze=digest,
            images={k: v for k, v in cfg.items() if k != "documentation"},
            rows=rows,
            summary=summarize(rows),
        ),
    )
    if any(r["status"] != "GRADED" for r in rows):
        return 1


if __name__ == "__main__":
    sys.exit(main())
