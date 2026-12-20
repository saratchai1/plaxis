# Solver interchange and verification

## Independent open-source FE check

Use Node 22 or later and Python 3.12 with `numerical/requirements.txt` in an active virtual environment.

```sh
python interchange/crosscheck.py
python interchange/crosscheck.py my-column-model.json
python -m unittest discover -s interchange -p 'test_*.py'
node --test tests/soil3d/geotechnical-comparison.test.mjs
```

The first command runs the synthetic 4 m saturated column. The second accepts a complete `geoflow.model/1` from [the SI schema](../web/model.mjs). Only the confined-column profile is admitted for automatic translation. Geometry is a unit square in X,Z with Y positive up. Settlement is positive down. Both solvers apply an instantaneous load with every face sealed, then open the top drain. Lateral normal displacement and base vertical displacement vanish. The shared observation is mean top settlement at 11 times.

GeoFlow uses 96 mixed Tet10/Tet4 cells, a pressure Schur complement and 200 backward Euler steps. The independent Python solver uses SciPy sparse LU on uncondensed quadratic-displacement / linear-pressure line elements with 32 and 64 intervals and 400 and 800 steps. One-dimensional confinement gives modulus E(1−ν)/[(1+ν)(1−2ν)]. For upward displacement and positive compressive pore pressure, assemble Ku − Qᵀp = f and QΔu + CΔp + Δt Dp = 0. K integrates the constrained modulus times displacement gradients. Q integrates α times the pressure shape and displacement gradient. C integrates storage times pressure shape products. D integrates k/γw times pressure gradients. Pressure unknowns and mechanical equations are scaled by E. The reference settlement is the negative top displacement. The one-dimensional result applies only to the homogeneous, laterally confined linear problem.

[Recorded synthetic comparison](../interchange/column-comparison.json) gives 2.9714284 mm GeoFlow settlement at 45 days. Maximum absolute difference across the 11 samples is 0.0135532 mm at 4.5 days. Relative difference at 45 days is −2.11 × 10⁻⁸. The early transient deserves closer mesh and time refinement. Timings include different workloads and cannot rank solver speed. This independent implementation shares the same theoretical assumptions. It is not field validation.

## Authorized result exports

Freeze the common model and plan before examining results. Follow [the comparison protocol and Thai examples](soil3d/PLAXIS-COMPARISON.md). Retain original model files, unmodified exports, convergence logs, coordinate datum, phase resets and the seven hashed sections privately. Use `mode: cross-solver` for independently labeled software with distinct exports. The earlier `software-comparison` mode still requires a PLAXIS 3D reference. Synthetic adapter tests use `synthetic-fixture`.

```sh
python interchange/import_results.py plan.json candidate-map.json candidate.csv > candidate.json
python interchange/import_results.py plan.json reference-map.json reference.vtu > reference.json
node scripts/compare-geotechnical-results.mjs plan.json model-manifest.json candidate.json reference.json > differences.json
```

Run in a separate working copy for each authorized project. Redirect into new files. Exit codes 0, 1 and 2 from the comparator respectively mean every requested item meets tolerance, differences exceed tolerance, or invalid comparison. Check import exit status before using a redirected file. Never add real project exports to Git.

For each export prepare a mapping object like the example below. Replace both digest placeholders with actual lowercase SHA-256 hex values. Each mapping must identify its own case, datum, phase, model digest, native model digest, version, mesh and evidence independently of the comparator. The importer hashes the raw bytes and canonicalized mapping. It cannot independently confirm the operator's declarations.

```json
{
  "schema": "geoflow.import/1",
  "mode": "cross-solver",
  "caseId": "column",
  "phaseId": "load",
  "datum": "local",
  "modelManifestSha256": "<digest of model-manifest.json>",
  "lengthUnit": "m",
  "coordinates": ["X", "Y", "Z"],
  "axes": [1, 3, 2],
  "run": {
    "software": "PLAXIS 3D",
    "version": "<local build>",
    "converged": true,
    "convergenceEvidence": "<reviewed log ID>",
    "elementType": "<native element>",
    "elementCount": 100,
    "nativeModelSha256": "<digest of frozen native model>"
  },
  "samples": [{
    "sampleId": "crest",
    "quantity": "verticalDisplacement",
    "basis": "total",
    "sampling": "node",
    "row": 0,
    "field": "Uz",
    "unit": "m",
    "sign": 1
  }]
}
```

The schema example contains illustrative metadata only. Use the actual verified values. Specify samples in plan order. Rows and vector components start at zero. `axes` selects signed coordinate fields using one-based indices in target X,Y,Z order. This example assumes source Z up and source Y longitudinal. The source origin must match the target datum. Each scalar requires its own explicit sign multiplier, independent of the coordinate permutation. Convert vertical movement to positive-up displacement, positive-down settlement, stress to tension positive, pressure to compression positive, reactions to support-on-domain and axial force to tension positive. The importer checks coordinates against the plan using the actual sample position. No implicit interpolation, projection, unit choice, phase differencing or stress averaging occurs.

CSV and TSV require unique headers. JSON is an array of objects. Legacy ASCII VTK supports POINTS and POINT_DATA scalars or vectors. Single-piece uncompressed ASCII VTU uses Points and PointData arrays with explicit format. VTK coordinate keys are x,y,z and vectors require `component`. Cell-centered stresses must be exported separately with real integration-point coordinates. Binary and appended arrays are unsupported. Limit raw tables to 64 MiB. Coordinate units are mm, cm or m. Stress admits Pa, kPa or MPa. Force admits N, kN or MN. Runtime accepts ms or s, memory accepts bytes or MiB.

In addition to the legacy quantities, settlement in m supports node, interpolated or areaAverage sampling. Identify the averaged surface by supportSetSha256. For axialForce in kN use section sampling and identify the section with samplingSpecSha256. For factorOfSafety (unit 1), solverRuntime (s) and peakMemory (MiB), use total basis and scenario sampling without coordinates, with samplingSpecSha256 documenting the matched reduction procedure or controlled workload and hardware. Include the same hashes and referencePhaseId, where applicable, in both mapping and plan. A raw reached strength multiplier cannot establish a reviewed failure mechanism.

## Licensed workstations

1. Install an authorized version and its vendor-supplied Python wrapper on the licensed workstation. Follow [existing PLAXIS automation guidance](plaxis-automation.md) for the separately supported 2D drained Mohr-Coulomb template workflow. Never include passwords in arguments or files.
2. Open the already calculated model in PLAXIS Output. Check phase convergence and units manually, enable localhost Remote Scripting and note the actual Output port. Use the installed Python environment with `plxscripting.easy`. Example commands follow.

```sh
python interchange/plaxis_output.py 3D "Service" --port 10001 > output-3d.json
python interchange/plaxis_output.py 2D "Service" --port 10001 > output-2d.json
```

3. The reader prompts for a password and uses the existing project's Bentley KB0108870 connection pattern and KB0108976 soil node request pattern. Only an exact unique Identification is accepted. Unsupported versions fail closed. For a 2D local section use coordinates X,Y,sectionZ and axes [1,2,3]. The zero section coordinate identifies that local plane. A 2D force per metre is not a total 3D force. Verify tributary width, contact, activation sequence, K0, OCR, stress units and initial pore pressures before comparing. Never map E50, Eur or Eoed directly to an elastic E without independent justification. Solver-specific hardening, undrained options and safety factors require explicit matching.
4. For Tellus3D and other solvers, use the documented export formats above with authorized native exports. No Tellus3D API or commercial calculations were exercised. Read-only PLAXIS scripts were tested against synthetic interface contracts only. Native version compatibility, licensed execution and comparative accuracy remain pending.
