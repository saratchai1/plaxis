# Quadratic layered 3D elastic solver — version 0.4.0

## Implemented scope

The advanced workbench defaults to **ten-node quadratic tetrahedra (Tet10)** for a three-dimensional, small-strain, isotropic linear-elastic body with a separate material for each horizontal soil layer. Four-node linear tetrahedra remain selectable for comparison. Layer-specific Young's modulus `E`, Poisson ratio `nu`, and dry/saturated total unit weights enter the actual assembled stiffness and loads. Material colours are attached to the same element material IDs used by the solver.

Every enabled phase is independently equilibrated under its own prescribed river level, internal groundwater head, surcharge factor and rock-weight factor. A phase's parent selects the baseline for incremental output. It does not carry a plastic state or activate/deactivate soil. All soil layers exist in every phase.

This implementation has no nonlinear constitutive update, strength reduction, global factor of safety, excavation, construction-state memory, transient seepage, consolidation, interfaces, contact, plates, anchors or embedded structural elements. It is not a PLAXIS solver, and no PLAXIS numerical equivalence has been established.

## Coordinates, signs and units

| Quantity | Convention |
| --- | --- |
| X | Across the bank |
| Y | Vertical elevation; positive upward |
| Z | Along the bank |
| Geometry | m |
| Force | kN |
| Stress, pressure, stiffness | kPa = kN/m² |
| Unit weight | kN/m³ |
| Displacement arrays | m; the interface can display mm |
| Stress tensor | `[xx, yy, zz, xy, yz, zx]`, tension positive |
| Strain tensor | `[exx, eyy, ezz, gxy, gyz, gzx]`, engineering shear |
| Pore pressure | Positive in compression |

The coordinate convention is explicit because some engineering packages use a different vertical axis.

## Mesh and material interfaces

The bank profile contains a horizontal river bench, a straight slope and a horizontal crest. Each material boundary is a horizontal elevation. Cross-section cells are clipped to the actual bank surface within vertical bands that contain every layer boundary. Convex polygons are triangulated, and each triangle is extruded along the bank. A globally ordered prism decomposition supplies three corner tetrahedra per triangular prism. The Tet10 path adds one shared midpoint on every unique edge. Adjacent elements use the same midside node, preserving displacement continuity.

Tet10 volume ordering is `[v0,v1,v2,v3,m01,m12,m02,m03,m13,m23]`. Boundary triangles retain three corner indices plus `quadraticNodes=[a,b,c,mab,mbc,mca]`. Midpoints are exact geometric edge midpoints, so the mapping is straight-sided; curved geometric tetrahedra are explicitly rejected. The displacement interpolation is genuinely quadratic and includes midside degrees of freedom in the stiffness system. It is not a display subdivision of a Tet4 solution.

This creates conforming layer interfaces: no tetrahedron crosses a material boundary. The mesher checks positive volume, matching internal faces, absence of exposed internal cracks, positive orientation, representation of every layer, and agreement with the analytically integrated bank volume. `mesh.elementMaterialIds` and `mesh.elementLayerIds` map numerical output back to its material and layer. `mesh.layerStats` reports volume and element count.

`mesh.quality.maxAspectRatio` is the longest edge divided by the smallest altitude of a tetrahedron. It is a geometric diagnostic, not a universal engineering acceptance criterion. The coarse/standard/fine options change subdivisions; none establishes mesh convergence by itself. Thin layers, shallow slope intersections and material stiffness contrasts can require a more appropriate domain and mesh.

## Elastic equilibrium

For each element, the isotropic elasticity law uses

\[
G=\frac{E}{2(1+\nu)},\qquad
\lambda=\frac{E\nu}{(1+\nu)(1-2\nu)},\qquad
\boldsymbol{\sigma}'=2G\boldsymbol{\varepsilon}+\lambda\operatorname{tr}(\boldsymbol{\varepsilon})\mathbf I.
\]

The displacement weak form follows standard linear elasticity; an official [DOLFINx elasticity demonstration](https://docs.fenicsproject.org/dolfinx/main/python/demos/demo_elasticity.html) gives the corresponding constitutive and variational equations. This application's implementation is independent, uses CSR storage and Jacobi-preconditioned conjugate gradients. The DOLFINx reference is a formulation reference, not an external validation result or a runtime dependency.

For a quadratic tetrahedron, the four corner shape functions are `Ni=Li(2Li−1)` and the six edge shape functions are `Nij=4LiLj`, where `Li` are barycentric coordinates. Four symmetric integration points at barycentric permutations of `(0.5854101966,0.1381966011,0.1381966011,0.1381966011)` have equal volume weights. This rule exactly integrates the degree-two stiffness integrand for a straight-sided Tet10 with constant element material. Stress and strain vary linearly inside each element and are recovered at all four points. Reactions use the same integrated internal force as the stiffness formulation.

The body has a fixed base in XYZ, X rollers at the lateral cross-section boundaries, and Z rollers at the longitudinal ends. These conditions restrain rigid-body motion and influence the response; boundary-distance sensitivity still requires engineering assessment.

The discrete effective-stress equation includes total soil selfweight, an equivalent pore-pressure volume term, and external tractions:

\[
\mathbf K\mathbf u=\mathbf f_{\rm gravity}+\mathbf f_{\rm surcharge}+\mathbf f_{\rm rock}+\mathbf f_{\rm external\ water}+\int_\Omega\mathbf B^T(p\mathbf I)\,dV.
\]

With tension-positive stress, total stress is

\[
\boldsymbol{\sigma}=\boldsymbol{\sigma}'-p\mathbf I.
\]

Geometric clipping handles the groundwater plane within tetrahedra, external water on exposed top faces and the finite surcharge footprint. The quadratic load path integrates quadratic shape functions over clipped sub-tetrahedra with the degree-two volume rule. A seven-point triangle rule integrates the clipped quadratic boundary shape functions and linear hydrostatic traction. For uniform full-element body force, the consistent Tet10 corner weights are `−V/20` and midside weights are `V/5`; these negative corner entries are the exact quadratic shape integrals, not invalid negative soil weights. Their sum is the physical total load. Soil weight uses dry and saturated **total** unit weights. Buoyancy is not subtracted again from the soil body force.

## Water and loads

The pore-pressure prescription is `p(y) = gammaW * max(internalHead - y, 0)`. The result's `porePressure` is its exact element volume average, including a waterline cutting the element. `nodalPorePressure` is evaluated at the node. Tet10 stresses and strains vary within an element; the ordinary element arrays report their four-point volume averages, while `integrationPointStress` and `integrationPointStrain` retain the individual values. `integrationPointPorePressure` is evaluated at each integration point. The reported mean total stress is mean effective stress minus the exact mean pore pressure on the diagonal. The selectable Tet4 comparison has constant element strain and effective stress.

River and internal levels are independent prescribed inputs. A low river level combined with a retained high internal head is a drawdown *scenario*. No elapsed time, excess pore-pressure generation, permeability-controlled drainage or transient drawdown analysis is calculated.

Surcharge is vertical pressure on a finite horizontal crest rectangle centred along Z. `surchargeFactor` scales its intensity. `rockFactor` scales the equivalent riprap surface weight on the actual slope-face area. The rock layer uses a thin-layer submerged-weight approximation; it does not supply a separate rock stiffness or interface. Sand veneer thickness and toe-key depth remain geometric context. A horizontal sand-fill soil layer is a bulk-soil idealization, not a numerical representation of the inclined drainage/filter veneer.

## Reference and phase outputs

The default reference has the declared reference heads and no surcharge or riprap weight. It solves gravity equilibrium from an artificial stress-free elastic configuration. Its displacements are not measured settlement and its stresses are not a calibrated K0 geostatic field.

For phase `i`, the following output distinctions are preserved:

| Field | Meaning |
| --- | --- |
| `displacements`, `magnitude` | Phase equilibrium minus common reference equilibrium |
| `phaseDisplacements`, `phaseMagnitude` | Phase equilibrium minus selected parent equilibrium |
| `effectiveStress`, `totalStress`, `strain` | Absolute fields of the elastic phase model |
| `integrationPointStress`, `integrationPointStrain` | Tet10's four Gauss-point values per element |
| `integrationPointCoordinates`, `integrationPointPorePressure` | Physical integration-point location and prescribed pressure |
| `phaseEffectiveStress`, `phaseStrain` | Phase minus selected parent field |
| `principalStress` | Ordered tension-positive effective principal stresses |
| `meanEffectiveCompression` | Negative mean normal effective stress |
| `deviatorStress` | Stress invariant `q = sqrt(3 J2)` |
| `solver` | Iterations, true relative residual, force/reaction balance and warnings |
| `scalarRanges` | Finite ranges used for reporting and colour scales |

The initial phase duplicates the bare-bank reference and therefore has zero common-reference incremental displacement. Phase links do not imply irreversible history. Parent differences telescope to the common-reference displacement to floating-point accuracy.

## Strength diagnostics and inactive parameters

For a material explicitly identified as effective strength, `utilization` compares the Mohr-circle radius with the supplied effective-strength envelope:

\[
U_{MC}=\frac{(\sigma'_{max}-\sigma'_{min})/2}{c'\cos\phi'-(\sigma'_{max}+\sigma'_{min})\sin\phi'/2}.
\]

The [Itasca Mohr–Coulomb formulation](https://docs.itascacg.com/itasca900/common/models/mohr/doc/modelmohr.html) documents the principal-stress criterion, tension cutoff and plastic flow rules of an actual constitutive model. This workbench evaluates the criterion only; it does not implement those plastic corrections. An exceedance in the elastic field is not a computed plastic zone or a global FS.

For an `undrained` strength-basis material, effective Mohr–Coulomb `utilization` is **null**. A separate `undrainedShearRatio` compares the pressure-invariant principal-stress radius with the supplied `su`. That diagnostic does not make the stiffness model undrained and does not generate excess pore pressure. The original source's clay cohesion values require an explicitly recorded interpretation before being assigned to `su` or `c′`.

Both strength ratios are excluded in tensile effective states. For Tet10 the element diagnostic is the maximum of the four sampled integration-point ratios; if any integration point is tensile, the element diagnostic is N/A. This avoids hiding a tensile state by averaging stress first. These four samples still do not constitute an optimized stress maximum throughout an element. A null value is N/A and must not be displayed as zero or “safe”. `strengthUtilization` combines the material-appropriate diagnostic for display, while `strengthCriterion` retains its meaning at every element. Exceedance counts for effective and undrained criteria remain separate, and `tensionIntegrationPoints` supplements the element count.

`psi`, `kx`, `ky`, `kz` and `K0` are saved in the material inventory but do not alter this solver. Conductivity is recorded in m/s. Dilation needs a plastic flow model; hydraulic conductivity needs a flow model; a true K0 initial-stress procedure requires additional equilibrium treatment. They are not silently substituted into the elasticity equations.

## Numerical verification

`tests/soil3d/advanced-fem.test.mjs` contains eight focused checks:

1. A two-material serial column reproduces the independent exact compliance solution `u = -q(h1/E1 + h2/E2)`, element stress and support reaction.
2. An identical-material array gives exactly the old homogeneous stiffness and solution.
3. Every element remains inside its assigned layer, and each layer volume matches independent profile integration.
4. Dry body-force resultant equals the sum of layer unit weight times volume.
5. A heterogeneous saturated column with soil unit weight equal to water has zero effective stress and displacement under hydrostatic equilibrium.
6. Phase increments telescope; stress decomposition, strength-basis exclusions and residual bounds hold.
7. Doubling every `E` halves displacement without changing stress; inactive inventory parameters have no numerical effect.
8. Invalid material references, layer interfaces, strength inputs and phase ancestry are rejected.

`tests/soil3d/tet10.test.mjs` adds seven quadratic-element checks:

1. Kronecker nodal values, partition of unity, and exact affine/quadratic field and gradient reproduction.
2. Symmetric stiffness, all six rigid-body modes and independently derived quadratic bending energy.
3. A genuinely quadratic three-dimensional bending field reproduced from analytically integrated linear boundary tractions, including all ten nodal displacements and all four Gauss stresses.
4. Two-material serial-column compliance at corner and midside nodes.
5. Exact simple shear response and engineering shear strain at all integration points.
6. Shared midside node connectivity and rejection of unsupported curved geometry.
7. Hydrostatic cancellation in a partially wet, layered and inclined Tet10 bank.

`tests/soil3d/tet10-loads.test.mjs` separately checks consistent quadratic body-force weights, clipped shape/pressure integrals, individual six-node hydrostatic boundary forces, and full force/moment resultants against analytic formulas.

The pre-existing 20 Tet4 FEM and independent integration/physics tests remain applicable after the backward-compatible material-array extension. [The mesh study](mesh-convergence.md) reports the actual coarse/standard/fine sensitivity and its remaining limits. These are software and mathematical checks. No calibrated S6006 field model or native PLAXIS/Slope/W model has been used to validate this release's predicted response.
