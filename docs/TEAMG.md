# TEAMG GeoBench and S6006

## Reproduce

Run in the repository root with Node 22 or newer.

```sh
node teamg/catalog.mjs --run
node teamg/templates.mjs
node teamg/drawdown.mjs && node teamg/compare.mjs
node teamg/drawdown.mjs elastic ACE 2 && node teamg/compare.mjs elastic ACE 2
node teamg/drawdown.mjs plastic
node teamg/compare.mjs plastic
node teamg/drawdown.mjs tight BCDEF && node teamg/compare.mjs tight BCDEF
node --test teamg/*.test.mjs
```

The two default plastic commands exit nonzero when a solve fails. Run them separately to retain the failure summary. Raw histories in ignored `runs/teamg/` contain input, mesh, convergence state and results. Compact summaries live in `reports/teamg-*.json`. The catalog's 80 cases are all **SYNTHETIC**. The separate S6006 analysis has status **FIELD_DATA_PENDING**. There are no measured TEAMG observations or engineering approvals here.

## Synthetic cases

`reports/teamg-catalog.json` enumerates the 10 requested categories and loads. The input sweeps are controlled experiments on simplified geometry. All 80 executed in this run. Execution counts are separate from accuracy scores. Use m, kPa, kN, days, positive-down settlement, positive-outward radial displacement. Axes in inherited bank models are x toward land, y upward and z along bank. The existing hydraulic input k is in m/s, converted by the original engine to m/day.

- BSC and EMB use one confined saturated 3D column and a step surcharge. Prescribed top drainage, sealed base, linear elasticity and 8 layers. No embankment slopes or creep.
- EXC, PIL and SSI use an Euler–Bernoulli beam, ideal restraints and linear springs. EXC transverse axis denotes motion into the excavation and station denotes depth. The spring coefficient integrated by tributary length has units kN/m², EI in kN m², uniform load kN/m. No nonlinear interface laws.
- RIV uses Bishop circular search with prescribed water. It is limit equilibrium. RDD and DAM use the original transient Tet4 seepage slope as a half-section. Geometry and layer defaults derive from the illustrative bank input. A DAM section omits the downstream shoulder.
- TUN is a plane strain isotropic lining annulus. Per unit axial length, strain components are du/dr and u/r. The weak form integrates elastic virtual work with weight 2πr and pressures on the inner and outer circumferences. Uniform pressure omits non-axisymmetric modes, soil contact and construction relaxation. Compare with the Lamé thick-cylinder solution in the tests.
- PVD models an isolated ideal drain with imposed vacuum, sealed outer radius and constant radial diffusivity ch in m²/day. Solve M dp/dt + Kp = 0 after shifting by drain pressure. M integrates NᵀN and K integrates ch BᵀB with B = dN/dr and weight 2πr. Compare the pressure integral change with the eliminated drain reaction and the long-time limit of uniform drain pressure. Independently integrate the diffusion equation over time. The normalized pressure integral T satisfies ch (rT′)′ = −r with zero T at radius a and zero derivative at radius b. At b the analytical integral is b² ln(b/a)/(2ch) − (b²−a²)/(4ch). The 48-element relative error was 0.0433%. This is a pressure balance. No storage conversion to water volume, smear, well resistance or settlement prediction is applied here.

Both radial solvers use linear ring elements spaced geometrically, two-point Gauss integration and symmetric tridiagonal elimination. Diffusion uses backward Euler. These reductions and their tests are in `teamg/radial.mjs` and `teamg/teamg.test.mjs`.

## S6006 observations

The existing source register in `web/soil3d/riverbank-design-review.mjs` records conflicting water datums. Retain the drawing levels 99.1 to 87.4 m as a trial. Assume hydrostatic high water initially and a constant inland head of 99.1 m. Drop linearly by 11.7 m over each stated duration. Use the original 354-element displacement Tet10 / pressure Tet4 mesh, atmospheric seepage-face switching and unsaturated coupled deformation. All 122 daily observations including six initial states in each completed family are actual solver snapshots. No interpolated animation frames enter these files.

| ID | Days | Elastic probe kPa | Elastic max mm | Elastic max gradient | Plastic max mm | Plastic points since high |
|---|---:|---:|---:|---:|---:|---:|
| A | 1 |112.360|9.270|3.745|9.719|233|
| B | 3 |112.091|9.265|3.579|9.712|228|
| C | 7 |111.767|9.268|3.308|9.703|233|
| D |15 |111.566|9.283|2.916|9.696|232|
| E |30 |111.693|9.332|2.491|9.703|228|
| F |60 |111.732|9.446|1.962|9.753|214|

Each row describes the end of its own ramp. The default plastic solve accepted A and stalled in the coupled residual line search for B–F. Smaller time increments alone failed. A tighter inner Krylov target of 0.02 and limit of 64 in the tight rerun resolved B–F with unchanged physical convergence and balance tolerances. Keep both reports. Halving the elastic step for A, C and E changed final probe pressure by at most 0.0064 kPa and maximum displacement by at most 0.0024 mm. Spatial convergence and parameter calibration remain open.

The probe at (21.25, 86, 10) m records gauge pressure and its difference from hydrostatic pressure under the instantaneous river level. This difference includes inland-head effects. Maxima use nodal displacement change from high water, element head gradients and compressive effective vertical stress (elastic element averages, plastic Gauss points). Armor movement samples underlying slope surface nodes. The model carries rock weight as a load and omits block motion, scour and filter retention.

The supplementary endpoint Spencer and Bishop check uses 125 trial circles, 48 nominal slices, the mid-length section, initial wet weights, effective trial strengths and positive interpolated FE pore pressures. Suction contributes no shear resistance. Check rejection counts and thrust diagnostics. Neither finite circle screening nor yielded-point counts establish a collapse mechanism. Do not infer a safe drawdown rate.

## Imports

Ten UTF-8 header templates under `teamg/templates/` include source ID, coordinate reference and vertical datum. Use `readRecords(kind,text)` from `teamg/templates.mjs` for the strict unquoted comma-separated subset. Depth is positive down, timestamps use whole seconds UTC. The parser checks types and headers only. Laboratory and construction value units require explicit mapping and source review. Store authorized records outside version control.

## Accepted day-by-day animation

Run `npm run s6006:viewer` to solve the 30-day plastic trial or reuse its local raw history, verify all 31 timestamps, compare every maximum displacement with the compact trial record and build the offline 3D output in ignored web/workbench-data/day30.html. A changed input hash or failed step blocks export. Open Drawdown after reloading the workbench. The default day-1-relative motion view amplifies small changes. Fractional frames are labeled visual interpolation. Use saved frames for numerical interpretation. The portable HTML embeds trial geometry and results. Keep private model outputs out of the web tree.
