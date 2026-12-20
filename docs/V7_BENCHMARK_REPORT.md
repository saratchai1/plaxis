# GeoFlow v7 · Development benchmark reproduction

[Machine-readable summary](../reports/v7-development.json) · [GeoFEM-Bench v0.2.1 pin](https://github.com/Sompote/GeoFEM-Bench/tree/a67ea121d383f185dde19c24694849da604b08f8) · [Historical assumptions](V6_BENCHMARK_REPORT.md)

Both tracks used the public instructions and the unchanged upstream numeric graders. No agent provider was evaluated. The public models were already known to the developers. The benchmark score is different from an error percentage or probability of safety.

| Local track | Graded | A · 45 | B · 6 | C · 3 | Overall |
|---|---:|---:|---:|---:|---:|
| A · legacy task-specific adapters | 54 | 1.000000 | 0.993683 | 0.867433 | 0.991933 |
| B · prepared SI models | 54 | 1.000000 | 0.993683 | 0.771633 | 0.986611 |
| C · blind AI providers | 0 | — | — | — | — |

All individual grades and recorded quantity errors matched the v6 baseline. All 54 Track B model hashes matched, and extraction replay read all 54 sets of converged fields. Track B uses general solver dispatch on model parameters, including reduced-order and hybrid methods. The model and extraction mappings are prepared for the public problems. Version and timestamp changes affect the submission and field digests. Two v7 runs reproduced 108 of 108 submission digests, all grade records and 80 of 80 synthetic input digests. On the first run the summed solver process times were 74.47 s for A and 53.34 s for B. Peak recorded resident memory was 512,324 KiB and 389,228 KiB respectively. The two tracks shared a host. These timings are descriptive.

## Remaining errors

- GVDA received 0.9621. The north PGA error remains about 32.28%.
- Muar received 0.8307. The centre settlement error is 45.23%, or 0.1764 m.
- SBIA scored 0.7716 for A and 0.4842 for B. A interprets a drain dimension as diameter, B follows the public radius wording. The parameter was held fixed in both runs. The [field diagnosis](FIELD_DIAGNOSIS.md) describes these uncertainties.
- Sukhumvit received full credit with nonzero wall deflection and depth errors. Three field tasks cannot establish general field performance. The public scores offer no independent test of the new staged profiles, frictionless contact or monitoring implementation. See [independent evidence](V7_INDEPENDENT.md).

TEAMG GeoBench ran all 80 synthetic examples. There are 20 confined column, 25 beam, 15 flow, 10 Bishop limit equilibrium, 5 radial drainage and 5 ring cases. There is no TEAMG field grade. The [prior offline rule-client trials](V6_BLIND_AGENT_REPORT.md) are protocol evidence only.

## Reproduction

After [setup](INSTALLATION.md), give the coordinator access to the pinned Git object. Keep the upstream checkout and past submissions out of any blind runtime.

~~~sh
export GEOFEM_BENCH=/absolute/path/to/GeoFEM-Bench
bash scripts/local-v7.sh benchmark
~~~

The command produces both public reports, runs the synthetic cases inside `runs/v7/` and checks the pin, source digests, unique task coverage, convergence flags, extraction flags, aggregate scores, and synthetic solver identities. The integrity check detects mismatches within the supplied records. Actual regrading and extraction validation take place in the preceding runner processes. The reports are local evidence, without cryptographic attestation. A failed command leaves raw trials in the ignored run directories. Check exit status and timestamps before reusing any previous summary.

Review `runs/v7/development.json` before replacing the versioned copy in `reports/v7-development.json`. Restart the local server to display a new versioned report. The dashboard retains v5/v6 history, separates the two public development tracks and leaves offline protocol examples unscored. The optional GitHub workflow runs only on manual dispatch and uploads no artifacts.
