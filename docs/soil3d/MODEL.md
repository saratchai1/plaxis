# Riverbank 3D v0.2.0 — numerical model and data contract

## Purpose

This is an independently implemented, small-strain, isotropic **linear-elastic** 3D solid model for a representative segment of the S6006 riverbank revetment. It provides reproducible model studies in a browser. It does not implement the PLAXIS constitutive models, a global stability method, a design code or a calibrated S6006 ground model.

Source evidence and assumptions are separately documented in [source-audit.md](source-audit.md). Verification is recorded in [verification.md](verification.md).

## Coordinates and units

- X: cross-section, increasing from river toward land. Toe crown X=0.
- Y: elevation in the drawing's **assumed local datum**.
- Z: longitudinal distance along the modelled bank segment.
- Length m, force kN, pressure/stress/modulus kPa, unit weight kN/m³, angle degrees.

The top is horizontal on the river-side numerical bench, rises linearly from toe to crest with the specified H:V ratio, then remains horizontal within the landward numerical boundary. The bottom is horizontal at `toeElevation − foundationDepth`. Six consistently oriented tetrahedra partition each structured cell. Breakpoints at the toe and crest are retained at every mesh level.

| Mesh | Structured intervals X/Y/Z | Nodes | Tet4 elements |
| --- | --- | ---: | ---: |
| coarse | 12/6/4 | 455 | 1,728 |
| standard | 18/8/5 | 1,026 | 4,320 |
| fine | 24/12/6 | 2,275 | 10,368 |

There are three displacement DOFs per node. The base fixes XYZ; cross-section end faces fix X displacement; longitudinal end faces fix Z displacement. These constraints are assumptions whose influence must be studied by changing domain dimensions. Longitudinal displacement remains free within the model, so a finite crest patch creates a genuinely three-dimensional response.

## Elastic equilibrium

For engineering shear strains `[εxx,εyy,εzz,γxy,γyz,γzx]`, the isotropic constitutive relation uses

\[
G=\frac{E}{2(1+\nu)},\qquad \lambda=\frac{E\nu}{(1+\nu)(1-2\nu)},\qquad
\sigma'=2G\varepsilon+\lambda\operatorname{tr}(\varepsilon)I.
\]

Tet4 shape gradients are constant. The exact element stiffness is `V Bᵀ D B`. The reduced system is assembled into sparse CSR storage and solved using Jacobi-preconditioned conjugate gradients. Convergence is checked against the **recomputed true free-DOF residual**, not only the recurrence residual. Nonconvergence, degenerate cells or nonfinite outputs throw an error, with no completed result substituted.

The project interface limits ν to 0.05–0.45. This displacement-only element is not a mixed incompressible element; high Poisson ratios, poor element aspect ratios and local stress concentrations require particular care.

The formulation follows the standard weak form of 3D linear elasticity documented by the [FEniCS Project](https://docs.fenicsproject.org/dolfinx/main/python/demos/demo_elasticity.html). The implementation does not depend on or call FEniCS.

## Prescribed water and physical loads

Stress in the FE equation is **tension positive**. With compressive pore pressure `p ≥ 0`, total stress is `σ = σ′ − pI`, consistent with the convention in [Itasca's effective-stress documentation](https://docs.itascacg.com/itasca930/3dec/docproject/source/theory/fluid/fluid_porepress.html).

\[
K u=\int N^Tb\,dV+\int_{\Gamma}N^Tt\,dA+\int B^T[p,p,p,0,0,0]^T\,dV.
\]

- Internal pressure is `γw max(groundwaterLevel − Y, 0)`.
- Total soil unit weight is γdry above, γsat below the internal water plane. It is **not** replaced by submerged weight in addition to the pore-force term.
- Exposed top surfaces receive external water traction `−pRiver n`, where `pRiver = γw max(riverLevel − Y, 0)`.
- Each tetrahedron is clipped at the internal water plane. Integrals of the parent shape functions and pore head over the clipped polyhedron are exact for the specified piecewise-linear fields.
- Top triangles are clipped at the external water plane and surcharge rectangle; degree-two triangle quadrature exactly integrates linear pressure times linear shape function.
- Surcharge is downward pressure over a horizontal finite rectangle behind the crest, centered along Z. Its actual resultant and centroid do not rely on the mesh having nodes on the patch boundary.
- Rock is an equivalent **vertical surface weight over actual slope area**, using thickness normal to the slope. Submerged rock uses γrock−γw. Wet/dry classification uses the underlying face elevation: this is a thin-layer approximation, not an explicitly meshed rock solid.

Rock has no stiffness or strength elements. Sand thickness, geotextile and the buried toe are visual context only. The model does not replace the S6006 beam, walkway, toe, scour or filter design.

No permeability, hydraulic storage, seepage boundary-value problem, capillary suction, consolidation or elapsed drawdown time is solved. The external-lowering case is a comparison of prescribed heads. It is not the drained/undrained rapid-drawdown procedure described in [USACE EM 1110-2-1902, Appendix G](https://www.publications.usace.army.mil/Portals/76/Publications/EngineerManuals/EM_1110-2-1902.pdf?ver=2014-05-07-083439-823).

## Reference and result meaning

The reference solution includes soil weight, rock weight and prescribed reference water, with zero surcharge. Every case includes its own water values and the entered surcharge patch. The displayed nodal displacement is

\[
\Delta u=u_{case}-u_{reference}.
\]

All cases use the **same reference**; they are not sequential construction or hydraulic stages. A survey-water case with zero surcharge has zero incremental displacement. Effective stress remains the absolute elastic stress of the selected case, rather than a stress increment.

The absolute reference state is created from an artificial stress-free elastic configuration. It is not a measured initial deformation, a calibrated K₀ field, or a reconstruction of the riverbank's construction history. Consequently, even a converged displacement and stress field needs project-specific interpretation.

### Local strength screening

Convert the three principal effective stresses to compression-positive values and order `σ′₁ ≥ σ′₂ ≥ σ′₃`. For compressive states with positive capacity,

\[
U=\frac{\sigma'_1-\sigma'_3}{2c'\cos\phi'+(\sigma'_1+\sigma'_3)\sin\phi'}.
\]

This measures local elastic stress relative to an assumed Mohr–Coulomb envelope. It does not calculate a global factor of safety, a failure surface, a strength-reduction multiplier or plastic redistribution. A count named `yieldedElements` records elastic criterion exceedances `U > 1`; it is **not a simulated plastic zone**.

Tensile states and nonpositive capacities have `utilization = null`. The maximum is taken only over eligible compressive elements. `excludedElements` includes every null value; `tensionElements` is its tensile subset. They are reported independently so missing capacity cannot be mistaken for zero utilization.

`maxStrainMagnitude` is the maximum Frobenius norm of the **total** elastic strain tensor among elements. A value over 0.01 adds a review diagnostic. This threshold is not a project acceptance criterion or a design standard.

## Data and reproducibility

Input schema: `riverbank3d/1`. Output schema: `riverbank3d-result/1`. Engine: `0.2.0`.

`project.mjs` strictly validates complete project inputs. Imports do not silently fill missing fields with defaults. A user-selected soil basis requires a source-reference string but does not certify the source. Parameters are exported at their original precision.

The controller normalizes and copies inputs before starting a worker, computes a SHA-256 of the canonical input JSON, and includes the captured project, hash, engine version and creation time with results. Numeric edits cancel active jobs and invalidate displayed results. Imported project JSON is always recalculated; imported result numbers are not trusted or used as calculated results.

Output includes:

- `mesh.nodes`, `mesh.elements`, `mesh.surface`, `mesh.bounds`.
- `reference`: absolute elastic displacement/stress with explicit artificial-reference note.
- `cases[]`: IDs, water levels, incremental nodal vectors and magnitudes in m, effective stresses in kPa, local utilization or null, summary and warnings.
- `solver`: iterations, true relative residual, total external forces, support reactions, their balance residual and normalized imbalance.
- Captured `project`, `projectHash`, `sources` and `assumptions`.

CSV uses zero-based node/element indices, matching exported arrays. The UI displays one-based node labels. CSV contains full precision, includes the input hash, distinguishes absolute stress from incremental displacement, leaves unavailable utilization blank and escapes spreadsheet formula prefixes in text cells. The printable HTML report is a fixed snapshot of the completed run; later edits do not change it.

## Independent operation

The normal app loads local ES modules. `scripts/portable.mjs` bundles the same source into one HTML file, with the same numerical code in a Blob worker. It has no network-loaded font, asset, solver or library. Calculations and local project storage run on the user's machine; source links are opened only on request.
