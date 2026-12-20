# GeoFEM-Bench v0.2.1 development and validation tracks

The pinned revision is [a67ea12](https://github.com/Sompote/GeoFEM-Bench/tree/a67ea121d383f185dde19c24694849da604b08f8). Both development tracks use the original numeric grading programs with the optional judge disabled. These are local runs of the public problems. Neither track establishes an external leaderboard position.

|Track|Graded|Tier A (45)|Tier B (6)|Tier C (3)|Mean of 54|
|---|---:|---:|---:|---:|---:|
|A · v5 task-specific, [clean reproduction](../reports/v5-reproduction.json)|54|1.000000|0.993683|0.867433|0.991933|
|B · v6 public SI models, [actual runs](../reports/v6-track-b.json)|54|1.000000|0.993683|0.771633|0.986611|
|C · offline AI provider competition|0|Pending|Pending|Pending|Pending|

## Interpretation

In Track B the coordinator looks up a prewritten public model and extraction paths. The solver receives an SI object with no task identifier. The inventory includes seven continuum elastic models, eight finite element limit analyses, eight radial cavity problems, three homogeneous specimen paths, three structural members, and specialized coupled, hydraulic and dynamic models. The homogeneous and reduced formulations are disclosed individually in the solver documentation. Infinite-slope and fill stability screens are hybrid calculations. No claim that 54 arbitrary 3D models were generated autonomously is warranted.

All 54 extraction mappings replayed against the retained raw field files. Solver processes consumed a summed 60.94 seconds in this shared environment. The largest peak RSS was 389,252 KiB. The report records instruction revisions through the hashed deck manifests, prepared SI input hashes, submission and field hashes, model family, runtime, residual acceptance flag, dimensions and per-quantity errors. Development iterations covered 22, 35, then 51 cases before adding the three field profiles. Missing rows remained in the denominator. No upstream tolerance changed.

* A full grade is compatible with nonzero error. For example, the cohesive-frictional strip capacity differed by 2.22%. See the direct limit analysis and contact assumptions in [LIMIT_ANALYSIS](LIMIT_ANALYSIS.md).
* GVDA scored 0.9621. The north peak error remained about 32.28%. See [motion diagnostics](MOTION.md) and [controlled perturbations](FIELD_DIAGNOSIS.md).
* Sukhumvit scored 1.0 despite relative errors of 10.94% and 12.82%. The retaining system is an idealized supported beam. Muar scored 0.8307 with a 45.23% centre settlement error. The [fill model](FILL.md) predicts a 6–6.5 m screening interval.
* SBIA scored 0.4842. The public instructions say well radius. The v5 adapter used the public dw value as a diameter. Track B follows the radius wording even though this lowers the grade. Predicted day-145 values at depths 0/3/6 m were 1.3240/0.8708/0.4737 m with 36.49/22.64/35.35% errors. See [alternative convention and refinement](EARTHWORKS.md). Do not infer the field drain dimensions from a grade.

Three field case studies provide very little evidence for performance at other sites. There is no independent reserved monitoring campaign in this release. These are development comparisons, subject to feedback from prior evaluation and model selection. See the [independent audit](BENCHMARK_INTEGRITY_AUDIT.md) and [isolated evaluation](V6_BLIND_AGENT_REPORT.md).

## Reproduce

With the exact benchmark git object available in the sibling GeoFEM-Bench checkout or at GEOFEM_BENCH, run the following from the activated environment.

~~~sh
npm run benchmark:all -- --report-file runs/v5-regression.json
npm run benchmark:general
npm run benchmark:report -- --report-file reports/v6-track-b.json
npm run benchmark:teamg
~~~

The general command requires a complete deck inventory, checks permitted input hashes, relays fresh solver results to the grader, compares source hashes before and after and re-extracts the values from each converged field file. The HTML command writes runs/benchmark.html. Detailed evidence remains in runs/bench under each timestamp. Committed summaries omit fields and reference values. For genuine agent comparisons use the separate offline protocol.
