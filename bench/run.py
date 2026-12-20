"""GeoFEM-Bench coordinator. Only the trusted coordinator can stage grades.
No score, grader process or reference data enters a blind task container.
"""
import argparse
import hashlib
import html
import json
import math
import os
from pathlib import Path
import platform
import re
import resource
import signal
import subprocess
import sys
import tempfile
import time
import uuid
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
PIN = "a67ea121d383f185dde19c24694849da604b08f8"
VERSION = "0.2.1"
# Coordinators and CLI must use the same checkout even in split CI workspaces.
def repository():
    value = os.environ.get("GEOFEM_BENCH")
    return Path(value).resolve() if value else ROOT.parent / "GeoFEM-Bench"


REPO = repository()
BASE = ROOT / "reports" / "benchmark-summary.json"
THREADS = {"OPENBLAS_NUM_THREADS": "1", "OMP_NUM_THREADS": "1", "MKL_NUM_THREADS": "1"}


def save(file, obj):
    file.parent.mkdir(parents=True, exist_ok=True)
    scratch = file.with_suffix(".tmp")
    scratch.write_text(json.dumps(obj, indent=2, ensure_ascii=False, allow_nan=False) + "\n")
    scratch.replace(file)


def git(repo, *args):
    return subprocess.check_output(["git", "--no-replace-objects", "-C", repo, *args], timeout=30)


def blob(repo, path):
    return git(repo, "show", f"{PIN}:{path}")


def catalog(repo):
    rows = json.loads(blob(repo, "index.json"))
    if (len({t['id'] for t in rows}) != 54 or
            [sum(t['tier'] == tier for t in rows) for tier in "ABC"] != [45, 6, 3] or
            any(not re.fullmatch("[a-z0-9-]+", t['id']) for t in rows)):
        raise ValueError("Unexpected official catalog")
    return rows


def prepare(repo, slug, public):
    base = f"tasks/{slug}/"
    data = git(repo, "ls-tree", "-r", "--name-only", PIN, base + "environment/data/").decode().splitlines()
    manifest = {}
    for name in [base + "instruction.md", *data]:
        rel = name.removeprefix(base)
        if rel != "instruction.md" and not re.fullmatch(r"environment/data/[a-zA-Z0-9_.-]+", rel):
            raise ValueError("Unsafe task asset")
        raw = blob(repo, name)
        dest = public / rel
        dest.parent.mkdir(exist_ok=True, parents=True)
        dest.write_bytes(raw)
        manifest[rel] = hashlib.sha256(raw).hexdigest()
    return manifest


def docker_command(image, public, output, slug, mb, name):
    # An immutable, reviewed solver image. No checkout, previous outputs or home mounts.
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", image):
        raise ValueError("Supply local Docker image ID (sha256:...)")
    if os.getuid() == 0:
        raise ValueError("Run blind trials as an unprivileged coordinator")
    return ["docker", "run", "--pull=never", "--rm", "--name", name, "--network=none",
            "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
            "--pids-limit=64", "--memory", f"{mb}m", "--memory-swap", f"{mb}m", "--cpus=1",
            "--user", f"{os.getuid()}:{os.getgid()}", "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m",
            "--mount", f"type=bind,source={public},target=/public,readonly",
            "--mount", f"type=bind,source={output},target=/app/output",
            "--workdir", "/app/output", image, slug, "/public", "/app/output"]


def execute(cmd, output, timeout, mb, name=None):
    def limits():
        if not name:
            resource.setrlimit(resource.RLIMIT_AS, (mb * 2**20,) * 2)
        resource.setrlimit(resource.RLIMIT_FSIZE, (32 * 2**20,) * 2)

    env = {"PATH": os.defpath, "HOME": str(output), **THREADS} if not name else None
    start = time.monotonic()
    with (output.parent / "solver.log").open("wb") as log:
        proc = subprocess.Popen(cmd, cwd=output, env=env, stdin=subprocess.DEVNULL, stdout=log,
                                stderr=log, start_new_session=True, preexec_fn=limits)
        expired = False
        while True:
            pid, status, stats = os.wait4(proc.pid, os.WNOHANG)
            if pid:
                proc.returncode = os.waitstatus_to_exitcode(status)
                break
            if time.monotonic() - start >= timeout and not expired:
                expired = True
                os.killpg(proc.pid, signal.SIGKILL)
                if name:
                    subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=15, check=True)
            time.sleep(.01)
    return {"exit_code": proc.returncode, "timeout": expired, "runtime_s": round(time.monotonic() - start, 4),
            "peak_rss_kib": None if name else stats.ru_maxrss // (1024 if sys.platform == "darwin" else 1)}


def safe_read(path):
    info = path.lstat()
    if path.is_symlink() or not path.is_file() or info.st_nlink != 1 or info.st_size > 2**20:
        raise ValueError("Rejected non-regular, linked or oversized submission")
    return path.read_bytes()


def submission(folder, task):
    def invalid(_):
        raise ValueError("Non-finite JSON number")

    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError("Duplicate submission key")
        return obj

    def finite(token):
        value = float(token)
        return value if math.isfinite(value) else invalid(token)

    def read(name):
        return json.loads(safe_read(folder / name), parse_constant=invalid,
                          parse_float=finite, object_pairs_hook=unique)

    answer = read("answer.json")
    evidence = read("evidence.json")
    report = safe_read(folder / "report.md").decode()
    if not all(isinstance(o, dict) for o in [answer, evidence]):
        raise ValueError("Missing object")
    q = answer.get("quantities")
    if (not report.strip() or answer.get("task") != task["id"] or not isinstance(answer.get("software"), str) or not answer["software"].strip()
            or not isinstance(q, dict) or not q or q.keys() != task["quantities"].keys()
            or any(type(v) not in (float, int) or not math.isfinite(v) for v in q.values())):
        raise ValueError("Bad answer or report")
    return answer, evidence


def grade(repo, slug, answer):
    # Deliberately no direct import of solver or official modules. Stage only the
    # official task grader, its input and a fresh canonical submission.
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        for name in ("grade.py", "reference.json"):
            (folder / name).write_bytes(blob(repo, f"tasks/{slug}/tests/{name}"))
        save(folder / "answer.json", answer)
        raw = subprocess.check_output([sys.executable, "-I", "grade.py", "--reference", "reference.json",
                                       "--answer", "answer.json", "--no-judge"],
                                      cwd=folder, timeout=30, env={}, stderr=subprocess.PIPE)
        result = json.loads(raw)
    if result["task"] != slug or not 0 <= result["numeric"] <= 1:
        raise ValueError("Official grader contract failed")
    errors = {}
    for item in result["quantities"]:
        if item["reported"] is not None:
            target = item["reference"]
            err = abs(item["reported"] - target)
            errors[item["quantity"]] = {"absolute": err, "relative": err / abs(target) if target else None,
                                        "score": item["score"], "unit": item["unit"]}
    return {"score": result["numeric"], "errors": errors, "status": "GRADED"}


def attempt(args, task, root):
    slug = task["id"]
    public, output = root / slug / "public", root / slug / "output"
    output.mkdir(parents=True)
    row = {key: task[key] for key in ("id", "tier", "title")}
    row.update(status="FAILED", score=None)
    stage = "PREPARATION"
    try:
        save(output.parent / "input.json", prepare(args.repo, slug, public))
        name = None
        if args.blind_image:
            name = "geoflow-" + uuid.uuid4().hex
            cmd = docker_command(args.blind_image, public, output, slug, args.memory, name)
            if hasattr(args, "agent_config"):
                cmd[-4:-4] = ["--env", "GEOFLOW_TRIAL=" + json.dumps(args.agent_config, separators=(",", ":"), allow_nan=False)]
        elif args.solver.is_file():
            cmd = [sys.executable, "-B", args.solver, slug, public, output]
        else:
            return dict(row, status="UNAVAILABLE", reason="No FE adapter installed")
        stage = "SOLVER"
        statement = (public / 'instruction.md').read_text()
        budget = re.search(r"^You have ([0-9]+) minutes for this task", statement, re.M)
        if not budget:
            raise ValueError("Missing official time limit")
        row["timeout_s"] = min(args.timeout, int(budget[1])*60)
        row.update(execute(cmd, output, row["timeout_s"], args.memory, name))
        if row["timeout"]:
            return dict(row, status="TIMEOUT")
        if name and row["exit_code"] in (125, 126, 127):
            return dict(row, status="FAILED", reason="Container startup failed")
        if row["exit_code"]:
            return dict(row, status={3: "UNSUPPORTED", 4: "UNCONVERGED"}.get(row["exit_code"], "FAILED"))
        stage = "INVALID"
        answer, evidence = submission(output, task)
        if (type(evidence.get("converged")) is not bool or evidence.get("task") != slug or evidence.get("software") != answer["software"] or
                any(type(evidence.get(k)) is not int or evidence[k] < 1 for k in ("elements", "dofs"))):
            raise ValueError("Missing solver provenance or mesh dimensions")
        for key in ("elements", "dofs", "converged"):
            row[key] = evidence.get(key)
        if row["converged"] is not True:
            return dict(row, status="UNCONVERGED")
        row["submission_sha256"] = hashlib.sha256(safe_read(output / "answer.json")).hexdigest()
        stage = "GRADER"
        row.update(grade(args.repo, slug, answer))
    except (OSError, ValueError, TypeError, KeyError, OverflowError, RecursionError, subprocess.SubprocessError) as exc:
        row.update(status="INVALID" if stage == "INVALID" else "FAILED", reason=f"{stage} {type(exc).__name__}")
    return row


def summarize(rows):
    scores = {}
    for tier in [*"ABC", "overall"]:
        group = [r for r in rows if r["tier"] == tier or tier == "overall"]
        # No denominator inflation by dropping missing or unsupported answers.
        scores[tier] = (sum(r["score"] or 0 for r in group) / len(group)
                        if any(r["status"] == "GRADED" for r in group) else None)
    return scores


def render(report, file):
    esc = lambda x: html.escape(str(x if x is not None else "—"))
    cols = ["id", "tier", "status", "score", "runtime_s", "peak_rss_kib", "elements", "dofs"]
    body = "".join("<tr>" + "".join(f"<td>{esc(row.get(k))}</td>" for k in cols) + "</tr>"
                   for row in report["tasks"])
    file.write_text("<!doctype html><meta charset=utf-8><title>GeoFlow verification</title>"
                    "<style>body{font:16px system-ui;margin:3%}td,th{padding:.4em;text-align:left}"
                    "tr:nth-child(even){background:#eef5fa}</style><h1>GeoFEM-Bench " +
                    esc(report['version']) + " · " + esc(report["mode"]) + "</h1><p>" +
                    esc(report['timestamp']) + " · " + esc(report['commit']) +
                    "</p><p>Numeric only, missing = zero. No graded attempts = —.</p><p>" +
                    esc(report["scores"]) + "</p><table><tr>" +
                    "".join(f"<th>{c}</th>" for c in cols) + "</tr>" + body + "</table>")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("command", choices=["list", "baseline", "all", "tier-a", "tier-b", "tier-c", "report"])
    ap.add_argument("--repo", type=Path, default=REPO)
    ap.add_argument("--solver", type=Path, default=ROOT / "numerical/solve.py")
    ap.add_argument("--blind-image", help="Immutable Docker image ID containing agent or solver entrypoint")
    ap.add_argument("--timeout", type=int, default=14400)
    ap.add_argument("--memory", type=int, default=2048, help="MiB")
    ap.add_argument("--task", help="Restrict development run to one task")
    ap.add_argument("--report-file", type=Path)
    args = ap.parse_args()
    args.repo, args.solver = args.repo.resolve(), args.solver.resolve()
    if not 1 <= args.timeout <= 14400 or args.memory < 64:
        ap.error("Expected 1..14400 s timeout and at least 64 MiB")
    if args.command == "report":
        report = json.loads((args.report_file or BASE).read_text())
        path = ROOT / "runs/benchmark.html"
        path.parent.mkdir(exist_ok=True)
        render(report, path)
        print(path)
        return
    if args.command == "list" and not args.repo.is_dir():
        tasks = json.loads((ROOT / "reports/benchmark-readiness.json").read_text())["tasks"]
    else:
        tasks = catalog(args.repo)
    if args.command == "list":
        for t in tasks:
            print(t["tier"], t["id"], t["title"])
        return
    selected = [t for t in tasks if (not args.command.startswith("tier-") or t['tier'] == args.command[-1].upper())
                and (not args.task or args.task == t["id"])]
    if not selected:
        ap.error("No matching task")
    if args.blind_image:
        subprocess.run(["docker", "image", "inspect", args.blind_image], check=True, stdout=subprocess.DEVNULL)
    stamp = datetime.now(timezone.utc)
    root = ROOT / "runs" / "bench" / stamp.strftime("%Y%m%dT%H%M%S.%fZ")
    root.mkdir(parents=True)
    rows = []
    report = dict(version=VERSION, commit=PIN, mode="blind-container" if args.blind_image else "development",
                  timestamp=stamp.isoformat(), tasks=rows, environment=dict(platform=platform.platform(),
                  python=platform.python_version(), cpus=os.cpu_count(), memory_mib=args.memory,
                  timeout_s=args.timeout, image=args.blind_image))
    if not args.blind_image and args.solver.is_file():
        report["adapter_sha256"] = hashlib.sha256(args.solver.read_bytes()).hexdigest()
        if args.solver == ROOT / "numerical/solve.py":
            files = list(args.solver.parent.glob("*.py")) + [args.solver.parent / "inputs.json",
                                                             args.solver.parent / "requirements.txt"]
            report["source_sha256"] = {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                                       for p in sorted(files) if p.is_file() and not p.name.startswith("test")}
    for t in selected:
        row = attempt(args, t, root)
        print(row["tier"], row["id"], row["status"], row["runtime_s"] if "runtime_s" in row else "", flush=True)
        rows.append(row)
        save(root / "history.json", report)
    report["scores"] = summarize(rows)
    save(root / "history.json", report)
    render(report, root / "index.html")
    dest = args.report_file or (BASE if args.command == "all" and not args.task and not args.blind_image
                                else root / "summary.json")
    save(dest, report)
    print(dest, report["scores"])
    if any(r["status"] in {"FAILED", "INVALID", "UNCONVERGED", "TIMEOUT", "UNAVAILABLE"} for r in rows):
        sys.exit(1)


if __name__ == "__main__":
    main()
