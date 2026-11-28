# S6006 Review Studio — verification record

Verified on 28 November 2026. Review application 0.3.0; unchanged numerical FEM engine 0.2.0. This is software, arithmetic and integration verification, not acceptance of the S6006 design.

## Automated checks

`npm test`: **62 JavaScript tests and 26 Python tests, all 88 passed**. This includes 20 new review tests (10 arithmetic/physics and 10 evidence/integration boundary tests), in addition to the prior FEM and optional PLAXIS workflow tests.

The new numerical checks cover decimal unit benchmarks, a 3-4-5 geometry, independent numerical integration of hydrostatic traction and moment, partial/full submergence and dry faces, drawdown head diagnostics, source-reported FS arithmetic, and explicit invalid-value blocking. A printed soil-table dash remains `null`, not zero; original FS is never treated as an output of the new solver.

Integration checks verify evidence/document/page references and packaged images, query boundaries, live recomputation from inputs, changed-source provenance, stale answer rejection/recomputation, report escaping, the source-load-to-FEM adapter, complete reference/case convergence, residual bounds, and stale input/result rejection.

`npm run build` and `npm run verify:portable` passed. The portable verification checks application syntax, byte-identical inclusion of all 11 evidence images, exact preservation of the nested full 3D tool, and complete equality of all four bundled-worker outputs with the source solver when both execute in the same Node runtime. The original 3D portable file is checked separately as well.

## Browser workflow checks

Performed in Chrome against the managed HTTP preview:

- Overview and actual 3D geometry render; original PDF excerpt opens and loads at its intrinsic resolution.
- Changing crest 101→110 m produces H=22 m and a changed-scenario label; source facts remain identified separately.
- Changing surcharge 1→2 tf/m² produces 19.6133 kPa and 941.4384 kN in both calculation cards and live answers.
- Clearing a required water value disables 3D calculation and shows the specific input error.
- A rapid run/cancel sequence terminates the worker, clears the hash and retains no completed results.
- The four-case run completes; case selection, deformation scale, result labels and limitations respond correctly.
- Editing input after a run clears displacement numbers and the input hash, displays a rerun status and recomputes existing Q&A.
- An unrelated tax question returns an explicit unresolved response rather than an invented project result.
- The page-16 water question returns the actual source discrepancy and the original-model reproduction limits.
- HTML and full JSON reports download successfully. Their captured inputs and hash were read back and checked against the source code.
- A 390 px iframe viewport (375 px content width after scrollbar) has no horizontal page overflow in overview or calculation view. Menu, inputs and all six presentation steps work.
- No application-origin browser console errors were observed. A browser-extension metadata error was unrelated to the application.

An accessible name was added to the report icon retained in the mobile header. The temporary mobile fixture was removed before packaging.

## Default Review numerical record

Review uses q=9.80665 kPa, the original 1 tf/m² converted using standard gravity, on an **assumed** 6×8 m finite patch. The full 3D workbench from the previous release retains its illustrative 10 kPa default; its numerical table must not be substituted for this one.

| Case | River / internal head (m) | max Δu (mm) | Relative residual |
| --- | ---: | ---: | ---: |
| Current/default | 97.30 / 97.30 | 2.4887264960683337 | 8.23199090210479e-9 |
| High | 99.10 / 99.10 | 10.699203156153192 | 9.223262719319062e-9 |
| Low | 87.40 / 87.40 | 44.95566868596433 | 9.582735872085221e-9 |
| External drawdown | 87.40 / 99.10 | 42.13033127338876 | 9.284468243400538e-9 |

All use standard mesh, 1,026 nodes / 4,320 tetrahedra. Values are **illustrative-model responses**, not predicted measured settlements of S6006. All cases are compared with the same no-surcharge reference, river/internal head 97.30/97.30 m.

The downloaded browser JSON's complete case arrays were compared with a fresh Node solve using its own captured project. Displacements and source inputs agree; small derived floating-point differences occur in principal-stress/utilization computations. Maximum absolute difference over all compared numbers was **2.842170943040401e-14**, maximum scaled difference **6.098595310065892e-15**, with no nonnumeric mismatch. This is cross-runtime consistency, not an independent geotechnical validation.

Example observed browser run times were approximately 0.37–0.48 seconds for four cases on this test environment. The UI measures each run independently. This is not a device performance guarantee and is not a measured saving against an engineer's manual workflow.

## Independent review fixes

An independent code review identified and resolved stale Q&A in exported reports, trusting supplied calculation rows instead of captured inputs, an incomplete convergence gate, stale selected-node labels, old result colours during rerun, ambiguous source labels after edits, a water-survey date presented too broadly, and page-number false positives in what-if detection. Regression checks cover the numerical/data-boundary issues.

## Limits of this verification

- The original calculation PDF's 18 pages were visually inspected; drawing pages 5/ST-01 and 36/SD-02 were inspected for this register. This does not claim that all 46 drawing pages were digitized.
- No native Slope/W model or installed PLAXIS comparison was available. Reported FS 3.378/2.588/2.164 were not reproduced by the new FEM engine.
- There is no calibrated field model, 3D soil layering, construction sequence, nonlinear failure solver or transient seepage model. Model and mesh limitations from [the prior FEM verification](../soil3d/verification.md) continue to apply.
- The managed browser allows HTTP/HTTPS and previously rejected direct `file:` navigation. It was not bypassed. Therefore a user-environment smoke test of opening the downloaded HTML directly is still needed; the packaged code/worker/images were verified separately without making that browser claim.
- The question feature is deterministic reviewed-answer retrieval plus current arithmetic. It is not an open-ended language-model service.
- This release was prepared on its own issue branch and pull request; no merge or deployment was performed.

Screenshots: [overview](preview.jpg) and [computed 3D](model-preview.jpg).
