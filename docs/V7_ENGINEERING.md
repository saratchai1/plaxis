# GeoFlow AI v7 engineering record

The v7 work is a research release for supervised analysis. Its starting point is the head of [PR 62](https://github.com/saratchai1/plaxis/pull/62) at `ec0ffe4830c428f70eeebfe3befa6b4a47155599`. The older v5 and v6 evidence remains historical. No site datum, accepted safety criterion or commercial license is inferred.

## 21 · Reproducible baseline

On Debian 13, Python 3.12 and Node 24, `npm test` at the starting commit returned 363 Node and 227 Python passes with zero failures or skips. The independent mixed column run `npm run verify:cross` returned a maximum absolute settlement difference of 1.3553190e-5 m and signed relative final difference of −2.1089046e-8. No benchmark or commercial comparison score is implied by the regression count.

The optional benchmark workflow checks out a sibling named upstream. The v6 command-line grader accepted GEOFEM_BENCH but the general-deck preflight always looked for a sibling named GeoFEM-Bench. A single path resolver now covers both and preserves the original object pin `a67ea121d383f185dde19c24694849da604b08f8`. Use an absolute path when invoking from multiple directories. No change was made to task inputs, grading or score thresholds. Track B writes its latest local report to `runs/v7-track-b.json`, preserving archived v6 results.

The remaining engineering constraints in [v6](V6_KNOWN_LIMITATIONS.md) still apply except where a specific v7 scope is documented. A computed response is not design approval.

## 22 · Staged confined soil profiles

[Reproduce the staged example](V7_SITE.md). Horizontal strata, a drained top and a sealed base reduce the confined problem to an independent 1D check. Both Q4 and H8 are assembled in full. In the 40-day example the base pressure changes by 8.47% on time refinement. Near-zero equilibrium residual alone cannot establish the temporal accuracy.

## 23 · Frictionless contact

[Independent active set enumeration](V7_CONTACT.md) checks nonuniform contact against scikit-fem. A rigid platen closes and reopens in the patch example. Force-controlled or frictional soil–structure interfaces require other formulations. The 1.71% midstrip change was first-order convergence from the edge singularity. Round 29 graded meshes agree with an independent P2 limit within 0.01%. Moving the side supports outward lowers the resultant by up to 6.8%. See the round 29 section of the contact note.

## 24 · Instrument records

[The monitoring workflow](V7_MONITORING.md) checks UTC alignment, units, datum identity and calibration chronology. The demonstration uses synthetic data with three validation times per channel. Its RMSE is 0.0663 mm for settlement and 1.335 kPa for excess pressure. Relative errors may be large near zero. No measurements are authenticated here. The S6006 conflict is a hard rejection.

## 25 · Reproducible site studies

Each study preflights all three solver budgets before assembling a system. Matching uses elapsed seconds, chronological stage and absolute load. The result preserves absolute peak difference, time of peak difference, signed final change and peak-normalized error for both settlement and pressure. The pressure at the last step can differ much less than an earlier transient peak. See [the two new MCP tools](V7_MCP.md). The restricted evaluation service retains its one-tool boundary.

There are 80 standard stdio tool definitions. Coverage tests include numerical calls and invalid inputs. This does not establish the engineering range or autonomous reasoning quality of an agent.

## 26 · Independent temporal and spatial verification

[Independent reference](V7_INDEPENDENT.md) · [solver evidence](../reports/v7-independent.json)

A scikit-fem quadratic line discretization uses confined symmetry and its own banded solver. A separate modal exponential propagator removes backward-Euler bias from the reference in the time study. At 304 increments the peak-normalized base pressure difference of 0.59096% exceeded the 0.5% criterion. At 608 increments it was 0.29745%. The same Q4 history compared against a 1,216-step backward Euler calculation differed by only 0.14853%. The discrepancy illustrates why comparisons with matching integration methods can overstate accuracy.

## 27 · Editable bilingual layer studies

Use [the Thai guide](V7_USER_MANUAL_TH.md) or start the loopback server with `npm run dev` and select **Layered soil**. Enter layers from base to surface, with E in MPa. Each increment of construction uses a duration in days and an absolute surcharge in kPa. The profile is a vertical section even in H8 mode. The plot selects solved samples. Editing an input clears any previous calculation and instrument match. The local API accepts only the bounded site schema. JSON project files use SI. The separate result JSON and time-series CSV are calculation records.

`npm run test:browser:v7` checks the real server, cross-origin and budget rejection, exports, keyboard selection, Thai mobile layout, monitoring CSV rejections and the computed results against direct solver replay. Chromium returned 24.85353577 mm for the 40-day synthetic example. Changing the lower stratum from 15 to 18 MPa and the second surcharge from 70 to 100 kPa produced 32.54004698 mm with both plane strain and H8. Reopening the original project restored its input digest and result. The comparison uses the same engine in two clients. Independent checks are in Round 26. Screenshots and a three-page Thai print example are regenerated under `runs/browser-v7/`.

## 28 · Release verification

[Validation summary](../reports/v7-validation.json) · [Public scores and remaining field errors](V7_BENCHMARK_REPORT.md) · [Installation](INSTALLATION.md) · [Next development phase](NEXT_DEVELOPMENT_PHASE.md)

The 7.0.0-rc.1 package is a local research preview. Two clean Python environments passed the dependency check, one using the setup command directly and another via `bash scripts/local-v7.sh setup`. The latter also ran the check, start and MCP entry points. A fresh SDK client listed 80 tools and executed the prescribed contact model with `solve_model`. The full release suite ran on CPU with system Chromium, Python 3.12 and Node 24. The dashboard reads the reviewed historical evidence. Interactive calculations invoke the local solver.

| Round | Regression checks passed | Verified scope | Status |
|---|---:|---|---|
| 21 | 591 | v6 baseline and split-checkout benchmark preflight | COMPLETE_VERIFIED |
| 22 | 603 | Confined Q4 and H8 consolidation | COMPLETE_VERIFIED |
| 23 | 613 | Prescribed rigid frictionless contact | COMPLETE_VERIFIED |
| 24 | 625 | Instrument matching and synthetic test data. Authorized field evidence pending | PARTIAL |
| 25 | 632 | Site refinement and monitoring over local MCP | COMPLETE_VERIFIED |
| 26 | 639 | Independent confined site reference | COMPLETE_VERIFIED |
| 27 | 643 | Layer editor, bounded local API, instrument CSV and reports | COMPLETE_VERIFIED |
| 28 | 647 | CPU release checks, public replay and packaging. External platform checks pending | COMPLETE_PENDING_EXTERNAL_VERIFICATION |

Round 21 first returned eight process or transport failures in the restricted execution environment. The same regression passed with local child processes permitted. The clean release suite includes 370 Node and 277 Python passes, zero failures and zero skips with the benchmark checkout present. These counts exclude separate build, packaging, portable verification, five independent element checks and browser exercises. Chromium also exercised the original workbench, five v6 editable examples, six S6006 playback scenarios, the v7 layered study and monitoring. The interactive day-30 viewer is separately generated when needed. Legacy playback tests do not resolve site uncertainty.

## Limits on engineering use

- Numerical evidence is specific to the tested formulations, loading, time grid and observation quantities. The homogeneous and two-layer comparisons use horizontal confinement. They do not establish accuracy for partially saturated, large-strain, localized or yielding banks.
- The 40-day browser example is intentionally coarse. Halving the timestep changes the endpoint pressure by 8.47%. The separate 13-day validation case shows how independently propagated pressure can reveal time integration error. No automatic claim of pressure convergence is made.
- Contact is linear elastic with an axis-aligned prescribed rigid surface. Friction, forced penetration by an unknown platen displacement, coupled contact flow and general moving interfaces remain outside its scope.
- Monitoring input classifications are user declarations. No authorized independent field campaign, verified S6006 datum or safe drawdown rate is available. The current calibration and validation data are synthetic.
- No new blind AI provider score, PLAXIS or Tellus3D run, Windows/WSL2 execution, GPU trial, public deployment or engineering approval is included. Use a reviewed deployment environment and obtain independent professional review for design.


## 31 · Drained soil constitutive laws

The [Round 31 verification](V7_SOIL_MODELS.md) covers non-associated Mohr-Coulomb and a pressure-dependent Hardening Soil variant with coupled shear and volumetric histories. The FE integration uses staged total displacement targets and equilibrium relative to a uniform isotropic reference stress. The strip is a distributed load on an elastic-plastic layer. Replay the example inputs and generate the offline report with `npm run verify:soil31`. These opt-in paths have no effect on benchmark material selection. Site calibration, general coupled pore pressure evolution and independent commercial comparison remain open.

## 32 · Coupled saturated flow

The [nonlinear consolidation record](V7_COUPLED_SOIL.md) covers the hydrostatic datum, flow boundaries, soil history, balance and column checks. Design approval remains false.

## 33 · Soft Soil and Nava Nakorn

[Round 33 evidence and limitations](V7_SOFT_SOIL_WALL.md) includes independent cell and transfer checks, staged pore pressure, flexible footing contact and static reduction. The five-hole CU peaks show systematic overprediction. Test success does not qualify the site.

## Round 34

[CU preparation and two-sided drawdown](V7_CU_DRAWDOWN.md) adds cu_path and optional insideHead and hydraulicTransfer for flood_wall. The remaining priorities are independent high-pressure CU measurements and mesh convergence of the wall response.

## Round 35

[Adaptive wall and CU comparison](V7_ADAPTIVE_WALL.md) documents wall_adaptive, nested mesh splits, dual checks and the four monthly comparisons. Next investigate separate error indicators under the footing and obtain raw CU pore-pressure paths. No mesh-independent safety factor.

## Round 36

[Footing resolution and nonlinear events](V7_FOOTING_EVENTS.md) covers footingTarget on wall_adaptive and optional wall.baseEI and failureSearch on flood_wall. Continue with independent pore-pressure records and mesh sensitivity of the nonlinear events. Neither the event intervals nor the static search certify global collapse.

## Rounds 37–46

See [Wall Studio beta](../docs/V8_WALL_STUDIO.md) for SI inputs, reproduction, sensitivity results and open validation gates. Global FS remains unverified.

## Round 47

See [graded wall study](../docs/V8_ROUND47.md) for the offline flood_wall mesh.grading option, prescribed static strength check and CU development results. Integer faces and below counts each range from 2 to 64. Grading excludes splits and extension. The graded limit is 9800 bounding cells and 150000 active cell-steps. The original browser budgets and global FS guard remain in force.

## Round 48

[Wall mechanism study](../docs/V8_ROUND48.md) documents interface resultants, normalized modal work and persistence of plastic zones across accepted reduction increments. The independent ordinary-slices check has a restricted circle family. Global FS and design approval remain unavailable.

## Round 49

[Continuation and noncircular surface study](../docs/V8_ROUND49.md) describes the offline secant plane corrector, alternative contact iteration, Spencer and Morgenstern–Price checks. The study never authorizes a design or publishes a global factor.

## Round 50

[Cutoff and corner study](../docs/V8_ROUND50.md) documents optional MC tensileStrength in Pa, mesh.grading.refine and the offline continuation screen. The wall static envelope excludes the cutoff. Global FS remains unresolved.

## Round 51

[Under-base resolution and crack pressure](../docs/V8_ROUND51.md) covers offline relative beam coordinates, motion checks and prescribed hydrostatic crack loads. The public mesh limit remains unchanged.

## Round 52

[Corner grading and flooded slit diagnostics](../docs/V8_ROUND52.md) covers the optional tip flag on graded wall splits and offline Python controls for a prescribed crack, guarded Newton directions and a rocking screen. Global FS remains unresolved.

## Round 53

[Corner stabilization and static reserve](V8_ROUND53.md) documents the optional offline gradient penalty, its length sensitivity and the independent check at 6.717. The default wall model is unchanged. Global FS remains unverified.

## Round 54

[Contact integration and arc continuation](V8_ROUND54.md) covers offline quadrature, cutoff and length sensitivity, static pressure controls and the unconfirmed failure mechanism. No design approval.

## Round 55

[Interface seepage and service recovery](V8_ROUND55.md) covers the optional line conductance, energy check, accepted time grids and drift-limited arc. Global FS remains unverified.

## Round 56

[Moving mesh and rotating contact](V8_ROUND56.md) documents the one-way pressure replay, rigid footing and fixed-geometry equilibrium controls. Research only. Global FS remains unverified.

## Round 57

[Finite footing projection and two-way service flow](V8_ROUND57.md)
covers moving contact, step refinement and configuration-specific static checks.
Use for numerical investigation only. Global FS remains unresolved.

## Round 58

[Corner transfer, nested regridding and plastic shear](V8_ROUND58.md)
describes the updated-geometry arc, state replay and static controls.
The research results do not establish global FS.

## Round 59

[Corrector recovery and rotating flood loads](V8_ROUND59.md)
