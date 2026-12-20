"""Repeat equal-budget offline trials and compare paired official numeric scores."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
from hashlib import sha256
from itertools import combinations
import json
import math
import os
from pathlib import Path
import platform
import random
import re
from statistics import mean
import subprocess
from types import SimpleNamespace
import uuid

from bench import run as bench

IDENTITY = {"name", "model_id", "model_version", "reasoning"}
COUNTERS = ("tool_calls", "solver_calls", "convergence_failures")
FIELDS = {"image", "solver_sha256", "tools", "tasks", "agents", "repetitions",
          "timeout_s", "memory_mib", "seed"}
HASH = r"[0-9a-f]{64}"


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def validate(config):
    check(isinstance(config, dict) and config.keys() == FIELDS, "Invalid competition keys")
    check(re.fullmatch("sha256:" + HASH, config["image"]), "Use an immutable local image ID")
    check(re.fullmatch(HASH, config["solver_sha256"]), "Supply solver SHA-256")
    for k, lo, hi in [("timeout_s", 1, 14400), ("memory_mib", 64, 65536),
                      ("repetitions", 1, 100), ("seed", 0, 2**31 - 1)]:
        check(type(config[k]) is int and lo <= config[k] <= hi, f"Invalid {k}")
    for k, pattern in [("tasks", r"[a-z0-9-]+"), ("tools", r"[a-z_0-9]+")]:
        values = config[k]
        check(isinstance(values, list) and values and all(re.fullmatch(pattern, v) for v in values)
              and len(values) == len(set(values)), f"Invalid or duplicate {k}")
    agents = config["agents"]
    check(isinstance(agents, list) and 2 <= len(agents) <= 16, "Expected 2 to 16 agents")
    for a in agents:
        check(isinstance(a, dict) and a.keys() == IDENTITY and all(
            isinstance(v, str) and 1 <= len(v.strip()) <= 200 for v in a.values()), "Incomplete agent identity")
    check(len({a["name"] for a in agents}) == len(agents), "Duplicate agent name")


def schedule(config):
    """Randomize order within pairs. Same per-task seed for each participant."""
    rng = random.Random(config["seed"])
    tasks = list(config["tasks"])
    agents = list(enumerate(config["agents"]))
    for n in range(config["repetitions"]):
        rng.shuffle(tasks)
        for task in tasks:
            seed = rng.getrandbits(32)
            rng.shuffle(agents)
            for idx, agent in agents:
                yield n, task, idx, {**agent, "solver_sha256": config["solver_sha256"],
                                     "tools": config["tools"], "seed": seed}


def validate_telemetry(meta, expected):
    check(isinstance(meta, dict) and all(meta.get(k) == v for k, v in expected.items()),
          "Agent identity, seed, tools or solver mismatch")
    for key in COUNTERS:
        check(type(meta.get(key)) is int and meta[key] >= 0, "Invalid " + key)
    tokens, cost = meta.get("tokens"), meta.get("estimated_cost_usd")
    check(tokens is None or type(tokens) is int and tokens >= 0, "Invalid token count")
    check(cost is None or type(cost) in (int, float) and math.isfinite(cost) and cost >= 0,
          "Invalid cost")
    return {**expected, **{k: meta.get(k) for k in [*COUNTERS, "tokens", "estimated_cost_usd"]}}


def telemetry(folder, expected):
    return validate_telemetry(json.loads(bench.safe_read(folder / "agent.json")), expected)


def execute(config, repo, root):
    validate(config)
    tasks = {t["id"]: t for t in bench.catalog(repo)}
    check(set(config["tasks"]) <= tasks.keys(), "Unknown official task")
    info = json.loads(subprocess.check_output(
        ["docker", "image", "inspect", config["image"]], timeout=20))[0]
    check(info["Id"] == config["image"] and
          (info["Config"].get("Labels") or {}).get("org.geoflow.solver.sha256") == config["solver_sha256"],
          "Image / solver mismatch")
    root.mkdir(parents=True, exist_ok=False)
    rows = []
    trials = dict(config=config, commit=bench.PIN, grader="official numeric --no-judge",
                  host=platform.platform(), machine=platform.machine(), cpus_per_trial=1,
                  timestamp=datetime.now(timezone.utc).isoformat(), rows=rows)
    for rep, slug, idx, agent in schedule(config):
        dest = root / f"repeat-{rep}" / f"agent-{idx}"
        options = SimpleNamespace(repo=repo, timeout=config["timeout_s"], memory=config["memory_mib"],
                                  blind_image=config["image"], agent_config=agent)
        row = bench.attempt(options, tasks[slug], dest)
        manifest = dest / slug / "input.json"
        row.update(agent=agent["name"], repetition=rep, seed=agent["seed"],
                   input_hash=sha256(manifest.read_bytes()).hexdigest() if manifest.exists() else None,
                   invalid_submission=row["status"] == "INVALID")
        try:
            row["telemetry"] = telemetry(dest / slug / "output", agent)
        except (OSError, ValueError, TypeError, OverflowError, RecursionError):
            row["telemetry"] = None
            if row["status"] == "GRADED":
                row.update(status="INVALID_TELEMETRY", score=None)
        rows.append(row)
        bench.save(root / "trials.json", trials)
    return trials


def interval(groups, seed, draws=2000):
    """Stratify by tier and resample tasks, preserving all within-task pairs."""
    count = sum(map(len, groups.values()))
    if not any(len(group) >= 2 for group in groups.values()):
        return None
    rng = random.Random(seed)
    values = sorted(sum(sum(rng.choices(group, k=len(group))) for group in groups.values()) / count
                    for _ in range(draws))
    return [values[int(.025 * draws)], values[int(.975 * draws) - 1]]


def report(trials):
    c = trials["config"]
    validate(c)
    check(trials["commit"] == bench.PIN and trials["grader"] == "official numeric --no-judge",
          "Protocol mismatch")
    agents = [a["name"] for a in c["agents"]]
    expected = {(n, slug, a["name"]): a for n, slug, _, a in schedule(c)}
    hashes, rows = {}, {}
    for r in trials["rows"]:
        key = r["repetition"], r["id"], r["agent"]
        check(key not in rows and key in expected and expected[key]["seed"] == r["seed"], "Unpaired row")
        if r["telemetry"] is not None:
            validate_telemetry(r["telemetry"], expected[key])
        if r["status"] == "GRADED":
            check(type(r["score"]) in (float, int) and 0 <= r["score"] <= 1 and r["telemetry"] is not None,
                  "Invalid score or missing telemetry")
        else:
            check(r["score"] is None, "Score for failed task")
        check(r["input_hash"] and r["tier"] in ("A", "B", "C"), "Missing task manifest or tier")
        identity = r["input_hash"], r["tier"]
        check(hashes.setdefault(r["id"], identity) == identity, "Task data mismatch")
        rows[key] = r
    check(rows.keys() == expected.keys(), "Incomplete trial matrix")
    result = {}
    for tier in ["overall", "A", "B", "C"]:
        tasks = [slug for slug in c["tasks"] if tier == "overall" or hashes[slug][1] == tier]
        if not tasks:
            continue
        stats, differences = {}, []
        for name in agents:
            group = [r for r in rows.values() if r["agent"] == name and r["id"] in tasks]
            failures = Counter(r["status"] for r in group if r["status"] != "GRADED")
            stats[name] = dict(score=bench.summarize(group)["overall"], trials=len(group),
                               completion_rate=(len(group) - sum(failures.values())) / len(group),
                               failures=dict(failures))
        for left, right in combinations(agents, 2):
            delta, groups = {}, defaultdict(list)
            if all(stats[a]["score"] is not None for a in (left, right)):
                for task in tasks:
                    delta[task] = mean((rows[n, task, left]["score"] or 0) - (rows[n, task, right]["score"] or 0)
                                       for n in range(c["repetitions"]))
                    groups[hashes[task][1]].append(delta[task])
            differences.append(dict(left=left, right=right, paired_task_differences=delta,
                                    mean_difference=mean(delta.values()) if delta else None,
                                    bootstrap_95=interval(groups, c["seed"])))
        result[tier] = dict(agents=stats, comparisons=differences)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["run", "report"])
    parser.add_argument("file", type=Path)
    parser.add_argument("--repo", type=Path, default=Path(os.environ.get("GEOFEM_BENCH", bench.REPO)))
    args = parser.parse_args()
    payload = json.loads(args.file.read_text())
    if args.action == "run":
        root = bench.ROOT / "runs" / "competition" / uuid.uuid4().hex
        print(root, flush=True)
        payload = execute(payload, args.repo.resolve(), root)
    else:
        root = args.file.parent
    comparison = report(payload)
    bench.save(root / "comparison.json", comparison)
    print(root / "comparison.json")
    if any(r["status"] != "GRADED" for r in payload["rows"]):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
