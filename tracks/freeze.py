"""Build isolated images from explicit file allowlists. Publish only content digests."""

from pathlib import Path
import hashlib
import json, subprocess, tempfile, shutil, sys, datetime

ROOT = Path(__file__).resolve().parents[1]
BASE = "python:3.12-slim@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14"


def build(role, wheels=None):
    with tempfile.TemporaryDirectory() as directory:
        context = Path(directory)
        lines = [
            "FROM " + BASE,
            "ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1",
            "WORKDIR /opt/geoflow",
        ]
        if role == "solver":
            if wheels is None:
                subprocess.run(
                    [
                        sys.executable,
                        "-m",
                        "pip",
                        "download",
                        "--only-binary=:all:",
                        "-d",
                        context / "wheels",
                        "clarabel==0.11.1",
                        "numpy==2.3.5",
                        "scipy==1.17.0",
                    ],
                    check=True,
                )
            else:
                (context / "wheels").mkdir()
                for library in ["numpy", "scipy", "clarabel", "cffi", "pycparser"]:
                    for file in Path(wheels).glob(library + "-*.whl"):
                        shutil.copy(file, context / "wheels")
            lines += [
                "COPY wheels /wheels",
                "RUN python -m pip install --no-index --find-links=/wheels numpy==2.3.5 scipy==1.17.0 clarabel==0.11.1",
            ]
            # Linux x86-64 Node installation with shared libraries compatible with debian slim.
            shutil.copy(shutil.which("node"), context / "node")
            lines += [
                "COPY --chmod=0755 node /usr/local/bin/node",
                "RUN node --version",
            ]
            shutil.copytree(
                ROOT / "mcp/node_modules", context / "mcp/node_modules", symlinks=True
            )
            for file in ("isolated.mjs", "bridge.mjs", "package.json"):
                shutil.copy(ROOT / "mcp" / file, context / "mcp")
            lines += ["COPY --chown=65534:65534 mcp mcp"]
            sources = {
                "general": "__init__ __main__ mesh nonlinear system ties site contact study",
                "mechanics": "__init__ checks column member point radial unsaturated fill earthworks limit",
                "continuum": "__init__ motion cavity layers stability seepage",
            }
            for lib, modules in sources.items():
                (context / lib).mkdir()
                for mod in modules.split():
                    file = ROOT / lib / (mod + ".py")
                    if file.is_symlink():
                        raise ValueError("Linked source")
                    shutil.copy(file, context / lib)
                lines += ["COPY --chown=65534:65534 " + lib + " " + lib]
            cmd = ["node", "mcp/isolated.mjs"]
        else:
            script = role + ".py"
            shutil.copy(ROOT / "tracks" / script, context)
            lines += ["COPY --chown=65534:65534 " + script + " ."]
            cmd = ["python", script]
        lines += ["USER 65534:65534", "ENTRYPOINT " + json.dumps(cmd)]
        (context / "Dockerfile").write_text("\n".join(lines) + "\n")
        subprocess.run(
            [
                "docker",
                "build",
                "--network=none",
                "--iidfile",
                context / "digest",
                context,
            ],
            check=True,
        )
        return (context / "digest").read_text().strip()


if __name__ == "__main__":
    import argparse

    p = argparse.ArgumentParser()
    p.add_argument("--wheels")
    p.add_argument("--out", type=Path, default=ROOT / "runs/freeze.json")
    p.add_argument("--agent", action="append", default=[], metavar="NAME=SHA256")
    p.add_argument(
        "--models", type=Path, help="Agent name to {id, version, reasoning} JSON"
    )
    a = p.parse_args()
    images = {
        "solver": build("solver", a.wheels),
        "grader": build("grader"),
        "agents": {} if a.agent else {"rules": build("agent")},
    }
    for spec in a.agent:
        name, sha = spec.split("=", 1)
        if name in images["agents"]:
            raise ValueError("Duplicate agent")
        images["agents"][name] = sha
    metadata = (
        json.loads(a.models.read_text())
        if a.models
        else dict(
            rules=dict(
                id="deterministic-protocol-fixture", version="1", reasoning="rules"
            )
        )
    )
    if metadata.keys() != images["agents"].keys() or any(
        not all(
            isinstance(m.get(k), str) and m[k] for k in ("id", "version", "reasoning")
        )
        for m in metadata.values()
    ):
        raise ValueError("Supply exact model metadata")
    images.update(
        models=metadata,
        documentation=(ROOT / "general/contract.md").read_text(),
        coordinator=hashlib.sha256(
            (ROOT / "tracks/trials.py").read_bytes()
        ).hexdigest(),
        seconds=45,
        calls=4,
        memoryMiB=768,
        cpus=1,
        created=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    )
    a.out.parent.mkdir(parents=True, exist_ok=True)
    with a.out.open("x") as f:
        json.dump(images, f, indent=2)
    print(a.out)
