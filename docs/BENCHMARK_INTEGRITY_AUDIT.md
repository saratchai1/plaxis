# Integrity of the v5 development benchmark

The [machine record](../reports/v5-reproduction.json) provides one classification and the actual formulation for each of 54 models, plus an individual input checksum and scope for each of 80 synthetic TEAMG cases. Fresh v5 results matched the committed results for all tasks, including quantity errors, convergence flags and submission bytes. Only runtime and memory varied. All TEAMG rows matched except time and timestamp.

|Classification|Count|Rule applied in order|
|---|---:|---|
|HYBRID_METHOD|3|Muar and two infinite-slope tasks combine FE paths and separate limit or failure calculations.|
|REDUCED_ORDER_MODEL|34|Dimensional or kinematic restrictions determine the answer. Includes radial harmonics, uniform specimens, flexible beams, depth-integrated flow and column waves. Several use genuine finite elements in the reduced domain.|
|TASK_SPECIFIC_FEM|17|Continuum FE static, limit, strength reduction, dynamic or flow solve with task-selected mesh, loading, extraction or optimization.|
|GENERAL_FEM|0|Every v5 benchmark adapter selects a numerical problem by identifier.|
|ANALYTICAL_ONLY|0|No exclusively analytical submission identified.|
|UNVERIFIED|0|All paths were reproduced and assigned a method. This classification provides no field certification.|

TEAMG dispatch comprises 20 confined 3D Biot columns, 15 transient Tet4 flow trials, 25 Winkler beams, 5 radial drains, 5 elastic rings and 10 Bishop slice calculations. Only the first two groups exercise 3D FE fields. The last group uses limit equilibrium.

## Evidence boundaries

* The pinned MIT v0.2.1 git object is read by the coordinator. In numerical/inputs.json values are public-file digests. The adapter checks that input then selects prewritten models by slug. Constitutive and geometric values often live in source. Changing the text fails the digest guard and cannot independently generate a new model.
* The developer had feedback from public grades. Assumptions about model extent, loading symmetry, drainage, material response and extraction make these particularly susceptible to overfitting. Review found no explicit key lookup by the solver or direct assignment from expected outputs. This cannot establish independent provenance of every historical parameter.
* The coordinator creates the public tree from instruction.md and environment/data. It runs the official numeric grader with judge disabled after solver exit. Development runs share a host with the checkout. Even the v5 isolated solver image includes tuned case adapters. Neither establishes blind performance. A mesh count and convergence claim in an evidence file are self-reported and cannot authenticate a provider submission.
* The v6 local submission guard rejects duplicate keys, exponent overflow, and incomplete quantity sets before grading. All 54 v5 submissions contained exactly the requested keys. No change to upstream tolerances, task statements or grade function. Failed/unsupported rows remain in the denominator.

## Reproduction

Create a clean sibling directory from git archive ebf61dcdfea8dc2ae34c4bef0207790899b35da0. Keep GeoFEM-Bench as its sibling at a67ea121d383f185dde19c24694849da604b08f8. Activate a fresh Python 3.12 virtual environment, set OPENBLAS_NUM_THREADS=1 and use Node 24. Run npm run setup, npm test, npm run verify:cross, npm run benchmark:teamg and npm run benchmark:all in that order. Save stdout and stderr of the second and third commands in ../v5-tests.log and ../v5-cross.log. From v6 run `python auditv6/reproduce.py ../reproduce5 ..` with the archive path and log directory. The audit requires a single fresh run directory. The clean trial used local pinned wheel copies. Node passed 339 and Python passed 85 with no failures or skips. The existing column cross check differed by up to 1.35532 × 10⁻⁵ m. This is an internal comparison.
