# Static collapse by mixed finite elements

The public `limit` analysis takes arbitrary strip, circular disk and smooth retaining-wall dimensions, homogeneous strengths, gravity, surcharge and mesh counts. It generalizes the crossed-triangle equilibrium and conic optimization formulation from the v5 numerical library. The public solver has no case registry and reads no benchmark files. Inputs use SI. The local coordinates here are horizontal x or radius r, and **depth positive down**. Compression is positive in this module.

## Running a model

Save the following synthetic example as a local JSON file and run `python -m general < model.json > result.json` with the project environment active.

```json
{
  "units": "SI",
  "analysis": "limit",
  "geometry": {"kind": "strip", "width": 3.6, "depth": 21.6, "span": 25.2},
  "mesh": {"contact": 12, "lateral": 36, "vertical": 36},
  "material": {"cohesion": 12000, "frictionDeg": 15, "unitWeight": 0},
  "cases": [{"contact": "smooth", "surcharge": 8000, "horizontal": 0}]
}
```

- Dimensions are in metres. Strip width is the entire width. Disk width is diameter. Span runs from the centreline to the remote side and must exceed half the width. Depth runs from ground to the smooth base. The `contact` cell count covers one half-width. Lateral and vertical counts control grading in the exterior and over depth. Use `kind` equal to `disk` for axisymmetric Tresca collapse.
- Cohesion is in Pa, unit weight in N/m³ and friction angle in degrees. Use undrained strength as cohesion with zero friction angle for Tresca. There is no groundwater field. Applied surcharge is in Pa on the unoccupied top surface. Smooth contact transfers no shear. Rough contact imposes no tangential slip on the contact nodes. A horizontal force in N/m requires a rough strip and expands the half-domain to a full domain. The base resultant is prescribed and rotation restrained.
- For a wall, set `geometry` to `{"kind":"wall","width":28.2,"depth":4.7}`, `mesh` to `{"lateral":30,"vertical":5}`, and `cases` to `[{"state":"active","surcharge":11700},{"state":"passive","surcharge":11700}]`. Width is the distance from the rigid wall to the far boundary. Depth is retained height. The top surcharge covers the whole backfill.
- Specify one to eight independent states. Each has at most 65,000 triangles, or 18,000 for the disk, and all states together may use at most 90,000. Each rectangle has four triangles connecting corners to its centre. Mesh axes are returned in metres. In `mechanics.limit.grid`, corners are numbered with x fastest, followed by centres with the same ordering. Triangle blocks correspond to the shallow, right, deep and left edges. The node lists and these axes reproduce the mesh. Element counts and stress unknown counts are per state.

## Formulation and extraction

Each triangle has constant in-plane stresses, represented by mean m, half-difference d and shear τ. The disk adds hoop stress h. The strain operators use gradients of the three nodal linear shape functions. The assembled force rows enforce weak equilibrium on the free linear velocity degrees of freedom. Normal velocities vanish at remote sides and base. Contact normal reactions must be compressive. The strip and disk objective maximizes the vertical resultant. The smooth wall objective minimizes or maximizes horizontal thrust for active or passive limits. Clarabel applies the associated Mohr–Coulomb condition

```text
hypot(d,τ) ≤ c cos φ + m sin φ
```

Disk elements share m across each four-triangle patch and enforce the additional Tresca condition hypot(d,τ) + |m − h| ≤ 2c. Integration uses the radial volume weight. For each disk node, body force integrates rNᵢ as A(3r̄ + rᵢ)/12. Surface loading uses the corresponding linear edge integral. The angular factor 2π is restored on the resultant.

Lengths are normalized by half-width or wall height L. The stress scale is the largest of cohesion, γL, surcharge and |H|/L. These scalings affect conditioning only. `cases[i].pressure` is average gross footing pressure in Pa. `forcePerLength` and `thrust` are N/m for plane strain. `force` is N for the disk. Contact reactions are in those same resultant units on the represented domain. Double their sum only for symmetric half-strip models. The pressure calculation divides the full resultant by width or disk area. `stressPa` stores [m,d,τ] or [m,d,τ,h]. `freeDual` records mechanism multipliers in free nodal-equation order. These have no deformation scale.

Only explicitly solved optimizer status with finite stress and all normalized checks below 10⁻⁵ is accepted. `checks` includes equilibrium, negative contact, yield excess, relative dual gap and both solver residuals. `maxYieldExcessPa` reports the dimensional yield excess separately.

## Verification and scope

`OPENBLAS_NUM_THREADS=1 python -m unittest mechanics.test_limit -v` runs independent checks of Prandtl strip capacity, frictional Prandtl–Reissner resistance, surcharge and self-weight Rankine thrust, axisymmetric radius scaling and the hoop stress cone, combined load symmetry and invalid input handling. The example above gave 167.414 kPa with 12 cells under the half-width. The frictional reference qNq + c(Nq−1)cot φ gives 163.247 kPa, a 2.55% difference. At six cells the difference was 6.16%. The test reference is excluded from the solver.

These are associated, rigid-plastic limit states. There is no K₀ initialization, incremental load path, elastic stiffness, dilatancy independent of friction, displacement-control curve or consolidation. The eight public mappings in `tracks/limits.json` use the collapse quantities only. Where the problem calls for gravity initialization or a loading sequence, the method enforces final equilibrium directly. It does not demonstrate the preceding stress path. Contact is enforced weakly at nodes. Do not infer a strict continuum upper or lower bound. Check contact-edge grading, domain extent, strength assumptions and sensitivity separately before any engineering interpretation.
