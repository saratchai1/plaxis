# Independent agent comparison

This coordinator uses the [pinned benchmark](BENCHMARK_SETUP.md) and the same official numeric grading function for all agents. The local Python contract tests cover protocol checks, timeout handling, failures, pairing and confidence intervals. No paid inference or provider competition was run. Codex and Claude Code require an authorized offline runtime to participate here. Internet access, API keys and prior transcripts are excluded from containers.

## Prepare one reviewed image

Build a single immutable, offline Docker image containing the solver, a restricted tool dispatcher and all participating local agent adapters. Include image label `org.geoflow.solver.sha256` with the actual digest of the common solver. Review the image for answer leakage, network dependencies, tool allow-list enforcement and model provenance. No server socket, host checkout, grader or credentials may be passed to the containers. Image-building and verification of the embedded provider adapters remain external.

The entrypoint accepts `TASK PUBLIC_DIR OUTPUT_DIR` as documented for the benchmark runner. The coordinator passes a JSON object via `GEOFLOW_TRIAL` containing the participant's name, actual model ID, model version, reasoning setting, common solver SHA-256, tool allow-list and matched random seed. The dispatcher must apply the settings and record the actual values from its runtime in `OUTPUT_DIR/agent.json`, including all those fields plus nonnegative integer `tool_calls`, `solver_calls` and `convergence_failures`. Optional `tokens` and `estimated_cost_usd` default to null. It must also write the benchmark answer, engineering report and solver evidence. Identity or solver mismatches invalidate otherwise graded submissions. The coordinator checks metadata for consistency. It cannot attest to the contents of arbitrary images.

## Launch and inspect

Fill a local configuration with real identifiers, available offline providers and the exact official task IDs from `python bench/run.py list`. The template deliberately contains invalid digests until replaced.

```json
{
  "image": "sha256:<local image ID>",
  "solver_sha256": "<64 hexadecimal characters>",
  "tools": ["create_project","run_analysis","get_analysis_status","export_results"],
  "tasks": ["terzaghi-consolidation"],
  "agents": [
    {"name":"Local-A","model_id":"<actual model A>","model_version":"<revision>","reasoning":"<setting>"},
    {"name":"Local-B","model_id":"<actual model B>","model_version":"<revision>","reasoning":"<setting>"}
  ],
  "timeout_s":14400, "memory_mib":4096, "repetitions":3, "seed":17
}
```

```sh
python -m unittest discover -s competition -p 'test_*.py'
python -m competition.evaluate run config.json
python -m competition.evaluate report runs/competition/<run-id>/trials.json
```

The effective time budget is the smaller of the configured cap and the public per-task limit, which ranges from 30 to 240 minutes. Each repetition shuffles the task order and agent order within a task. Each attempt runs on the same machine in a fresh, one-CPU container with identical memory and wall-time limits. Task manifests must match across agents and repetitions. The coordinator checkpoints `trials.json` after each attempt. Failure statuses and invalid submissions remain visible. A nonzero command exit indicates an incomplete or failed comparison, including any ungraded attempt. Do not pass confidential datasets to this workflow.

## Statistics and interpretation

`comparison.json` includes scores, completion rates, failure counts and paired left-minus-right task differences by tier and overall. The denominator includes failed submissions with zero credit. An agent with no grades has a null score. Missing rows, repeated keys and inconsistent settings prevent paired analysis. Repetitions are averaged within each task before 2,000 seeded percentile bootstrap draws, resampling whole tasks with replacement within tier. Intervals are omitted when every represented tier has only one task. These estimates condition on the tested agents, budgets, hardware and observed trials. The three field tasks give particularly limited statistical support. No automatic agent ranking or superiority conclusion is warranted.
