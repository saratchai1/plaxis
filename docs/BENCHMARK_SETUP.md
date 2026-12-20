# Reproducing GeoFEM-Bench

GeoFlow pins [Sompote/GeoFEM-Bench v0.2.1](https://github.com/Sompote/GeoFEM-Bench/tree/a67ea121d383f185dde19c24694849da604b08f8), MIT © 2026 Sompote Youwai. See [upstream license](../bench/UPSTREAM-LICENSE) for reproduced public metadata. This revision has 54 Harbor tasks, 45 exact, six published and three field. Changes to HEAD and working files do not change inputs or grading. Use a fresh, trusted checkout outside the project. No official answers or grader are distributed with GeoFlow.

## Development runs

Linux, Python 3.12, Git and the numerical dependencies suffice. The numeric grader requires only Python's standard library.

```sh
git clone https://github.com/Sompote/GeoFEM-Bench.git ../GeoFEM-Bench
python -m venv .venv
. .venv/bin/activate
python -m pip install -r numerical/requirements.txt
python bench/run.py list
python bench/run.py tier-a --task terzaghi-consolidation --timeout 120 --memory 2048
python bench/run.py all
python bench/run.py report
python -m unittest discover -s bench -p 'test_*.py'
```

Set GEOFEM_BENCH to override the upstream path. The list command can also use the checked-in readiness file offline. baseline evaluates the full set with the current adapter and keeps the result under runs/bench. The archived benchmark-baseline.json records initial discovery with no adapter, reproducible with `python bench/run.py baseline --solver /nonexistent`. A zero solver exit requires answer.json in the official format, a nonempty report.md and evidence.json with matching task and software fields, boolean converged and positive integer mesh counts elements and dofs. Exit 3 means unsupported and 4 means nonconvergence. An omitted answer is never graded as a valid solution. The harness rejects non-finite values, extra quantities, symlink submissions and missing evidence. It cannot establish the engineering integrity of an agent's claims by itself. Review the raw solver evidence.

Development runs launch the trusted local adapter as `python solver.py TASK PUBLIC_DIR OUTPUT_DIR` from a fresh output directory with restricted environment, process address space and a wall clock timeout. They share the host filesystem and are ineligible for blind claims. Linux wait4 reports process peak RSS in KiB, excluding separate child processes. By default the public statement sets a per-task timeout of 30, 60, 90, 120 or 240 minutes. The --timeout flag caps this in seconds. An experiment using a shorter limit is a different protocol. Timeouts discard partial results under the GeoFlow convergence policy even if upstream would retain them.

## Blind runtime

A trusted coordinator holds the upstream checkout. Provide an audited, clean, immutable solver or offline agent image whose entrypoint accepts TASK PUBLIC_DIR OUTPUT_DIR. Exclude all previous submissions, graders, answers, reference material, benchmark-specific agent code and transcripts. As an example, the following exercises the isolated runtime with the GeoFlow development adapter. Its task-specific implementations make it a development verification run even under isolation.

```sh
docker build -f bench/Dockerfile -t geoflow-fem numerical/
python bench/run.py tier-a --blind-image "$(docker image inspect geoflow-fem --format '{{.Id}}')"
```

Use a local Linux Docker daemon and unprivileged host UID with matching bind-mount access. Each attempt starts a new read-only container, one CPU, memory and PID caps, no network, no capabilities, no Docker socket, two mounts only. PUBLIC_DIR contains only instruction.md and environment/data, including the public borehole records and site profiles where present. OUTPUT_DIR starts empty. No host credentials are passed. Use a quota-limited work volume and a dedicated worker for untrusted workloads. Docker container RSS is left null. No fallback to host execution on failure. Runtime isolation alone cannot prove model or operator blindness. No isolated competition or statistical superiority is asserted. A Linux Docker 29.9.2 smoke run with a development image built from local Python 3.12 wheels (NumPy 2.3.5 and SciPy 1.17.0) graded terzaghi-consolidation at 1.000 in 8.806 s wall time including startup. The initial image failed under non-root UID due to restricted source file permissions. Explicit read permissions on solver code fixed this. This test exercises the container and independent official grading path for a single development case. It does not qualify an agent. Where the daemon cannot validate the PyPI certificate chain, download pinned wheels with a trusted host using pip download --only-binary=:all: and stage an offline build with pip install --no-index --find-links. Keep the staging directory and wheels outside source control.

## Scoring and artifacts

Only after solver exit does the coordinator stage the official task-specific grader, unmodified pinned reference and canonical submission into a separate temporary directory. It runs Python isolated mode with --no-judge, no API tokens, no LLM workload. It retains numeric score and per-quantity errors, never raw keys. Public tolerances are in the readiness JSON. Upstream scores fully within tolerance then linearly to zero at twice tolerance. The coordinator averages upstream numeric scores over selected tasks including missing as zero. A group with no graded submissions is reported null to distinguish absent evidence from a measured zero. Do not compare a subset mean to a full 54-task leaderboard. A local development score is neither an official leaderboard submission nor a blind AI-agent evaluation.

Each ignored runs/bench/UTC directory contains per-task inputs and hashes, solver logs, evidence, history.json and index.html. Full development runs update reports/benchmark-summary.json. Override with --report-file. The report command renders the summary to runs/benchmark.html. Missing adapters, crashes, timeouts, invalid and unconverged attempts cause nonzero exit after writing the report. Unsupported tasks are explicit coverage gaps.
