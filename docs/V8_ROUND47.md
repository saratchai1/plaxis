# Round 47 · Nava Nakorn service mesh, strength and CU

Run `npm run verify:wall47` with the project Python environment active. This offline study replays full stage histories. Allow several minutes per large grid. Outputs under runs/round47 contain the model and input digest for every service level, the three full strength traces, signed static checks, CU comparisons and summary.json. The browser keeps its interactive resource bounds. A coarse browser calculation still needs its own convergence check.

## Service scope

Use the same 1.30 m wide footing, 0.70 m embedment, 1.70 m stem, 20 m lateral reach on both sides and eight layers to 30 m as the first Wall Studio example. x points right and y up. Drainage uses consistent pressure work, 90 days of construction, one day of rising exterior water to an assumed 1.40 m and 120 days at constant head. Interior head is zero. The local datum, soil estimates, MC/Soft Soil layers and boundary assumptions remain as in [the source notes](V7_SOFT_SOIL_WALL.md).

The graded Q4 option uses n equal base intervals, n/2 equal face intervals, 2n side intervals per side and n rows between the footing and first layer boundary. The normalized distance function is expm1(a t)/expm1(a), with a = 4 laterally and 2.5 below the footing. Deeper layers use 2, 3, 4 and 5 rows per layer on successive grids. Each grid retains the full excavation slot. A rectangle-minus-slot area check rejected an early prototype that used the deep row count along the faces. All graded results presented here were recomputed after the fix.

For each field take the largest absolute difference across six matched stage ends divided by its peak absolute finer-grid value at those ends, with floor 1e-12 in SI. Require two successive changes strictly below 1% for all three fields. This checks mesh sensitivity of crest translation (m), downward mean base-node settlement (m) and uplift (N/m). It cannot bound absolute error, local peak stress or the collapse factor. Reject equilibrium residual or cumulative water error above 1e-8 in solver normalization and m³/m respectively.

| Cells | Crest change | Settlement change | Uplift change |
|---|---:|---:|---:|
| 2352 → 4158 | 1.2523% | 1.0656% | 0.3008% |
| 4158 → 6468 | 0.8980% | 0.5668% | 0.1552% |
| 6468 → 9282 | 0.5649% | 0.3417% | 0.0306% |

Both final pairs pass. At day 211 the 9282-cell solution gives −27.073 mm crest translation, 5.332 mm settlement and 9.055 kN/m uplift. Across the four histories, maximum normalized iteration residual was 5.33e−9 or less and absolute cumulative water error stayed below 1e−10 m³/m. Open runs/round47/Round47.html for a Thai summary. Other widths, other load paths and static strength need independent refinement.

## Strength at four months

Compare against the [published Type 3 analysis](https://www.ojs.kmutnb.ac.th/index.php/jote/article/download/5451/3748). Use 6.717 only after solving. Rebuild the rigid-plate discrete static problem with the final excess pressures and balanced initial stresses. Evaluate the prescribed factor directly. Negative primal slack permits equilibrium. A positive dual bound rules it out for that discretization. Margins within 0.1 Pa of zero remain unresolved.

| Q4 cells | Static bracket | Signed slack at 6.717 (kPa) | Nonlinear first event |
|---:|---:|---:|---|
|104|9.5820–9.5859|−1.730|Base friction 5.4063–5.4219|
|312|5.6055–5.6094|+1.105|Base friction 5.0938–5.1094|
|1008 graded|3.6758–3.6797|+5.180|Negative incremental work 1.2813–1.2969|

Separately continue nonlinear reduction at frozen pressure up to 8 with a 0.5 step and 0.025 event tolerance. The diagnostic drift cutoff was raised from 1% to 20% of footing width for this investigation only to observe later events. It is not an allowable service drift. The change of event type and reversal of static feasibility preclude a mesh-independent comparison. Keep globalFS and relativeError null and designApproval false. Never equate a negative work direction with confirmed global failure.

## CU development check

Use five leave-one-hole-out folds. Each fit sees only eight plot estimates from the other four holes at 50 and 200 kPa. For the normally consolidated endpoint cap parameter M, minimize the average of |e| + e² with e = peak error / 3 kPa. Interpolate M linearly by confining pressure. Retain the measured or estimated properties of the held-out soil. Compare every integrated result with the constant-volume plateau within 0.0001 kPa.

| Metric (kPa) | Round 36 | Round 47 |
|---|---:|---:|
| MAE, all 15 |3.296|3.157|
| RMSE |4.336|4.189|
| Maximum absolute error |9.698|9.516|
| MAE, 100 kPa only |1.590|1.418|

The 3 kPa MAE development goal is still open. Loss functions and pooling alternatives were explored on these same data. The held-out results describe same-site development performance and require independent raw CU paths for validation. No calibrated parameter was transferred to the wall.
