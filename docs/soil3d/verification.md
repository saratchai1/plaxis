# Riverbank 3D v0.2.0 — verification record

Date: 28 November 2026. Scope: the independent elastic application, source audit, data/export contracts and retained optional PLAXIS automation. Tests verify specific equations and workflows; they do not certify S6006.

## Automated checks

Commands: `npm run test:3d`, `npm test`, `npm run build`.

| Suite | Checks | Purpose |
| --- | ---: | --- |
| `tests/soil3d/fem.test.mjs` | 16 | Tet4 mechanics, hydromechanical consistency, reference subtraction and solver diagnostics |
| `tests/soil3d/independent.test.mjs` | 4 | Independently derived load moments and confined-column analytical solutions |
| `tests/soil3d/project.test.mjs` | 7 | Input completeness, provenance, fingerprints, report/CSV integrity |
| Retained JS automation suite | 15 | Existing PLAXIS workbench contract regression |
| Retained Python adapter suite | 26 | Existing runner dry-run and mocked-native behavior |
| Total | **68** | 27 independent-application checks + 41 retained checks |

The numerical suites cover:

- Stiffness symmetry and all six rigid-body modes.
- Affine strain energy against the analytical 3D isotropic expression.
- Confined compression displacement, stress and support reactions against the constrained modulus.
- Bank volume, breakpoints, conformity and outward surface normals.
- Clipped tetrahedral volume, parent shape-function moments and water-head integral, including vertex permutations.
- Hydrostatic cancellation with a waterline crossing sloped elements; maximum free-force discrepancy below 4.3×10⁻¹² kN in the tested neutral-buoyancy fixture.
- Off-grid wet/dry confined column, ponding, mean effective stress, displacement and total reaction.
- External water resultant and moment about the toe.
- Finite surcharge resultant and centroid moments with patch boundaries not aligned to mesh nodes.
- Rock resultant on inclined area, including submerged weight exactly once.
- Principal stresses and exclusion of tensile/nonpositive-capacity states from utilization.
- Explicit solver exhaustion; no invented completed result.
- Zero increment for a reference-equivalent case, load stiffness scaling, nonzero longitudinal response and invariance to a common datum shift.
- Water above the crest and a low-E/high-strain state that converges numerically while retaining an applicability warning.

The independent column fixture and source/engineering review are described in [source-audit.md](source-audit.md).

## Mesh sensitivity observed with illustrative inputs

All rows use the exact default project in `project.mjs`. Displacements are nodal maxima relative to the common reference, in mm. These are **synthetic homogeneous-model results, not S6006 predictions**.

| Mesh | Nodes | Elements | Survey + load | High | Low | External lowering |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| coarse | 455 | 1,728 | 2.5131 | 10.8926 | 45.0356 | 42.2571 |
| standard | 1,026 | 4,320 | 2.5378 | 10.6865 | 45.0046 | 42.1304 |
| fine | 2,275 | 10,368 | 2.8570 | 10.6705 | 45.0969 | 42.0451 |

Every case in this study met the requested 10⁻⁸ relative free-DOF residual. The standard and fine runs took roughly 0.48 and 1.13 seconds in the development environment; performance depends on the user's browser and device.

**Mesh convergence has not been established.** The survey-plus-load nodal maximum changes about 12.6% from standard to fine. Max local utilization also changes with mesh. A stable residual only establishes that the discrete equations were solved; it does not quantify spatial discretization error.

The standard external-lowering case contains 1,977 tensile/excluded elements. They remain grey/N/A in the utilization plot and are counted separately. The result must not be read as a validated elastic solution for actual soil in those regions or as a global FoS.

## Browser verification evidence

The browser QA exercises the actual public UI and downloaded files, with computation in its Web Worker. No application state is injected to manufacture calculated results.

- Four actual standard-mesh cases produced 2.5377947590 / 10.6864513576 / 45.0046135768 / 42.1304364842 mm, with residuals between 8.37×10⁻⁹ and 8.88×10⁻⁹.
- Case selection, scalar field selection, orbit keyboard control and end-section view were inspected; unavailable utilization appears grey with its legend.
- Rapid cancellation stops the worker and leaves result numbers empty. Editing E while a job is active also removes the job's result.
- An invalid ν=0.5 disables calculation/report export, removes numerical results and explicitly labels the retained view as the last valid geometry.
- Actual project JSON and result JSON match exactly after normalization; the exported SHA-256 recomputes correctly.
- The detailed CSV downloaded through the UI is byte-for-byte equal to `resultsCsv()` applied to the same exported run; its standard-mesh size is 41,271,510 bytes. It includes full node/element values rather than only summary metrics.
- The downloaded report includes the same input hash, captured parameters, source links and unavailable-element information.

Further final-UI checks:

- Importing a project with its material object removed is rejected; missing soil values are not replaced by defaults.
- Importing a valid project with `maxIterations=1` produces an explicit nonconvergence error and leaves all result/export controls unavailable. Reimporting the original project restores a valid rerunnable study.
- A 390px outer test frame has a 375px content viewport after its scrollbar. The document's `scrollWidth` equals 375px: no page-level horizontal overflow. Opening/closing the mobile inputs and calculating all four cases produced the same displayed results as desktop. Source/method icon buttons retain accessible names.
- [Desktop screenshot](preview.jpg) shows the actual model, finite load footprint and calculated illustrative-input result. The mobile fixture was removed before packaging.

### Portable package verification and browser limit

`npm run verify:portable` checks application-module syntax, absence of external script/style dependencies, and executes the **inlined worker extracted from the produced HTML** in a JavaScript VM. All four case results, mesh and diagnostics are byte-for-byte equal to the normal source solver output. This catches bundling changes that would otherwise escape module-only tests.

The managed browser permits only HTTP/HTTPS navigation and rejected direct `file:` navigation. Consequently, **opening the downloaded HTML directly from a user's filesystem has not been browser-tested here**. No browser security setting was changed or bypassed. Browser workflow tests used the normal HTTP preview; portable source and worker behavior were checked separately. A Chrome/Edge local-file smoke test remains a release compatibility check for the user's environment.

The CI result for a particular revision is attached to its GitHub PR and is the authoritative final-commit check.

## Applicability remaining to establish

No installed PLAXIS/other geotechnical solver comparison was performed. No measured S6006 deformation, calibrated initial stress field, permeability model, source layer-by-layer parameter selection or surveyed 3D bank surface has been fitted. The tests do not establish nonlinear failure, construction response, erosion behavior, real rapid-drawdown stability or structural capacity. See [MODEL.md](MODEL.md) for the precise implemented formulation.
