# S6006 · Engineering review and reproduction

**PARTIAL.** Trial data only. No design release, certified factor of safety, field validation or drawdown-rate recommendation.

## Input register and model boundaries

The existing source register in `web/soil3d/riverbank-design-review.mjs` lists drawing high/survey/low levels 99.10/97.30/87.40 m. Calculation section 8 lists 128.16/124.01/122.01 m. Differences of 29.06/26.71/34.61 m cannot be reconciled by a constant offset. Survey station, datum and drawing revision require confirmation. The analyses use only the drawing high and low levels. The 97.30 m reference in project metadata does not initialize the coupled high-water state. The trial profile places the toe at 88 m, crest at 101 m, base at 78 m, face at 2.5H:1V and segment length at 20 m.

Small-strain quadratic Tet10 displacement and linear Tet4 pressure share corners. Displacement conditions fix the base, constrain transverse x at both lateral limits and longitudinal z at both segment ends. Hydrostatic traction is integrated on wetted top faces with buoyancy correction to 0.50 m rock armor. The trial patch surcharge is 9.80665 kPa over 6 m by 8 m, 2 m from the crest. Rock is a load. Filter loss, block interlock, scour, articulated joints, foundation piles, structural connections and erosion are absent. Effective Mohr-Coulomb strengths, stiffness, retention, conductivity, K0 history and inland support lack field calibration. An accepted numerical solve cannot resolve these uncertainties.

## Stability screening

A 48-slice centerline search tries 125 circular candidates per daily state using the existing Spencer and Bishop implementations, sampled FEM pressures and nonnegative base water pressure. The minimum converged Spencer circle at each drawdown endpoint has entry/exit x coordinates 0 and 34 m and sag 6 m. Bishop is evaluated on that circle. These independent equilibrium equations share hydraulic inputs and trial strengths with FEM. The 2D surface search approximates the finite-length surcharge and does not search arbitrary noncircular mechanisms.

| Ramp d | Spencer | Bishop | Frozen pressure FEM continuation |
|---:|---:|---:|---|
|1|1.689|1.686|1.70 within screen, 1.75 outside|
|3|1.689|1.685|1.50 ceiling reached|
|7|1.689|1.686|1.50 ceiling reached|
|15|1.693|1.690|1.50 ceiling reached|
|30|1.706|1.703|1.50 ceiling reached|
|60|1.734|1.731|1.70 within screen, 1.80 outside|

The FEM check restores each audited v5 low-water checkpoint before the hold. It reduces cohesion and frictional resistance at fixed elapsed time and prescribed nodal pressure. All six passed increments through 1.50. Extended A first failed equilibrium iteration at 1.80, then converged at 1.75 with excessive deformation for the small-strain screen. F converged at 1.80 outside the screen. Both stop on the kinematic guard. The last accepted plastic-shear cluster above 25% of peak shifts toward the toe around elevations 86–89 m. Its bounds are mesh and threshold dependent. **Neither stop locates collapse.** Comparing numerical proximity to the circular screen cannot establish agreement on a failure mechanism. Full accepted and rejected multiplier summaries are in `reports/s6006-strength.json`. FEM strength reduction is sampled at ramp endpoints only.

## Evidence and replay

Use Node 24 from the project root. The full study is CPU intensive and intentionally outside routine CI. Keep raw histories under ignored `runs/`. Allow several hundred MB. A clean checkout generates baseline endpoint files as needed. Existing raw files are retained, with input checks on extraction. Archive incompatible or failed raw files separately before retrying those cases.

```sh
node investigation/reproduce.mjs
node --test --experimental-test-isolation=none investigation/*.test.mjs
node investigation/view.mjs
python investigation/browser.py
```

The last command uses Python Playwright and installed Chromium. It exercised six scenario selections, scale, playback, pressure and time axes, CSV and mobile width. Screenshot output is `runs/r17/comparison.png`. The local browser denied file URL navigation, so the test loads the generated HTML content directly. Initial sandboxed Chromium startup was denied socket setup. A rerun with Chromium permissions passed.

The view command alone uses the committed compact history, with no FEM rerun. Open `runs/r17/comparison.html` in a local browser or serve on loopback. Every animation frame is a solved daily state. Lines join section vertices for display, and the chart connects daily markers. The indicated amplification multiplies x and y moves at the z = 10 m surface corners. CSV contains daily scalar metrics and case hashes. The profile scale never alters the reported movement. No measurements or temporal interpolation enter the display.

Each input comes from `teamg/drawdown.mjs` with explicit changes in `investigation/`. Solver files retain the original v5 defaults. JSON reports record input hashes, times, solver revisions, rejected attempts, residuals, mesh statistics and output conventions. The history column array defines the compact daily rows. The checks field named dofs counts free mechanical DOFs plus all pressure nodes including prescribed pressure. See [mechanism analysis](S6006_ROOT_CAUSE_ANALYSIS.md), [hydraulic sensitivity](S6006_HYDRAULIC_SENSITIVITY.md) and [refinement](S6006_MESH_CONVERGENCE.md).
