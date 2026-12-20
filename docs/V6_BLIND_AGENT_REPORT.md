# Track C · offline evaluation

**PARTIAL. No live AI score.** No Codex, Claude Code or local language model was entered. No hosted inference or paid API calls were made. The [protocol receipt](../reports/v6-isolation.json) concerns a deterministic rules fixture. Two simple verification families were deliberately known to its developer. The six random parameter sets were generated after image freeze. They test isolation, modelling, FEM provenance and the grading path. They provide no evidence of general language understanding or statistical superiority.

## Observed trial

The trusted coordinator recorded six fresh jobs, six solve_model calls, six completed grades, zero invalid submissions and zero solver failures. Total agent and solver wall time was 45.5712 s including container startup. The largest relative error was 2.59 × 10⁻¹⁴ against independent confined-compression and horizontal Darcy references. Both are simple affine patch problems. The 10⁻⁶ protocol gate is specific to these synthetic checks. Six successes on such problems give an uninformative degenerate bootstrap interval. No paired provider comparison was available. All six local transcript digests were checked.

Two early trial jobs terminated before the first call because private build-context files were inaccessible to uid 65534. The evaluator rejected both submissions. Rebuilding with explicit non-root ownership corrected both pilot cases without enabling writes or networking. Final results came from a separate freeze and new inputs.

## Reproduce and extend

Use a Linux x86-64 Docker workstation, Python 3.12, the project virtual environment and a self-contained Linux Node binary with compatible system libraries. Run setup first. Build in a trusted clean checkout. The builder downloads numerical wheels before creating the isolated images. For an already prepared wheel directory pass `--wheels /path`. Runtime has no network.

~~~sh
npm run test:tracks
npm run benchmark:freeze
npm run benchmark:isolated -- --count 6 --repeat 1 --out runs/isolated-new
~~~

A freeze file is created exclusively. Give `--out runs/another-freeze.json` to the builder and invoke `python tracks/trials.py runs/another-freeze.json` directly to preserve earlier trials. The three images are selected by immutable digest. The agent sees one job over stdin, permitted public files encoded as base64, general documentation and the single tool schema. No checkout, prior answers, secrets, container runtime socket, grading implementation or host directories are mounted. Each run uses fresh containers with no network, a read-only root, non-root UID, a bounded temporary filesystem, no capabilities and no privilege escalation. Shared limits are one CPU, 768 MiB per container, 64 processes, four tool calls and 45 seconds per task. The grading allowance is separate. For adversarial evaluation use a dedicated host or VM, audit every submitted image and protect the frozen manifest through an independent custodian. Container isolation shares the host kernel.

The MCP service runs the official SDK stdio server in mcp/isolated.mjs, which exposes the general solver only. The coordinator initializes the SDK connection and proxies unique positive JSON-RPC request IDs. It logs all requests, responses and submission paths. No agent-written number is graded directly. The coordinator reads native result fields and applies a restricted sign and unit conversion. For controlled holdouts it independently matches geometry, load, material, supports and equilibrium. Public tasks require separate engineering review of modelling choices and applicability. Solver execution alone cannot establish that a public model faithfully represents the problem. Worker and solver exit before the trusted process prepares grading data for a third container.

### Provider contract

Prepare a reviewed offline agent image that reads the one-line job, emits tools/call messages, consumes the corresponding responses, then submits a single result ID with named field paths and factors. See [reference client](../tracks/agent.py). Supply your actual digests and a JSON object mapping each agent name to its actual id, version and reasoning configuration. Do not package credentials. The entry point must run as uid 65534. Cloud-only clients requiring internet cannot participate under this policy. The same offline agent cannot be reused as an independent grader.

~~~sh
python tracks/freeze.py --agent "one=$IMAGE_ONE" --agent "two=$IMAGE_TWO" --models models.json --out runs/providers.json
python tracks/trials.py runs/providers.json --count 30 --repeat 3 --out runs/holdout-study
python tracks/trials.py runs/providers.json --official --repeat 3 --out runs/public-study
~~~

Freeze the exact audited agents, solver and settings before an independent evaluator releases any input. The official option requires the pinned benchmark checkout, rejects the bundled rules fixture and evaluates the public 54 separately. Public grading packets use the upstream numeric grader in isolation. That path passed a fixture contract only. No official agent trial was executed. The controller records failures and zeros incomplete attempts in a scored batch, reports completion, elapsed time and call counts, and clusters repeated trials by input for paired bootstrap differences. Token and cost telemetry were unavailable for the deterministic client. Keep transcripts private under runs/ and compare only runs with matching frozen conditions.
