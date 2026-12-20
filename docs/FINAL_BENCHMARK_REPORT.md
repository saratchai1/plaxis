# GeoFEM-Bench numerical development results

**54 graded, 54 matching isolated replays, no blind AI ranking.** The [MIT upstream](https://github.com/Sompote/GeoFEM-Bench/tree/a67ea121d383f185dde19c24694849da604b08f8) is pinned at v0.2.1. The [research paper](https://arxiv.org/abs/2612.09252) describes the benchmark design. For this run the source of tasks, thresholds, grading and published comparisons is the pinned repository. The implementation uses task-specific models of public statements. This is a test of numerical outputs. It does not demonstrate an agent's ability to create a model from a new problem.

| Run | A (45) | B (6) | C (3) | Mean (54) |
|---|---:|---:|---:|---:|
| Research targets | 0.9500 | 0.9500 | 0.7500 | 0.9400 |
| GeoFlow development | 1.0000 | 0.9937 | 0.8674 | 0.9919 |
| GeoFlow offline container replay | 1.0000 | 0.9937 | 0.8674 | 0.9919 |
| Published blind package track, Codex GPT-6.3 Astra and Tellus3D | 0.96 | 0.99 | 0.56 | 0.939 |
| Published blind agent-written track, Codex GPT-6.2 Sol and scikit-fem | 0.96 | 0.99 | 0.97 | 0.962 |

Published rows are quoted from the [upstream leaderboard](https://github.com/Sompote/GeoFEM-Bench/blob/a67ea121d383f185dde19c24694849da604b08f8/README.md#leaderboard). Those providers were not run locally. Different access to task definitions and budgets makes ranking inappropriate. No AI judge, competition, cost or superiority estimate is reported.

## Procedure

The unmodified numeric grader ran after each solver process exited, with reference material confined to the grading step in the isolated replay. The Docker image held task-specific solver source and public file fingerprints. It received a read-only public input folder and a new output folder. No internet, grader or transcript was mounted. Every task contributes its official numeric score equally. Missing submissions would contribute zero. Both runs returned 54 GRADED records, including 51 with full credit. Total measured task subprocess time was 90.19 s locally and 310.17 s with container overhead. Largest local task RSS was 512,456 KiB. The isolated run does not report container peak RSS. This is a CPU development workload, not an agent speed comparison.

Reproduce with [setup](BENCHMARK_SETUP.md). Run the local command and then the isolated command with `--report-file reports/benchmark-isolated.json`. Use `python scripts/audit-runs.py` to compare the two local histories against [development](../reports/benchmark-summary.json) and [container](../reports/benchmark-isolated.json) reports. The audit matched inputs, source files, saved field digests where provided, fine quantities and all 54 answer hashes and scores. Those raw directories are intentionally ignored. The directory name corresponds to the UTC timestamp with punctuation removed except the fractional second and trailing Z. Fifteen figures were regenerated using `npm run benchmark:figures`. No answers or key files are needed in source control.

## Interpretation

The first full development pass scored 1.0000, 0.5598 and 0.5628 on A, B and C. It lacked the slope adapter and showed clear mesh dependence in contact limits. Subsequent changes added the T6 slope analysis, refined the contact fan and constrained oscillating mean pressure modes. Field modelling added capped wall springs, explicit toe unloading and a distinct recoverable shear modulus. See [capacity](CAPACITY.md), [slope](SLOPE.md) and [field models](FIELD.md). These are changes to the model. The same grader and tolerances were used throughout.

| Task below full credit | Numeric score | Main discrepancy |
|---|---:|---|
| GVDA site response | 0.9621 | N peak relative error 32.28%, E 8.66% |
| Muar embankment | 0.8307 | Centre settlement at 4 m error 45.23%, lift height error 9.09% |
| SBIA vacuum PVD | 0.7716 | Settlement errors 27.05%, 18.32%, 30.22% at surface, 3 m and 6 m |

Full credit means within the upstream tolerance. It does not imply exact agreement. The inclined strip capacity and Muar settlement changed by over 6% on refinement. Muar failure uses a coupled FE solution with a separate slip-arc screen. It is not a fully plastic collapse simulation. Tier C includes only three histories and there are no independent TEAMG measurement series. Field accuracy cannot be inferred from this small sample. Keep field calibration outside the benchmark.

The additional [80 TEAMG cases](../reports/teamg-catalog.json) were all executed and are **synthetic**. The combined catalog has 134 entries. Synthetic case execution carries no official numeric score.
